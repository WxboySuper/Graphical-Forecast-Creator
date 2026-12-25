/**
 * Shared guards and API clients for the private v3 test copy (Worker gfc-v3-test).
 *
 * Every entry point goes through these checks so a live key, another Worker or a
 * non-test URL is refused before any request is made. Secrets are only read from
 * the env file named by GFC_V3_TEST_ENV_FILE and are redacted from errors.
 */
import { createPublicKey } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

export const WORKER_NAME = 'gfc-v3-test';
export const ENV_FILE_VAR = 'GFC_V3_TEST_ENV_FILE';
export const URL_VAR = 'GFC_V3_TEST_URL';
export const CONFIG_VAR = 'GFC_V3_TEST_WRANGLER_CONFIG';

const KEY_PREFIXES = {
  CLERK_PUBLISHABLE_KEY: 'pk_test_',
  CLERK_SECRET_KEY: 'sk_test_',
  STRIPE_SECRET_KEY: 'sk_test_',
};

/** Masks anything shaped like a Clerk or Stripe credential, including ones an API echoes back. */
export const redact = (text) => String(text)
  .replace(/\b(sk|pk|rk|whsec)_[A-Za-z0-9_*$=+/-]+/g, '$1_[redacted]')
  .replace(/__clerk_testing_token=[^&\s"']+/g, '__clerk_testing_token=[redacted]')
  .replace(/https:\/\/gfc-v3-test\.[A-Za-z0-9.-]+\.workers\.dev/g, 'https://[test-url]');

/** Throws for any key that is present but is not a test key. Never includes the value. */
export function assertTestKeys(keys) {
  for (const [name, prefix] of Object.entries(KEY_PREFIXES)) {
    const value = keys[name];
    if (value && !value.startsWith(prefix)) throw new Error(`Refusing ${name}: it is not a test key (expected ${prefix}...).`);
  }
}

const isTestHost = (hostname) => hostname.startsWith(`${WORKER_NAME}.`) && hostname.endsWith('.workers.dev');

/** Plain https on the default port, without embedded credentials. */
const isPlainHttps = (url) => url.protocol === 'https:' && [url.port, url.username, url.password].every((part) => !part);

/** Only the test Worker's own workers.dev hostname is accepted; returns its origin. */
export function assertTestUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error(`${URL_VAR} is not a valid URL.`); }
  if (!isPlainHttps(url) || !isTestHost(url.hostname)) {
    throw new Error(`Refusing ${URL_VAR}: it must be https://${WORKER_NAME}.<account>.workers.dev.`);
  }
  return url.origin;
}

