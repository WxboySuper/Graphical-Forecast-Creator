/**
 * Serves Auto-TSTM guidance from R2, written by scripts/tstm/publish.py in the scheduled GitHub Actions run.
 *
 * It answers the same two routes the VPS answers, with the same JSON and error reasons, so the app can
 * point at this Worker without a client change:
 *   GET /api/tstm/latest?day=1|2&period=full   the stored guidance for one day
 *   GET /api/tstm/status                       per-day, per-period cache health
 *
 * Only the `full` period is ever stored (the ingestion writes nothing else), so 4hr and 1hr are cache misses.
 * Responses are cached per colo for EDGE_TTL_SECONDS, so R2 is read on a cache miss only. The Worker holds
 * Better Stack sync needs BETTERSTACK_API_TOKEN and related Worker secrets (see docs/operations/auto-tstm-operations.md); the cron skips safely when absent.
 */

import {
  classifyTstmHealth,
  healthCacheTtlSeconds,
  healthHttpStatus,
  healthJsonBody,
} from './tstm-health-logic.mjs';
import { readBetterStackConfig, runTstmStatusSync } from './tstm-status-sync.mjs';
import { scrubLogText } from './log-scrub.mjs';

/** Cloudflare cron for Better Stack status sync (also registered on gfc-beta). */
export const TSTM_STATUS_SYNC_CRON = '3,33 * * * *';

const TSTM_PREFIX = 'tstm/v1';
const SUPPORTED_DAYS = new Set([1, 2]);
const VALID_PERIODS = new Set(['full', '4hr', '1hr']);
const STORED_PERIOD = 'full';
const EXPIRATION_HOURS = 6;
// Keep in step with MAX_OBJECT_BYTES in scripts/tstm/publish.py. A larger object is treated as corrupt.
const MAX_OBJECT_BYTES = 1024 * 1024;
const EDGE_TTL_SECONDS = 300;
// Short cache for "no data yet" answers, so a missing object is not re-read from R2 on every poll.
// Health JSON TTL is computed by healthCacheTtlSeconds(classification) in handleHealth.
const MISS_TTL_SECONDS = 60;
const NO_STORE = { 'Cache-Control': 'no-store' };
const MISS_CACHE = { 'Cache-Control': `public, max-age=${MISS_TTL_SECONDS}` };

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers } });

const apiError = (status, error, reason, headers = {}) =>
  json(reason ? { error, reason } : { error }, status, headers);

const objectKey = (day) => `${TSTM_PREFIX}/day${day}/${STORED_PERIOD}.json`;

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Checks timestamps consumed by the client and health freshness monitor. */
const isValidTimestamp = (value) => typeof value === 'string' && Number.isFinite(Date.parse(value));
/** Validates GeoJSON feature fields consumed by the app. */
const isValidFeature = (feature) => isPlainObject(feature) && feature.type === 'Feature'
  && isPlainObject(feature.properties) && Object.hasOwn(feature, 'geometry');
/** Accepts complete thunder-free forecasts but rejects malformed feature collections. */
const hasValidFeatureList = (features) => Array.isArray(features) && features.every(isValidFeature);
/** A stored object must carry the fields the app reads. Anything else is treated as corrupt. */
const isStoredObject = (data, day) => isPlainObject(data)
  && isValidTimestamp(data.run)
  && data.day === day
  && data.period === STORED_PERIOD
  && data.complete === true
  && hasValidFeatureList(data.features)
  && isValidTimestamp(data.effectiveEnd)
  && isValidTimestamp(data.ingestedAt);

/** Mirrors isCacheExpired in server/tstm-ingestion.js: the window closes plus a grace period. */
const isExpired = (data, now) => {
  const effectiveEnd = Date.parse(data.effectiveEnd);
  if (!Number.isFinite(effectiveEnd)) return true;
  return now > effectiveEnd + EXPIRATION_HOURS * 3600_000;
};

/** Fetches the object's text from R2, reporting a miss, an oversize object, or a failing read. */
const loadObjectText = async (bucket, day) => {
  try {
    const object = await bucket.get(objectKey(day));
    if (!object) return { state: 'miss' };
    if (object.size > MAX_OBJECT_BYTES) return { state: 'corrupt' };
    return { state: 'text', text: await object.text() };
  } catch {
    return { state: 'storage_error' };
  }
};

/** Parses stored JSON, or returns undefined when it is not valid JSON. */
const parseJson = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/**
 * Reads one stored day from R2. A miss, an oversize object, or unparseable JSON is reported as a state.
 * A failing R2 read (outage, timeout, binding error) is reported as `storage_error`, never thrown.
 */
const readStored = async (bucket, day) => {
  const loaded = await loadObjectText(bucket, day);
  if (loaded.state !== 'text') return loaded;
  const data = parseJson(loaded.text);
  return data !== undefined && isStoredObject(data, day) ? { state: 'hit', data } : { state: 'corrupt' };
};

