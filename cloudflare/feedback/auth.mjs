const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
/** Tolerated clock skew between Google's token issuer and the Worker. */
const CLOCK_LEEWAY_SECONDS = 60;
/** An unknown key id may trigger a JWKS refetch (key rotation), but at most this often. */
const KEY_REFRESH_MIN_SECONDS = 60;
const STALE_RETRY_SECONDS = 30;
/** Thrown when Google's signing keys cannot be loaded at all, so callers can report an outage instead of a bad token. */
export class KeysUnavailableError extends Error {}
const jwksCache = new Map();
/** Test hook: forgets every cached signing key set. */
export const resetKeyCache = () => jwksCache.clear();

/** Decodes unpadded base64url to bytes, restoring the padding atob may require. */
const base64UrlToBytes = (part) => {
  const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
};

/** JWT segments are UTF-8 JSON; decode bytes as UTF-8 so non-ASCII claims survive. */
const decodePart = (part) => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(base64UrlToBytes(part)));

function parseToken(token) {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    return { parts, header: decodePart(parts[0]), claims: decodePart(parts[1]) };
  } catch {
    return null;
  }
}

function claimsAreValid(claims, project, now) {
  const checks = [
    () => claims.iss === `https://securetoken.google.com/${project}`,
    () => claims.aud === project,
    () => Number.isFinite(claims.exp) && claims.exp + CLOCK_LEEWAY_SECONDS > now,
    () => Number.isFinite(claims.iat) && claims.iat - CLOCK_LEEWAY_SECONDS <= now,
    () => typeof claims.sub === 'string' && claims.sub.length > 0,
    () => Number.isFinite(claims.auth_time) && claims.auth_time - CLOCK_LEEWAY_SECONDS <= now,
  ];
  return checks.every((check) => check());
}

function cacheFor(url) {
  if (!jwksCache.has(url)) jwksCache.set(url, { keys: null, expiresAt: 0, fetchedAt: 0 });
  return jwksCache.get(url);
}

function freshKeys(cache, now) {
  if (!cache.keys) return null;
  return cache.expiresAt > now ? cache.keys : null;
}

/** Keeps serving the last-known keys when the key endpoint is briefly unavailable, retrying soon instead of on every request. */
function staleKeys(cache, now) {
  if (!cache.keys) return null;
  cache.expiresAt = now + STALE_RETRY_SECONDS;
  cache.fetchedAt = now;
  return cache.keys;
}

async function fetchJwks(env, url) {
  try {
    const response = await (env.JWKS_FETCH ?? fetch)(url);
    if (!response.ok) return null;
    const data = await response.json();
    return Array.isArray(data.keys) ? { keys: data.keys, response } : null;
  } catch {
    return null;
  }
}

async function loadKeys(env, now, url, force = false) {
  const cache = cacheFor(url);
  const cached = force ? null : freshKeys(cache, now);
  if (cached) return cached;
  const data = await fetchJwks(env, url);
  if (!data) return staleKeys(cache, now);
  const cacheControl = data.response.headers.get('cache-control') ?? '';
  const maxAge = Number(cacheControl.match(/max-age=(\d+)/i)?.[1] ?? 300);
  cache.keys = data.keys;
  cache.expiresAt = now + Math.max(60, Math.min(maxAge, 3600));
  cache.fetchedAt = now;
  return cache.keys;
}

const hasSigningKey = (keys, kid) => keys.some((key) => key.kid === kid && key.kty === 'RSA');

/** Loads cached keys, refetching once (rate-limited) when the token's key id is unknown after a rotation. */
async function keysFor(env, now, url, kid) {
  const cache = cacheFor(url);
  const keys = await loadKeys(env, now, url);
  if (!keys || hasSigningKey(keys, kid)) return keys;
  if (now - cache.fetchedAt < KEY_REFRESH_MIN_SECONDS) return keys;
  return loadKeys(env, now, url, true);
}

async function verifySignature(parts, header, keys) {
  const jwk = keys.find((key) => key.kid === header.kid && key.kty === 'RSA');
  if (!jwk) return false;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const input = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const signature = base64UrlToBytes(parts[2]);
  return crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, signature, input);
}

const validHeader = (header) => typeof header === 'object' && header !== null && header.alg === 'RS256' && typeof header.kid === 'string';
const currentSeconds = (env) => Math.floor((env.NOW?.() ?? Date.now()) / 1000);

/** Parses the token and rejects malformed or already-expired ones before any JWKS fetch, so junk tokens never cost a network call. */
function parseLiveToken(token, now) {
  const parsed = token ? parseToken(token) : null;
  if (!parsed || !validHeader(parsed.header)) return null;
  const exp = parsed.claims?.exp;
  return Number.isFinite(exp) && exp + CLOCK_LEEWAY_SECONDS > now ? parsed : null;
}

