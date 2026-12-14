// Single source of truth for server-backed features; mirrors server/lib/flags.js SERVER_FEATURES derivation.
import flagsRegistry from '../server/flags.json' with { type: 'json' };

// Copied verbatim from beta-sentry-utils.mjs and beta-worker-utils.mjs (readLimitedBody).
// Inlined because those beta modules do not exist on stable/2.x and this Worker must run from either branch.
const parseSentryDsn = (value) => {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^https:\/\/(?:[^@/]+@)?(o\d+\.ingest(?:\.[a-z0-9-]+)?\.sentry\.io)\/(\d+)\/?$/iu);
  // Restrict forwarding to Sentry's hosted ingest domains to prevent arbitrary DSNs becoming an SSRF proxy.
  return match ? { host: match[1].toLowerCase(), projectId: match[2] } : null;
};

const parseSentryEnvelopeDsn = (envelope) => {
  const firstLine = new TextDecoder().decode(envelope).split('\n').find((line) => line.trim());
  if (!firstLine) return null;
  try { return parseSentryDsn(JSON.parse(firstLine)?.dsn); } catch { return null; }
};

async function readLimitedBody(request, limit) {
  const contentLength = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(contentLength) && contentLength > limit) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

export const STATELESS_ROUTES_FLAG = 'STATELESS_API_ROUTES_ENABLED';
const MAX_SENTRY_ENVELOPE_BYTES = 100 * 1024;
const SENTRY_UPSTREAM_TIMEOUT_MS = 5000;
const RATE_LIMIT_MAX = 120;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const TOO_MANY_REQUESTS_BODY = 'Too many requests, please try again later.';

const MONTHLY_DISPLAY_PRICE = '$3/month';
const ANNUAL_PROMO_DISPLAY_PRICE = '$25/year';
const ANNUAL_STANDARD_DISPLAY_PRICE = '$30/year';

const SERVER_TARGETS = ['local', 'beta', 'staging', 'production'];
const CAPABILITY_REASON = {
  AVAILABLE: 'available',
  REGISTRY_DISABLED: 'registry_disabled',
  DEPLOYMENT_DISABLED: 'deployment_disabled',
  EMERGENCY_DISABLED: 'emergency_disabled',
  UNKNOWN: 'unknown',
};

/** True only for the exact opt-in value; every other value (including unset) keeps requests on the VPS proxy. */
export const isStatelessRoutesEnabled = (env) =>
  env?.[STATELESS_ROUTES_FLAG] === 'true' || env?.[STATELESS_ROUTES_FLAG] === true;

/** Returns a flag value for a target, or its default. Mirrors server/lib/flags.js resolveFlag. */
const resolveFlagValue = (entry, target) => {
  const value = entry.values ? entry.values[target] : undefined;
  return value === undefined ? entry.default : value;
};

/** Server-backed flags keyed by flag name. Mirrors server/lib/flags.js. */
const SERVER_FEATURES = Object.fromEntries(
  Object.entries(flagsRegistry.flags)
    .filter(([, entry]) => entry.capability)
    .map(([name, entry]) => [
      name,
      {
        serverCapabilityKey: entry.capability,
        label: entry.label,
        exposure: Object.fromEntries(flagsRegistry.targets.map((target) => [target, resolveFlagValue(entry, target) === true])),
      },
    ]),
);

const KNOWN_SERVER_CAPABILITY_KEYS = new Set(
  Object.values(SERVER_FEATURES).map((feature) => feature.serverCapabilityKey),
);

/** Resolves a deployment target, throwing on an invalid explicit value. Mirrors server/lib/serverTarget.js. */
const resolveServerTarget = (value) => {
  if (value === undefined || value === '') return 'local';
  if (SERVER_TARGETS.includes(value)) return value;
  throw new Error(`Invalid SERVER_TARGET ${JSON.stringify(value)}. Expected one of: ${SERVER_TARGETS.join(', ')}.`);
};

/** SERVER_TARGET wins; a valid SENTRY_ENVIRONMENT is the fallback; anything else is local. Mirrors getServerTarget. */
const getServerTarget = (env) => {
  if (env.SERVER_TARGET !== undefined && env.SERVER_TARGET !== '') return resolveServerTarget(env.SERVER_TARGET);
  if (env.SENTRY_ENVIRONMENT !== undefined && env.SENTRY_ENVIRONMENT !== '' && SERVER_TARGETS.includes(env.SENTRY_ENVIRONMENT)) {
    return env.SENTRY_ENVIRONMENT;
  }
  return 'local';
};

