import { redirectAlias } from './site-worker-hosts.mjs';
import { proxySiteApi } from './site-worker-api.mjs';
import { edgeCachedHealth, headResponse, healthGetRequest, healthJson, inspectAppAssets } from './health-checks.mjs';
import { serveGuardedAsset } from './asset-guard.mjs';

const API_PREFIX = '/api';
// Keep production origin health probes bounded.
const PRODUCTION_API_TIMEOUT_MS = 5000;

/** Matches the API mount itself and all paths beneath it. */
const isApiPath = (pathname) => pathname === API_PREFIX || pathname.startsWith(`${API_PREFIX}/`);

/**
 * Checks the production app shell and every referenced first-party bundle.
 *
 * @param {Request} request The incoming health request.
 * @param {object} env The Worker environment holding the assets binding.
 * @returns {Promise<Response>} 200 from the shared health contract, or a named 503.
 */
const appAssetsHealth = (request, env) => edgeCachedHealth(request, async () => {
  const failing = await inspectAppAssets(request, env);
  return healthJson(failing.length === 0, failing);
}, 'app-assets');

/**
 * Checks the production API through the existing origin proxy.
 *
 * @param {Request} request The incoming health request.
 * @param {URL} requestUrl The parsed health request URL.
 * @param {object} env The Worker environment holding the API origin configuration.
 * @returns {Promise<Response>} 200 when the origin answers `{ ok: true }`, otherwise a named 503.
 */
const productionApiHealth = (request, requestUrl, env) => edgeCachedHealth(request, async () => {
  try {
    // Probe with a synthetic credential-free request and no query string, matching the stripped cache key.
    const probeUrl = new URL(requestUrl);
    probeUrl.search = '';
    probeUrl.hash = '';
    const probeRequest = new Request(probeUrl.toString(), { method: 'GET', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(PRODUCTION_API_TIMEOUT_MS) });
    const response = await proxySiteApi(probeRequest, probeUrl, env);
    if (!response.ok) return healthJson(false, ['production.api']);
    const payload = await response.json().catch(() => null);
    return payload?.ok === true ? healthJson(true) : healthJson(false, ['production.api.response']);
  } catch {
    return healthJson(false, ['production.api']);
  }
}, 'production-api');

/**
 * Returns a deep health response for the two site Worker checks, or null for regular requests.
 *
 * These two paths intentionally take precedence over any origin endpoints at the same paths.
 * They are the documented public probe endpoints, and the origin `/api/health` exists only
 * behind the production API probe. Other methods on these paths return 405 instead of
 * proxying to the origin.
 */
const routeHealthCheck = async (request, requestUrl, env) => {
  const pathname = requestUrl.pathname.replace(/\/+$/, '') || '/';
  const isHealthPath = pathname === '/api/app-health' || pathname === '/api/health';
  if (!isHealthPath) return null;
  if (!['GET', 'HEAD'].includes(request.method)) {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' } });
  }
  const canonicalRequest = healthGetRequest(request, pathname);
  const canonicalUrl = new URL(canonicalRequest.url);
  const response = pathname === '/api/app-health'
    ? await appAssetsHealth(canonicalRequest, env)
    : await productionApiHealth(canonicalRequest, canonicalUrl, env);
  return headResponse(response, request.method);
};

/** Serves static assets and proxies API paths to the configured VPS origin. */
export default {
  async fetch(request, env) {
    const requestUrl = new URL(request.url);
    const aliasResponse = redirectAlias(requestUrl, env);
    if (aliasResponse) return aliasResponse;
    const healthResponse = await routeHealthCheck(request, requestUrl, env);
    if (healthResponse) return healthResponse;
    if (isApiPath(requestUrl.pathname)) return proxySiteApi(request, requestUrl, env);
    return serveGuardedAsset(request, env, requestUrl.pathname);
  },
};