const handleLatest = async (url, bucket, now) => {
  const day = Number(url.searchParams.get('day'));
  if (!SUPPORTED_DAYS.has(day)) return apiError(400, 'day must be 1 or 2.');
  const period = url.searchParams.get('period') ?? STORED_PERIOD;
  if (!VALID_PERIODS.has(period)) return apiError(400, 'period must be full, 4hr, or 1hr.');
  if (period !== STORED_PERIOD) return apiError(404, 'No cached TSTM data available.', 'cache_miss', MISS_CACHE);

  const entry = await readStored(bucket, day);
  if (entry.state === 'storage_error') {
    return apiError(503, 'TSTM storage is temporarily unavailable.', 'unavailable', NO_STORE);
  }
  if (entry.state === 'miss') return apiError(404, 'No cached TSTM data available.', 'cache_miss', MISS_CACHE);
  if (entry.state === 'corrupt') return apiError(404, 'Cached TSTM data is unavailable.', 'cache_corrupt', MISS_CACHE);
  if (isExpired(entry.data, now)) return apiError(404, 'Cached TSTM data has expired.', 'cache_stale', MISS_CACHE);
  return json(entry.data, 200, { 'Cache-Control': `public, max-age=${EDGE_TTL_SECONDS}` });
};

/** Health of the stored `full` period for one day. */
const periodHealth = async (bucket, day, now) => {
  const entry = await readStored(bucket, day);
  if (entry.state === 'storage_error') {
    return { available: false, reason: 'unavailable', storageReadError: true };
  }
  if (entry.state === 'miss') return { available: false, reason: 'cache_miss' };
  if (entry.state === 'corrupt') return { available: false, reason: 'cache_corrupt' };
  const { run, ingestedAt, effectiveEnd } = entry.data;
  if (isExpired(entry.data, now)) return { available: false, stale: true, reason: 'cache_stale', run, ingestedAt, effectiveEnd };
  return { available: true, stale: false, run, ingestedAt, effectiveEnd };
};

const PUBLIC_HEALTH_FIELDS = ['available', 'stale', 'reason', 'run', 'ingestedAt', 'effectiveEnd'];
/** Public health entry: allowlists the fields the status API contract exposes. */
const publicHealthEntry = (entry) => Object.fromEntries(
  Object.entries(entry).filter(([key]) => PUBLIC_HEALTH_FIELDS.includes(key)),
);

/** The cache health of one day: `full` from R2, and the other periods are always misses. */
const dayHealth = async (bucket, day, now) => {
  const health = { full: publicHealthEntry(await periodHealth(bucket, day, now)) };
  for (const period of VALID_PERIODS) {
    if (period !== STORED_PERIOD) health[period] = { available: false, reason: 'cache_miss' };
  }
  return health;
};

const handleStatus = async (bucket, now) => {
  const cache = {};
  for (const day of SUPPORTED_DAYS) cache[`day${day}`] = await dayHealth(bucket, day, now);
  return json({ cache }, 200, { 'Cache-Control': `public, max-age=${EDGE_TTL_SECONDS}` });
};

/**
 * Collects per-day health entries for both stored days, keeping internal storage-read flags for the sync.
 *
 * @param {object} bucket R2 binding holding the stored Auto-TSTM objects.
 * @param {number} now Current time in milliseconds since epoch.
 * @returns {Promise<Array<[number, object]>>}
 */
export const collectTstmHealthEntries = async (bucket, now) => Promise.all(
  [...SUPPORTED_DAYS].map(async (day) => [day, await periodHealth(bucket, day, now)]),
);

/**
 * Late-only ingestion issues return 200 with a stale marker. Availability failures return 503.
 *
 * @param {object} bucket
 * @param {number} now
 */
const handleHealth = async (bucket, now) => {
  const entries = await collectTstmHealthEntries(bucket, now);
  const classification = classifyTstmHealth(entries, now);
  const ttl = healthCacheTtlSeconds(classification);
  return json(healthJsonBody(classification), healthHttpStatus(classification), { 'Cache-Control': `public, max-age=${ttl}` });
};

/** Routes one GET to its handler. Storage problems answer 503 and are never cached. */
const route = (url, env, now) => {
  const bucket = env?.TSTM_BUCKET;
  if (!bucket || typeof bucket.get !== 'function') {
    if (url.pathname === '/api/tstm/health') return json({ ok: false, failing: ['tstm.storage'] }, 503, { 'Cache-Control': 'public, max-age=5' });
    return apiError(503, 'TSTM storage is not configured.', undefined, NO_STORE);
  }
  if (url.pathname === '/api/tstm/latest') return handleLatest(url, bucket, now);
  if (url.pathname === '/api/tstm/status') return handleStatus(bucket, now);
  if (url.pathname === '/api/tstm/health') return handleHealth(bucket, now);
  return apiError(404, 'Not found.', undefined, NO_STORE);
};