/** Returns true when the value contains ASCII control characters. */
const hasControlCharacters = (value) => {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
};

/** Parses EMERGENCY_DISABLED_CAPABILITIES into a validated disable set. Malformed values fail closed with zero disables. */
const parseEmergencyDisabledCapabilities = (env) => {
  const rawValue = env.EMERGENCY_DISABLED_CAPABILITIES;
  if (rawValue === undefined || rawValue === '') return new Set();
  if (typeof rawValue !== 'string') return new Set();
  const trimmed = rawValue.trim();
  if (!trimmed) return new Set();
  if (trimmed.toLowerCase() === 'true' || trimmed.toLowerCase() === 'false') return new Set();
  if (hasControlCharacters(trimmed)) return new Set();
  const disabledKeys = new Set();
  for (const entry of trimmed.split(',')) {
    const capabilityKey = entry.trim();
    if (capabilityKey && KNOWN_SERVER_CAPABILITY_KEYS.has(capabilityKey)) disabledKeys.add(capabilityKey);
  }
  return disabledKeys;
};

/** Returns the server-backed feature entry for a capability key, if declared. */
const findFeatureByCapabilityKey = (capabilityKey) => {
  for (const [featureKey, definition] of Object.entries(SERVER_FEATURES)) {
    if (definition.serverCapabilityKey === capabilityKey) return { featureKey, definition };
  }
  return null;
};

/** Resolves why a capability is available or not. Precedence mirrors server/lib/capabilityStatus.js. */
const resolveCapabilityAvailability = (capabilityKey, env, target) => {
  const feature = findFeatureByCapabilityKey(capabilityKey);
  if (!feature) return { available: false, reason: CAPABILITY_REASON.UNKNOWN };
  if (feature.definition.exposure[target] !== true) return { available: false, reason: CAPABILITY_REASON.REGISTRY_DISABLED };
  if (parseEmergencyDisabledCapabilities(env).has(capabilityKey)) return { available: false, reason: CAPABILITY_REASON.EMERGENCY_DISABLED };
  if (env[capabilityKey] !== 'true') return { available: false, reason: CAPABILITY_REASON.DEPLOYMENT_DISABLED };
  return { available: true, reason: CAPABILITY_REASON.AVAILABLE };
};

/** Returns public capability status for registry-exposed server-backed features. Throws on an invalid SERVER_TARGET. */
export const getPublicCapabilityStatus = (env) => {
  const target = getServerTarget(env);
  const capabilities = {};
  for (const definition of Object.values(SERVER_FEATURES)) {
    if (definition.exposure[target] !== true) continue;
    const result = resolveCapabilityAvailability(definition.serverCapabilityKey, env, target);
    capabilities[definition.serverCapabilityKey] = { available: result.available, reason: result.reason };
  }
  return { capabilities };
};

