import { redirectAlias } from './site-worker-hosts.mjs';
import { serviceUnavailable } from './site-worker-response.mjs';
import { proxySiteApi } from './site-worker-api.mjs';
import { edgeCachedHealth, healthJson, inspectAppAssets } from './health-checks.mjs';

const API_PREFIX = '/api';
const ASSET_MOUNT = '/assets';
const APP_HEALTH_PATH = '/api/app-health';
const API_HEALTH_PATH = '/api/health';
const HEALTH_PROBE_TIMEOUT_MS = 5000;

const healthRequestMethod = (method) => {
  if (method === 'HEAD') return 'HEAD';
  if (method === 'GET') return 'GET';
  return null;
};

const bodylessHealthResponse = (response) => {
  // The cache stores its own clone; cancel this response branch to release the streaming body.
  void response.body?.cancel().catch(() => {});
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.delete('content-encoding');
  return new Response(null, { status: response.status, headers });
};

/** Matches the asset mount itself and all paths beneath it. */
const isAssetPath = (pathname) => pathname === ASSET_MOUNT || pathname.startsWith(`${ASSET_MOUNT}/`);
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
    const probeRequest = new Request(probeUrl.toString(), { method: 'GET', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(HEALTH_PROBE_TIMEOUT_MS) });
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
  const isHealthPath = pathname === APP_HEALTH_PATH || pathname === API_HEALTH_PATH;
  if (!isHealthPath) return null;
  const method = healthRequestMethod(request.method);
  if (!method) {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' } });
  }
  const isHead = method === 'HEAD';
  const normalizedUrl = new URL(requestUrl);
  normalizedUrl.pathname = pathname;
  const normalizedRequest = new Request(normalizedUrl, { method: 'GET' });
  const response = pathname === APP_HEALTH_PATH
    ? await appAssetsHealth(normalizedRequest, env)
    : await productionApiHealth(normalizedRequest, normalizedUrl, env);
  if (!isHead) return response;
  return bodylessHealthResponse(response);
};

/**
 * Fetches one static asset response, reporting a failed binding read as null.
 *
 * @param {Request} request The incoming request.
 * @param {object} env The Worker environment holding the assets binding.
 * @returns {Promise<Response|null>} The asset response, or null when the binding read fails.
 */
const fetchAssetResponse = async (request, env) => {
  try { return await env.ASSETS.fetch(request); } catch { return null; }
};

/**
 * Serves a static asset, hiding SPA HTML fallbacks under the assets mount behind a 404.
 *
 * @param {Request} request The incoming request.
 * @param {object} env The Worker environment holding the assets binding.
 * @param {URL} requestUrl The parsed request URL.
 * @returns {Promise<Response>} The asset response or a no-store 503/404.
 */
const serveStaticAsset = async (request, env, requestUrl) => {
  if (typeof env?.ASSETS?.fetch !== 'function') {
    return serviceUnavailable('The static assets binding is missing.');
  }
  const assetResponse = await fetchAssetResponse(request, env);
  if (!assetResponse) return serviceUnavailable('The static assets are unavailable.');
  const contentType = assetResponse.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  if (!isAssetPath(requestUrl.pathname)) return assetResponse;
  if (contentType !== 'text/html') return assetResponse;
  return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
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
    return serveStaticAsset(request, env, requestUrl);
  },
};