const allowedOrigins = (env) => new Set(String(env?.CORS_ALLOWED_ORIGINS || '').split(',').map((value) => value.trim()).filter(Boolean));

/** Adds CORS headers per request. Kept out of the cached response, so one origin's headers never reach another. */
const withCors = (response, origin, allowed) => {
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.append('Vary', 'Origin');
  if (origin && allowed.has(origin)) headers.set('Access-Control-Allow-Origin', origin);
  return new Response(response.body, { status: response.status, headers });
};

/**
 * Applies the same CORS headers as a data answer to a response the Worker makes before this module runs,
 * such as a read-limit refusal, so an allowed browser origin can read its status and error.
 */
export const tstmCorsResponse = (response, request, env) => withCors(response, request.headers.get('Origin'), allowedOrigins(env));

/** Cache successful and missing data answers plus short-lived health failures. */
const isCacheable = (response, request) => ([200, 404].includes(response.status)
  || (response.status === 503 && new URL(request.url).pathname === '/api/tstm/health'))
  && response.headers.get('Cache-Control')?.includes('max-age=') === true;

/** A cache read that treats a failing cache as a miss, so the route still answers. */
const lookupCache = async (cache, key) => {
  try {
    return await cache.match(key);
  } catch {
    return undefined;
  }
};

/** Runs the write after the response is sent when the runtime allows it, otherwise awaits it. */
const settleWrite = (ctx, write) => (ctx?.waitUntil ? ctx.waitUntil(write) : write);

/**
 * The edge-cache key. Query parameters the handlers ignore are dropped, so they cannot split one
 * answer across several cache entries. `latest` keeps day and period, with period defaulting to full.
 */
const cacheKeyUrl = (url) => {
  if (url.pathname !== '/api/tstm/latest') return `${url.origin}${url.pathname}`;
  const day = encodeURIComponent(url.searchParams.get('day') ?? '');
  const period = encodeURIComponent(url.searchParams.get('period') ?? STORED_PERIOD);
  return `${url.origin}${url.pathname}?day=${day}&period=${period}`;
};

/** Caches 200 and 404 responses that carry a max-age, keyed by the normalized GET URL. */
const cachedRoute = async (request, env, ctx, now) => {
  const cache = globalThis.caches?.default;
  if (!cache) return route(new URL(request.url), env, now);
  const key = new Request(cacheKeyUrl(new URL(request.url)), { method: 'GET' });
  const hit = await lookupCache(cache, key);
  if (hit) return hit;
  const response = await route(new URL(request.url), env, now);
  if (isCacheable(response, request)) {
    // A failed cache write only costs a later R2 read, so it is ignored rather than failing the response.
    await settleWrite(ctx, cache.put(key, response.clone()).catch(() => undefined));
  }
  return response;
};

/**
 * Runs the Better Stack status sync from Worker bindings.
 * Returns false when the sync skipped, and rethrows sync failures after logging.
 *
 * @param {object} env
 * @returns {Promise<boolean>}
 */
export const runTstmStatusSyncFromEnv = async (env) => {
  const bucket = env?.TSTM_BUCKET;
  if (!bucket || typeof bucket.get !== 'function') {
    console.error('[tstm-worker] status sync skipped: TSTM_BUCKET missing');
    return false;
  }
  if (!readBetterStackConfig(env)) {
    console.info('[tstm-worker] status sync skipped: Better Stack config missing');
    return false;
  }
  try {
    const now = Date.now();
    const entries = await collectTstmHealthEntries(bucket, now);
    return await runTstmStatusSync({ env, now, entries });
  } catch (error) {
    console.error('[tstm-worker] status sync error', scrubLogText(error instanceof Error ? error.message : String(error)));
    throw error;
  }
};

export default {
  async scheduled(controller, env) {
    if (controller?.cron !== TSTM_STATUS_SYNC_CRON) return;
    await runTstmStatusSyncFromEnv(env);
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const allowed = allowedOrigins(env);

    if (request.method === 'OPTIONS') {
      if (origin && !allowed.has(origin)) return withCors(new Response(null, { status: 403, headers: NO_STORE }), origin, allowed);
      return withCors(new Response(null, {
        status: 204,
        headers: { 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS', 'Access-Control-Max-Age': '86400', ...NO_STORE },
      }), origin, allowed);
    }
    if (!['GET', 'HEAD'].includes(request.method)) {
      return withCors(apiError(405, 'Method not allowed.', undefined, { Allow: 'GET, HEAD, OPTIONS', ...NO_STORE }), origin, allowed);
    }
    if (!['/api/tstm/latest', '/api/tstm/status', '/api/tstm/health'].includes(url.pathname)) {
      return withCors(apiError(404, 'Not found.', undefined, NO_STORE), origin, allowed);
    }

    const response = await cachedRoute(request, env, ctx, Date.now());
    const shaped = request.method === 'HEAD' ? new Response(null, { status: response.status, headers: response.headers }) : response;
    return withCors(shaped, origin, allowed);
  },
};