/** Parses an ISO date env var and returns null when absent or invalid. Mirrors server/billing-config.js parseDateEnv. */
const parseDateEnv = (value) => {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

/** True when the annual intro pricing window is currently active. */
const isAnnualPromoActive = (env, now) => {
  if (!env.STRIPE_PRICE_ANNUAL_PROMO) return false;
  const promoStart = parseDateEnv(env.STRIPE_PROMO_START);
  const promoEnd = parseDateEnv(env.STRIPE_PROMO_END);
  if (!promoStart || !promoEnd) return false;
  return now >= promoStart && now <= promoEnd;
};

/** True when the minimum Firebase Admin credential env vars are present. Presence only; the key is never parsed here. */
const hasFirebaseAdminConfig = (env) =>
  Boolean(env.FIREBASE_ADMIN_PROJECT_ID && env.FIREBASE_ADMIN_CLIENT_EMAIL && env.FIREBASE_ADMIN_PRIVATE_KEY);

/** Returns the public billing config. Mirrors getPublicBillingConfig in server/billing-config.js. */
export const getPublicBillingConfig = (env, now = new Date()) => {
  const monthlyPriceId = env.STRIPE_PRICE_MONTHLY || '';
  const promoActive = isAnnualPromoActive(env, now);
  const annualPriceId = promoActive && env.STRIPE_PRICE_ANNUAL_PROMO
    ? env.STRIPE_PRICE_ANNUAL_PROMO
    : env.STRIPE_PRICE_ANNUAL_STANDARD || '';
  const billingEnabled = Boolean(env.STRIPE_SECRET_KEY && monthlyPriceId && annualPriceId);
  const checkoutEnabled = billingEnabled && hasFirebaseAdminConfig(env) && Boolean(env.APP_BASE_URL);
  return {
    billingEnabled,
    checkoutEnabled,
    annualPromoActive: promoActive,
    monthlyDisplayPrice: MONTHLY_DISPLAY_PRICE,
    annualDisplayPrice: promoActive && env.STRIPE_PRICE_ANNUAL_PROMO ? ANNUAL_PROMO_DISPLAY_PRICE : ANNUAL_STANDARD_DISPLAY_PRICE,
  };
};

// Per-isolate fixed-window counters. Workers isolates are disposable and not shared across PoPs,
// so this is a best-effort local limit, not the VPS global limit. See the PR description.
const rateLimitBuckets = new Map();

/** Clears every rate-limit bucket. Intended for tests. */
export const resetStatelessRateLimits = () => {
  rateLimitBuckets.clear();
};

/** Counts one request against a route bucket and reports the standard RateLimit header values. */
const takeRateLimitToken = (routeKey, clientIp, nowMs = Date.now()) => {
  const key = `${routeKey}:${clientIp}`;
  let bucket = rateLimitBuckets.get(key);
  if (!bucket || nowMs >= bucket.resetAt) {
    if (rateLimitBuckets.size > 1024) {
      for (const [storedKey, stored] of rateLimitBuckets) {
        if (nowMs >= stored.resetAt) rateLimitBuckets.delete(storedKey);
      }
    }
    bucket = { count: 0, resetAt: nowMs + RATE_LIMIT_WINDOW_MS };
    rateLimitBuckets.set(key, bucket);
  }
  bucket.count += 1;
  const resetSeconds = Math.max(0, Math.ceil((bucket.resetAt - nowMs) / 1000));
  return {
    allowed: bucket.count <= RATE_LIMIT_MAX,
    remaining: Math.max(0, RATE_LIMIT_MAX - bucket.count),
    resetSeconds,
  };
};

const rateLimitHeaders = (limit) => ({
  'RateLimit-Limit': String(RATE_LIMIT_MAX),
  'RateLimit-Policy': `${RATE_LIMIT_MAX};w=60`,
  'RateLimit-Remaining': String(limit.remaining),
  'RateLimit-Reset': String(limit.resetSeconds),
});

/** Returns the express-rate-limit shaped 429 response. */
const tooManyRequestsResponse = (limit) =>
  new Response(TOO_MANY_REQUESTS_BODY, {
    status: 429,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      ...rateLimitHeaders(limit),
      'Retry-After': String(limit.resetSeconds),
    },
  });

/** Builds a JSON response with the VPS content type and the proxy's no-store cache policy. */
const jsonResponse = (body, status, extraHeaders = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extraHeaders },
  });

/** Builds a GET response, or the HEAD equivalent with no body and the GET byte length. */
const jsonOrHeadResponse = (body, status, { isHead, extraHeaders = {} }) => {
  const text = JSON.stringify(body);
  if (!isHead) return jsonResponse(body, status, extraHeaders);
  return new Response(null, {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Length': String(new TextEncoder().encode(text).byteLength),
      ...extraHeaders,
    },
  });
};

/** Returns the client IP used as the rate-limit key. */
const rateLimitClientIp = (request) => request.headers.get('cf-connecting-ip') || 'unknown';

/** Answers GET/HEAD /api/capabilities/status from Worker env, mirroring server/capabilities.js. */
const handleCapabilitiesStatus = (request, env, isHead) => {
  const limit = takeRateLimitToken('capabilities-status', rateLimitClientIp(request));
  if (!limit.allowed) return tooManyRequestsResponse(limit);
  let body;
  try {
    body = getPublicCapabilityStatus(env);
  } catch {
    return jsonOrHeadResponse({ error: 'Internal server error.' }, 500, { isHead, extraHeaders: rateLimitHeaders(limit) });
  }
  return jsonOrHeadResponse(body, 200, { isHead, extraHeaders: rateLimitHeaders(limit) });
};

