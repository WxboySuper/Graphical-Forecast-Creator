/**
 * Maps a beta Worker API request to low-cardinality Sentry tags.
 *
 * The route tag is the matched route pattern, never the raw path, so IDs and query strings cannot reach Sentry.
 * Paths that match no pattern share one fixed value, and methods outside the reported set collapse to OTHER.
 * Add a pattern here when the Worker gains a route; the drift test in beta-worker-route-tags.test.mjs fails otherwise.
 */

const REPORTED_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

const LITERAL_ROUTES = new Set([
  '/api/health', '/api/app-health', '/api/tstm/latest', '/api/tstm/status', '/api/tstm/health',
  '/api/billing/config', '/api/billing/checkout', '/api/billing/portal', '/api/billing/webhook',
  '/api/capabilities/status', '/api/sentry-tunnel', '/api/internal/tstm-status-sync', '/api/webhooks/clerk',
  '/api/me/bootstrap', '/api/beta/claim', '/api/desktop/sign-in-ticket',
  '/api/cloud-cycles', '/api/workflow-awareness', '/api/custom-products',
  '/api/forecasts', '/api/discussions', '/api/verifications',
  '/api/user/settings', '/api/user/entitlement', '/api/user/metrics', '/api/admin/metrics', '/api/metrics/event',
  '/api/share-links', '/api/admin/share-links/disable',
]);

const RECORD_ID_PATH = /^\/api\/(forecasts|discussions|verifications)\/[^/]+$/;

const ID_ROUTE_PATTERNS = [
  [/^\/api\/cloud-cycles\/[^/]+$/, '/api/cloud-cycles/:id'],
  [/^\/api\/workflow-awareness\/[^/]+$/, '/api/workflow-awareness/:id'],
  [/^\/api\/custom-products\/[^/]+$/, '/api/custom-products/:id'],
  [/^\/api\/share-links\/[^/]+$/, '/api/share-links/:id'],
  [/^\/api\/shares\/[^/]+$/, '/api/shares/:id'],
  [/^\/api\/shares\/[^/]+\/report$/, '/api/shares/:id/report'],
];

// The three uptime monitors on the beta Worker (docs/agents/release-ops.md slots 4, 5 and 7).
const HEALTH_PATTERNS = new Set(['/api/health', '/api/app-health', '/api/tstm/health']);

/** Returns the route pattern a pathname matches, or null when the Worker has no route for it. */
function matchedRoutePattern(pathname) {
  if (LITERAL_ROUTES.has(pathname)) return pathname;
  const record = pathname.match(RECORD_ID_PATH);
  if (record) return `/api/${record[1]}/:id`;
  return ID_ROUTE_PATTERNS.find(([pattern]) => pattern.test(pathname))?.[1] ?? null;
}

/**
 * Returns the Sentry tags for one beta Worker API request.
 *
 * @param {string} method The request method.
 * @param {string} pathname The request URL pathname, without the query string.
 * @returns {{ route: string, health_check: 'yes' | 'no' }} `route` is "METHOD /pattern" or "unknown"; health_check is "yes" for GET uptime routes.
 */
export function betaApiRouteTags(method, pathname) {
  const pattern = matchedRoutePattern(pathname);
  if (!pattern) return { route: 'unknown', health_check: 'no' };
  const upper = String(method || '').toUpperCase();
  const reportedMethod = REPORTED_METHODS.has(upper) ? upper : 'OTHER';
  const healthCheck = upper === 'GET' && HEALTH_PATTERNS.has(pattern);
  return { route: `${reportedMethod} ${pattern}`, health_check: healthCheck ? 'yes' : 'no' };
}