function readKeys(path) {
  const parsed = parseEnv(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  return Object.fromEntries(Object.keys(KEY_PREFIXES).map((name) => [name, (parsed[name] ?? '').trim()]));
}

const notReady = (reason) => ({ ready: false, reason });

/**
 * Reads the key file and test URL. Returns { ready: false, reason } while anything is
 * absent, so specs can skip; throws if something present is not safe to use.
 */
export function loadTestEnv(env = process.env) {
  const path = env[ENV_FILE_VAR];
  if (!path || !existsSync(path)) return notReady(`${ENV_FILE_VAR} does not name an existing env file.`);
  const keys = readKeys(path);
  assertTestKeys(keys);
  const missing = Object.keys(keys).filter((name) => !keys[name]);
  if (missing.length) return notReady(`The env file is missing ${missing.join(', ')}.`);
  if (!env[URL_VAR]) return notReady(`${URL_VAR} is not set.`);
  return { ready: true, keys, origin: assertTestUrl(env[URL_VAR]) };
}

/** Decodes the development Frontend API host that a Clerk publishable key carries. */
export function frontendApiHost(publishableKey) {
  assertTestKeys({ CLERK_PUBLISHABLE_KEY: publishableKey });
  const decoded = Buffer.from(publishableKey.slice('pk_test_'.length), 'base64').toString('utf8');
  const host = decoded.endsWith('$') ? decoded.slice(0, -1) : '';
  if (!/^[a-z0-9-]+\.clerk\.accounts\.dev$/.test(host)) throw new Error('The publishable key does not name a Clerk development instance.');
  return host;
}

/** Encodes nested objects the way Stripe's form API expects: a[b][0][c]=d. */
export function formEncode(params, prefix = '', out = new URLSearchParams()) {
  for (const [key, value] of Object.entries(params)) {
    const name = prefix ? `${prefix}[${key}]` : key;
    if (value === undefined || value === null) continue;
    if (typeof value === 'object') formEncode(value, name, out);
    else out.append(name, String(value));
  }
  return out;
}

/** The first message in either Stripe's or Clerk's error shape. */
function errorDetail(body) {
  const [first] = [body.error, ...(body.errors ?? [])].filter(Boolean);
  return first?.long_message || first?.message || 'no detail';
}

async function readJson(response, label) {
  const body = await response.json().catch(() => ({}));
  if (response.ok) return body;
  throw new Error(redact(`${label} failed with ${response.status}: ${errorDetail(body)}`));
}

const isLive = (item) => item.livemode === true;
const hasLiveObject = (body) => [body, ...(Array.isArray(body.data) ? body.data : [])].some(isLive);

/** GET parameters go in the query string; everything else is a form body. */
function stripeRequest(method, path, params) {
  const url = `https://api.stripe.com/v1/${path}`;
  if (!params) return { url };
  return method === 'GET' ? { url: `${url}?${formEncode(params)}` } : { url, body: formEncode(params) };
}

/** Stripe REST client that refuses non-test keys and any livemode object. */
export function createStripeClient(secretKey, fetchImpl = fetch) {
  if (!secretKey) throw new Error('STRIPE_SECRET_KEY is missing.');
  assertTestKeys({ STRIPE_SECRET_KEY: secretKey });
  return async (method, path, params) => {
    const { url, body: form } = stripeRequest(method, path, params);
    const response = await fetchImpl(url, {
      method, body: form, headers: { Authorization: `Bearer ${secretKey}` }, signal: AbortSignal.timeout(30_000),
    });
    const body = await readJson(response, `Stripe ${method} ${path.split('?')[0]}`);
    if (hasLiveObject(body)) throw new Error('Refusing to continue: Stripe returned a live-mode object.');
    return body;
  };
}

/** Clerk Backend API client that refuses non-test keys. */
export function createClerkClient(secretKey, fetchImpl = fetch) {
  if (!secretKey) throw new Error('CLERK_SECRET_KEY is missing.');
  assertTestKeys({ CLERK_SECRET_KEY: secretKey });
  return async (method, path, body) => readJson(await fetchImpl(`https://api.clerk.com/v1/${path}`, {
    method,
    headers: { Authorization: `Bearer ${secretKey}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(30_000),
  }), `Clerk ${method} ${path.split('?')[0]}`);
}

const isSigningKey = (key) => key.kty === 'RSA' && (key.use ?? 'sig') === 'sig';

/**
 * Derives the CLERK_JWT_KEY PEM from the development instance JWKS. The signing key
 * must also be listed by the secret key's instance, so a mismatched pair is caught here.
 */
export async function deriveJwtKey(keys, fetchImpl = fetch) {
  const host = frontendApiHost(keys.CLERK_PUBLISHABLE_KEY);
  const published = await readJson(await fetchImpl(`https://${host}/.well-known/jwks.json`, { signal: AbortSignal.timeout(30_000) }), 'Clerk JWKS');
  const own = await createClerkClient(keys.CLERK_SECRET_KEY, fetchImpl)('GET', 'jwks');
  const signing = (published.keys ?? []).filter((key) => isSigningKey(key) && !String(key.kid).includes(':'));
  if (signing.length !== 1) throw new Error(`Expected one RSA signing key in the Clerk JWKS, found ${signing.length}.`);
  if (!(own.keys ?? []).some((key) => key.kid === signing[0].kid)) {
    throw new Error('CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY belong to different Clerk instances.');
  }
  return createPublicKey({ key: signing[0], format: 'jwk' }).export({ type: 'spki', format: 'pem' }).toString();
}