/** Answers GET/HEAD /api/billing/config from Worker env, mirroring server billing handleBillingConfig. */
const handleBillingConfig = (env, isHead) => {
  try {
    return jsonOrHeadResponse(getPublicBillingConfig(env), 200, { isHead });
  } catch {
    return jsonOrHeadResponse({ error: 'Internal server error.' }, 500, { isHead });
  }
};

/** Returns an empty-body response carrying the rate-limit headers. */
const emptyResponse = (status, limit) =>
  new Response(null, { status, headers: { 'Cache-Control': 'no-store', ...rateLimitHeaders(limit) } });

/** Forwards one validated envelope to Sentry and answers with the upstream status and no body. */
const forwardSentryEnvelope = async (configured, envelope, limit) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SENTRY_UPSTREAM_TIMEOUT_MS);
  try {
    const upstream = await fetch(`https://${configured.host}/api/${configured.projectId}/envelope/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-sentry-envelope' },
      body: envelope,
      signal: controller.signal,
    });
    return emptyResponse(upstream.status, limit);
  } catch (error) {
    return emptyResponse(error?.name === 'AbortError' ? 504 : 500, limit);
  } finally {
    clearTimeout(timeout);
  }
};

/**
 * Answers POST /api/sentry-tunnel. DSN parsing copies the beta Worker utils verbatim; status and body
 * shapes mirror server/sentry-tunnel.js (empty bodies, 413 JSON from the server error handler).
 */
const handleSentryTunnel = async (request, env) => {
  const configured = parseSentryDsn(env.SENTRY_BROWSER_DSN || env.SENTRY_DSN);
  // The VPS only registers this route when a DSN is configured, so an unconfigured Worker answers 404.
  if (!configured) return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  const limit = takeRateLimitToken('sentry-tunnel', rateLimitClientIp(request));
  if (!limit.allowed) return tooManyRequestsResponse(limit);
  try {
    const declaredSize = Number(request.headers.get('Content-Length') || 0);
    if (declaredSize > MAX_SENTRY_ENVELOPE_BYTES) {
      return jsonResponse({ error: 'Request body too large.' }, 413, rateLimitHeaders(limit));
    }
    const envelope = await readLimitedBody(request, MAX_SENTRY_ENVELOPE_BYTES);
    if (!envelope) return jsonResponse({ error: 'Request body too large.' }, 413, rateLimitHeaders(limit));
    if (!envelope.length) return emptyResponse(400, limit);
    const incoming = parseSentryEnvelopeDsn(envelope);
    if (!incoming || incoming.host !== configured.host || incoming.projectId !== configured.projectId) {
      return emptyResponse(400, limit);
    }
    return await forwardSentryEnvelope(configured, envelope, limit);
  } catch {
    return emptyResponse(500, limit);
  }
};

/** Matches Express route matching for these paths: case-insensitive with at most one trailing slash. */
const canonicalPath = (pathname) => {
  const lowered = pathname.toLowerCase();
  return lowered.length > 1 && lowered.endsWith('/') ? lowered.slice(0, -1) : lowered;
};

/**
 * Returns a response for one of the three stateless routes when the opt-in var is exactly on,
 * or null when the request must continue to the VPS proxy. Non-matching methods return null.
 */
export const handleStatelessApiRoute = async (request, requestUrl, env) => {
  if (!isStatelessRoutesEnabled(env)) return null;
  const path = canonicalPath(requestUrl.pathname);
  const isHead = request.method === 'HEAD';
  if (path === '/api/capabilities/status' && (request.method === 'GET' || isHead)) {
    return handleCapabilitiesStatus(request, env, isHead);
  }
  if (path === '/api/billing/config' && (request.method === 'GET' || isHead)) {
    return handleBillingConfig(env, isHead);
  }
  if (path === '/api/sentry-tunnel' && request.method === 'POST') {
    return handleSentryTunnel(request, env);
  }
  return null;
};

export { takeRateLimitToken };
