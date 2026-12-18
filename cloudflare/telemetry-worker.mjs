import { json } from './feedback/response.mjs';
import { handleAdmin } from './telemetry/admin.mjs';
import { handlePublic, publicServiceError } from './telemetry/public.mjs';
import { purgeOldDedupe, utcDay } from './telemetry/daily-counts.mjs';
import { DIGEST_CRON, DigestError, PURGE_CRON, sendDailyDigest } from './telemetry/digest.mjs';
import { d1ProbeHealth } from './health-checks.mjs';

export { ALLOWED_EVENTS, validateEvent } from './telemetry/events.mjs';
export { dailyHash, purgeOldDedupe, recordUnique } from './telemetry/daily-counts.mjs';

function adminResponse(request, url, env, now) {
  if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405, { 'cache-control': 'no-store' });
  return handleAdmin(request, url, env, now);
}

function serviceError(request, url, env) {
  if (url.pathname.startsWith('/v1/')) return publicServiceError(request, env);
  return json({ error: 'Telemetry service error' }, 500, { 'cache-control': 'no-store' });
}

/**
 * Checks the telemetry D1 binding with a read and a zero-row delete probe.
 *
 * @param {Request} request The incoming health request.
 * @param {object} env The Worker environment holding the telemetry D1 binding.
 * @returns {Promise<Response>} 200 when D1 answers, otherwise a named 503.
 */
const healthResponse = (request, env) => d1ProbeHealth(request, env.TELEMETRY_DB, 'telemetry', 'DELETE FROM telemetry_dedupe WHERE 0');

const bodylessHealthResponse = (response) => {
  void response.body?.cancel().catch(() => {});
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.delete('content-encoding');
  return new Response(null, { status: response.status, headers });
};

const routeHealth = async (request, url, env) => {
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  if (pathname !== '/health') return null;
  const isHead = request.method === 'HEAD';
  if (request.method !== 'GET' && !isHead) return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' } });
  const healthUrl = new URL(url);
  healthUrl.pathname = pathname;
  healthUrl.search = '';
  healthUrl.hash = '';
  const response = await healthResponse(new Request(healthUrl, { method: 'GET' }), env);
  return isHead ? bodylessHealthResponse(response) : response;
};

/**
 * Routes one telemetry request to its health, admin, or public handler.
 *
 * @param {Request} request The incoming request.
 * @param {object} env The Worker environment.
 * @param {URL} url The parsed request URL.
 * @param {number} now Current time in milliseconds.
 * @returns {Promise<Response>} The handler response.
 */
async function routeTelemetry(request, env, url, now) {
  const health = await routeHealth(request, url, env);
  if (health) return health;
  if (url.pathname === '/admin') return Response.redirect(new URL(`/admin/${url.search}`, url).href, 308);
  if (url.pathname.startsWith('/admin/')) return adminResponse(request, url, env, now);
  return handlePublic(request, url, env, now);
}

export async function fetchTelemetry(request, env) {
  const url = new URL(request.url);
  const now = env.NOW?.() ?? Date.now();
  try {
    return await routeTelemetry(request, env, url, now);
  } catch (error) {
    // Only the error type is logged: request data and error messages could carry user-supplied values.
    console.error('Telemetry request failed', error?.name ?? 'Error');
    return serviceError(request, url, env);
  }
}

async function runDigest(env, now) {
  // An unset webhook is a quiet no-op even without a database binding.
  if (!env.TELEMETRY_DISCORD_WEBHOOK_URL) return;
  if (!env.TELEMETRY_DB) {
    console.error('Telemetry Discord digest skipped: TELEMETRY_DB binding is not configured');
    return;
  }
  try { await sendDailyDigest(env, now); }
  catch (error) {
    // The digest is best effort. Its own errors carry only an HTTP status; anything else is logged by type so a URL never reaches logs.
    const detail = error instanceof DigestError ? error.message : error?.name ?? 'Error';
    console.error('Telemetry Discord digest failed', detail);
  }
}

async function purge(env, now) {
  if (!env.TELEMETRY_DB) {
    console.error('Telemetry dedupe purge failed: TELEMETRY_DB binding is not configured');
    return;
  }
  try { await purgeOldDedupe(env.TELEMETRY_DB, utcDay(now)); }
  catch (error) {
    console.error('Telemetry dedupe purge failed');
    throw new Error('Telemetry dedupe purge failed', { cause: error });
  }
}

export default {
  fetch: fetchTelemetry,
  async scheduled(controller, env) {
    const now = env.NOW?.() ?? controller?.scheduledTime ?? Date.now();
    const cron = controller?.cron;
    if (cron === DIGEST_CRON) return runDigest(env, now);
    // A missing cron is a direct or test invocation of the original purge job.
    if (cron === PURGE_CRON || cron === undefined) return purge(env, now);
    console.error('Telemetry scheduled run skipped: unknown cron', cron);
  },
};
