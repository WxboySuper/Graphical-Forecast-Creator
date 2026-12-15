import { KeysUnavailableError, verifyToken } from './auth.mjs';
import { handleAdmin } from './admin.mjs';
import { notifyDiscord } from './discord.mjs';
import { applyUserRateLimit, createRecord, readLimitedBody } from './store.mjs';
import { json } from './response.mjs';
import { d1ProbeHealth } from '../health-checks.mjs';
import { validate } from './validate.mjs';
import { handleViewer } from './viewer.mjs';


function corsHeaders(request, env) {
  const origin = request.headers.get('origin');
  const allowed = (env.FEEDBACK_ALLOWED_ORIGINS ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'Authorization, Content-Type',
    'access-control-max-age': '86400',
    vary: 'Origin',
  };
}

function requestError(request, headers) {
  if (request.headers.has('origin') && !headers['access-control-allow-origin']) return json({ error: 'Origin not allowed' }, 403);
  if (!/^application\/json\s*(?:;|$)/i.test((request.headers.get('content-type') ?? '').trim())) return json({ error: 'Content-Type must be application/json' }, 400, headers);
  return null;
}

async function authenticateSubmission(request, env, headers) {
  const authorization = request.headers.get('authorization') ?? '';
  if (!authorization.startsWith('Bearer ')) return { response: json({ error: 'Authentication required' }, 401, headers) };
  let claims;
  try { claims = await verifyToken(authorization.slice(7), env); } catch (error) {
    if (!(error instanceof KeysUnavailableError)) throw error;
    return { response: json({ error: 'Authentication is temporarily unavailable' }, 503, { ...headers, 'retry-after': '30' }) };
  }
  return claims ? { claims } : { response: json({ error: 'Invalid authentication token' }, 401, headers) };
}

async function parsePayload(request, headers) {
  let raw;
  try { raw = await readLimitedBody(request); } catch { return { response: json({ error: 'Invalid feedback payload' }, 400, headers) }; }
  if (raw.tooLarge) return { response: json({ error: 'Request body too large' }, 413, headers) };
  if (raw.invalid) return { response: json({ error: 'Invalid feedback payload' }, 400, headers) };
  try {
    const body = validate(JSON.parse(raw.text));
    return body ? { body } : { response: json({ error: 'Invalid feedback payload' }, 400, headers) };
  } catch {
    return { response: json({ error: 'Invalid feedback payload' }, 400, headers) };
  }
}

/** Explains an atomic-insert rejection as a duplicate or rate-limit 429. */
async function rejection({ env, uidHash, message, now, headers }) {
  const result = await applyUserRateLimit(env.FEEDBACK_DB, uidHash, message, now);
  // No per-user limit applies, so the service-wide flood cap rejected the insert.
  if (!result) return json({ error: 'Feedback service is busy' }, 429, { ...headers, 'retry-after': '60' });
  return json({ error: result.duplicate ? 'Duplicate feedback' : 'Rate limit exceeded' }, 429, { ...headers, 'retry-after': String(result.retry) });
}

/** True when every binding and variable the submit path needs is present. */
const isConfigured = (env) => Boolean(env.FEEDBACK_HASH_SALT && env.FEEDBACK_DB && env.FIREBASE_PROJECT_ID);

async function submit(request, env, ctx, headers) {
  const error = requestError(request, headers);
  if (error) return error;
  if (!isConfigured(env)) return json({ error: 'Feedback service is not configured' }, 503, headers);
  const auth = await authenticateSubmission(request, env, headers);
  if (auth.response) return auth.response;
  const parsed = await parsePayload(request, headers);
  if (parsed.response) return parsed.response;
  const now = env.NOW?.() ?? Date.now();
  const { record, inserted, uidHash } = await createRecord(env.FEEDBACK_DB, { env, request, claims: auth.claims, body: parsed.body, now });
  if (!inserted) return rejection({ env, uidHash, message: parsed.body.message, now, headers });
  await notifyDiscord(env, ctx, record);
  return json({ id: record.id }, 201, headers);
}

/** True for the viewer page and everything beneath it; never for look-alikes such as /administrator. */
const isAdminPath = (url) => url.pathname === '/admin' || url.pathname.startsWith('/admin/');

/**
 * Checks the feedback D1 binding with a read and a zero-row delete probe.
 *
 * @param {Request} request The incoming health request.
 * @param {object} env The Worker environment holding the feedback D1 binding.
 * @returns {Promise<Response>} 200 when D1 answers, otherwise a named 503.
 */
const handleHealth = (request, env) => d1ProbeHealth(request, env.FEEDBACK_DB, 'feedback', 'DELETE FROM feedback WHERE 0');

const routeTable = [
  { match: (url) => isAdminPath(url), run: (request, env, url, ctx) => handleViewer(request, env, url, ctx) },
  { match: (url, method) => url.pathname === '/health' && method === 'GET', run: handleHealth },
  { match: (url, method) => url.pathname === '/v1/feedback' && method === 'OPTIONS', run: (request, env) => {
    const headers = corsHeaders(request, env);
    return new Response(null, { status: headers['access-control-allow-origin'] ? 204 : 403, headers });
  } },
  { match: (url, method) => url.pathname === '/v1/feedback' && method === 'POST', run: (request, env, url, ctx) => submit(request, env, ctx, corsHeaders(request, env)) },
  { match: (url, method) => url.pathname === '/v1/feedback' && method === 'GET', run: (request, env, url) => handleAdmin(request, env, url) },
  { match: (url, method) => /^\/v1\/feedback\/[^/]+$/.test(url.pathname) && ['GET', 'PATCH'].includes(method), run: (request, env, url, ctx) => {
    try { return handleAdmin(request, env, url, { id: decodeURIComponent(url.pathname.split('/').at(-1)), ctx }); }
    catch { return json({ error: 'Invalid feedback id' }, 400); }
  } },
];

export async function fetchFeedback(request, env, ctx) {
  const url = new URL(request.url);
  const route = routeTable.find((item) => item.match(url, request.method));
  if (!route) return json({ error: 'Not found' }, 404);
  try {
    return await route.run(request, env, url, ctx);
  } catch {
    // Never log request content; surface a stable error instead of an opaque Worker 500.
    // Only the public submit route is browser-facing; every other route must never get CORS headers.
    const publicSubmit = url.pathname === '/v1/feedback' && request.method === 'POST';
    const headers = publicSubmit ? corsHeaders(request, env) : { 'cache-control': 'no-store' };
    return json({ error: 'Feedback service error' }, 500, headers);
  }
}