async function verifySignatureSafe(token, env, url) {
  const now = currentSeconds(env);
  const parsed = parseLiveToken(token, now);
  if (!parsed) return null;
  const keys = await keysFor(env, now, url, parsed.header.kid);
  if (!keys) throw new KeysUnavailableError('signing keys unavailable');
  if (!(await verifySignature(parsed.parts, parsed.header, keys))) return null;
  return { claims: parsed.claims, now };
}

export async function verifyRs256Token(token, env, url) {
  try { return await verifySignatureSafe(token, env, url); }
  catch (error) {
    if (error instanceof KeysUnavailableError) throw error;
    return null;
  }
}

/** The issuer claim as the token states it, before any signature check. Only used to choose a verifier. */
const unverifiedIssuer = (token) => (typeof token === 'string' ? parseToken(token)?.claims?.iss : undefined);

/** Splits a comma-separated config value into trimmed, non-empty entries. */
const splitList = (value) => String(value ?? '').split(',').map((item) => item.trim()).filter(Boolean);

/**
 * Public Clerk settings from wrangler vars. Every value is public: PEM public keys from the Clerk dashboard,
 * issuers (`https://<clerk frontend domain>`) and the frontend origins Clerk may issue sessions to.
 * Each is a comma-separated list so beta and production instances can both be trusted by one Worker.
 */
function clerkSettings(env) {
  const settings = {
    jwtKeys: splitList(String(env.CLERK_JWT_KEY ?? '').replaceAll('\\n', '\n')),
    issuers: splitList(env.CLERK_ISSUER),
    parties: splitList(env.CLERK_AUTHORIZED_PARTIES).map((party) => party.replace(/\/+$/, '')),
  };
  return settings.jwtKeys.length && settings.issuers.length && settings.parties.length ? settings : null;
}

/** Header category Clerk stamps on session tokens. Other categories (JWT templates, machine tokens) are not sign-in tokens. */
const CLERK_SESSION_CATEGORY = 'cl_B7d4PD111AAA';

/** Imports a PEM SPKI RSA public key for RS256 verification. */
const importPemPublicKey = (pem) => crypto.subtle.importKey(
  'spki',
  base64UrlToBytes(pem.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '')),
  { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
  false,
  ['verify'],
);

/** True when any configured key verifies the signature. A key that fails to import simply never matches. */
async function signedByConfiguredKey(parts, pems) {
  const input = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const signature = base64UrlToBytes(parts[2]);
  for (const pem of pems) {
    try {
      if (await crypto.subtle.verify('RSASSA-PKCS1-v1_5', await importPemPublicKey(pem), signature, input)) return true;
    } catch {
      // Not this key; try the next one.
    }
  }
  return false;
}

/** Header checks: RS256, and the session category when Clerk stamps one. */
const headerIsClerkSession = (header) => header.alg === 'RS256'
  && (header.cat === undefined || header.cat === CLERK_SESSION_CATEGORY);

/** Time window: not expired, and not used before its nbf or iat, each with leeway. */
const timeWindowIsValid = (claims, now) => Number.isFinite(claims.exp) && claims.exp + CLOCK_LEEWAY_SECONDS > now
  && (claims.nbf === undefined || claims.nbf - CLOCK_LEEWAY_SECONDS <= now)
  && (claims.iat === undefined || claims.iat - CLOCK_LEEWAY_SECONDS <= now);

/** Clerk's session checks: pinned issuer, authorized frontend origin, subject, and the time window. */
function clerkClaimsAreValid(header, claims, settings, now) {
  return headerIsClerkSession(header)
    && settings.issuers.includes(claims.iss)
    && settings.parties.includes(claims.azp)
    && typeof claims.sub === 'string' && claims.sub.length > 0
    && timeWindowIsValid(claims, now);
}

/**
 * Verifies a Clerk session token against the instance's public key(s), with no network call. Returns the claims, or
 * null when Clerk is not configured or the token is not a valid Clerk session. Uses the real clock, as Clerk's SDK does.
 */
async function verifyClerkSession(token, env) {
  const settings = clerkSettings(env);
  if (!settings) return null;
  try {
    const parsed = parseToken(token);
    if (!parsed || !clerkClaimsAreValid(parsed.header, parsed.claims, settings, Math.floor(Date.now() / 1000))) return null;
    return (await signedByConfiguredKey(parsed.parts, settings.jwtKeys)) ? parsed.claims : null;
  } catch {
    return null;
  }
}

/**
 * Accepts a Firebase ID token (the live 2.x app) or a Clerk session token (beta and v3). The token's stated issuer
 * picks the verifier; each verifier still checks the signature, so a forged issuer gains nothing.
 */
export async function verifyToken(token, env) {
  const project = env.FIREBASE_PROJECT_ID;
  if (!project || unverifiedIssuer(token) !== `https://securetoken.google.com/${project}`) return verifyClerkSession(token, env);
  try {
    const verified = await verifySignatureSafe(token, env, JWKS_URL);
    return verified && claimsAreValid(verified.claims, project, verified.now) ? verified.claims : null;
  } catch (error) {
    if (error instanceof KeysUnavailableError) throw error;
    return null;
  }
}

export function constantTimeEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

export async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
