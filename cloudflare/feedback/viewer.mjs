import { deleteFeedback, getFeedback, listFeedback, patchFeedbackAndNotify } from './admin.mjs';
import { authorizeViewer } from './access.mjs';
import { json } from './response.mjs';
import { renderViewerPage } from './viewer-page.mjs';
import { FEEDBACK_CATEGORY_ORDER } from './categories.mjs';

const statuses = ['new', 'read', 'handled'];
const targets = ['beta', 'production'];
const categories = FEEDBACK_CATEGORY_ORDER;
const corsFreeHeaders = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };

/** True when the request Origin is the configured dashboard origin (ignores case and a trailing slash in the setting). */
function isAdminOrigin(origin, env) {
  // skipcq: JS-D1001
  const normalize = (value) => (value ?? '').trim().replace(/\/+$/, '').toLowerCase();
  return Boolean(origin) && normalize(origin) === normalize(env.FEEDBACK_ADMIN_ORIGIN) && normalize(env.FEEDBACK_ADMIN_ORIGIN) !== '';
}

// skipcq: JS-D1001
function adminCorsHeaders(request, env) {
  const origin = request.headers.get('origin');
  if (!isAdminOrigin(origin, env)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'GET, PATCH, DELETE, OPTIONS',
    'access-control-allow-headers': 'Content-Type, CF-Access-JWT-Assertion, X-GFC-Viewer',
    'access-control-max-age': '600',
    vary: 'Origin',
  };
}

// skipcq: JS-D1001
function nonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  // skipcq: JS-0055 -- base64url padding strip; not a division operator.
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

// skipcq: JS-D1001
function pageResponse() {
  const value = nonce();
  const csp = `default-src 'none'; script-src 'nonce-${value}'; style-src 'nonce-${value}'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
  return new Response(renderViewerPage(value), { headers: {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'content-security-policy': csp,
  } });
}

const GROUP_COLUMNS = ['status', 'build_target', 'category'];

// skipcq: JS-D1001
async function groupedCounts(db, column) {
  if (!GROUP_COLUMNS.includes(column)) throw new Error('Unsupported summary column');
  const result = await db.prepare(`SELECT ${column} AS value, COUNT(*) AS count FROM feedback GROUP BY ${column}`).all();
  return result.results ?? [];
}

// skipcq: JS-D1001
function fillCounts(rows, keys) {
  const counts = Object.fromEntries(keys.map((key) => [key, 0]));
  for (const row of rows) if (Object.hasOwn(counts, row.value)) counts[row.value] = row.count;
  return counts;
}

/** Aggregates inbox counts for the admin dashboard API. */
async function summary(db) {
  const totalRow = await db.prepare('SELECT COUNT(*) AS total FROM feedback').first();
  const [statusRows, targetRows, categoryRows] = await Promise.all([
    groupedCounts(db, 'status'), groupedCounts(db, 'build_target'), groupedCounts(db, 'category'),
  ]);
  return json({
    total: totalRow?.total ?? 0,
    byStatus: fillCounts(statusRows, statuses),
    byTarget: fillCounts(targetRows, targets),
    byCategory: fillCounts(categoryRows, categories),
  }, 200, corsFreeHeaders);
}

/** Restricts PATCH/DELETE to trusted viewer origins with the dashboard header. */
function isMutationAllowed(request, url, env) {
  const origin = request.headers.get('origin');
  if (origin !== url.origin && !isAdminOrigin(origin, env)) return false;
  return request.headers.get('x-gfc-viewer') === '1';
}

/** Parses a feedback row id from an admin API path segment. */
function feedbackId(pathname) {
  const match = pathname.match(/^\/admin\/api\/feedback\/([^/]+)$/);
  if (!match) return null;
  try { return decodeURIComponent(match[1]); } catch { return null; }
}

const feedbackRoutes = [
  { method: 'GET', withId: false, mutating: false, run: ({ url, env }) => listFeedback(url, env.FEEDBACK_DB) },
  { method: 'GET', withId: true, mutating: false, run: ({ id, env }) => getFeedback(id, env.FEEDBACK_DB) },
  { method: 'PATCH', withId: true, mutating: true, run: ({ request, id, env, ctx }) => patchFeedbackAndNotify(request, id, env, ctx) },
  { method: 'DELETE', withId: true, mutating: true, run: ({ id, env }) => deleteFeedback(id, env.FEEDBACK_DB) },
];

/** `call` carries the request, url, env and execution context; `id` is the feedback item, or null for the list. */
// skipcq: JS-0116 -- delegates to async route handlers that return promises.
async function runFeedbackRoute(call, id) {
  const { request, url, env, ctx } = call;
  const route = feedbackRoutes.find((item) => item.method === request.method && item.withId === (id !== null));
  if (!route) return json({ error: 'Not found' }, 404);
  if (route.mutating && !isMutationAllowed(request, url, env)) return json({ error: 'Allowed dashboard origin required' }, 403);
  return route.run({ request, url, env, id, ctx });
}

/** Routes admin HTML and JSON feedback APIs. */
// skipcq: JS-0116 -- awaits route handlers indirectly via returned promises.
async function dispatch(request, url, env, ctx) {
  if (['/admin', '/admin/'].includes(url.pathname) && request.method === 'GET') return pageResponse();
  if (url.pathname === '/admin/api/summary' && request.method === 'GET') return summary(env.FEEDBACK_DB);
  if (url.pathname === '/admin/api/feedback') return runFeedbackRoute({ request, url, env, ctx }, null);
  if (url.pathname.startsWith('/admin/api/feedback/')) {
    const id = feedbackId(url.pathname);
    if (id === null) return json({ error: 'Not found' }, 404, corsFreeHeaders);
    return runFeedbackRoute({ request, url, env, ctx }, id);
  }
  return json({ error: 'Not found' }, 404, corsFreeHeaders);
}

/** Applies no-store headers shared by admin viewer responses. */
function withViewerHeaders(response) {
  for (const [name, value] of Object.entries(corsFreeHeaders)) response.headers.set(name, value);
  return response;
}

/** Entry point for the password-protected feedback admin viewer worker routes. */
export async function handleViewer(request, env, url, ctx) {
  if (url.pathname.startsWith('/admin/api/') && request.method === 'OPTIONS') {
    const headers = adminCorsHeaders(request, env);
    return new Response(null, { status: headers['access-control-allow-origin'] ? 204 : 403, headers: { ...corsFreeHeaders, ...headers } });
  }
  const auth = await authorizeViewer(request, env);
  const response = withViewerHeaders(auth.response ?? await dispatch(request, url, env, ctx));
  // Denied responses carry the dashboard CORS headers too, so the page can read the 401/403 instead of an opaque block.
  for (const [name, value] of Object.entries(adminCorsHeaders(request, env))) response.headers.set(name, value);
  return response;
}
