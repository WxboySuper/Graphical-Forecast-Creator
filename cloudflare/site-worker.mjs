import { redirectAlias } from './site-worker-hosts.mjs';
import { serviceUnavailable } from './site-worker-response.mjs';
import { proxySiteApi } from './site-worker-api.mjs';
import { edgeCachedHealth, healthJson, inspectAppAssets } from './health-checks.mjs';

const API_PREFIX = '/api';
const ASSET_MOUNT = '/assets';

/** Matches the asset mount itself and all paths beneath it. */
const isAssetPath = (pathname) => pathname === ASSET_MOUNT || pathname.startsWith(`${ASSET_MOUNT}/`);
/** Matches the API mount itself and all paths beneath it. */
const isApiPath = (pathname) => pathname === API_PREFIX || pathname.startsWith(`${API_PREFIX}/`);

const appAssetsHealth = (request, env) => edgeCachedHealth(request, async () => {
  const failing = await inspectAppAssets(request, env);
  return healthJson(failing.length === 0, failing);
});

const productionApiHealth = (request, requestUrl, env) => edgeCachedHealth(request, async () => {
  const response = await proxySiteApi(request, requestUrl, env);
  if (!response.ok) return healthJson(false, ['production.api']);
  const payload = await response.json().catch(() => null);
  return payload?.ok === true ? healthJson(true) : healthJson(false, ['production.api.response']);
});

/** Returns a deep health response for the two site Worker checks, or null for regular requests. */
const routeHealthCheck = (request, requestUrl, env) => {
  if (request.method !== 'GET') return null;
  if (requestUrl.pathname === '/api/app-health') return appAssetsHealth(request, env);
  if (requestUrl.pathname === '/api/health') return productionApiHealth(request, requestUrl, env);
  return null;
};

/** Serves static assets and proxies API paths to the configured VPS origin. */
export default {
  async fetch(request, env) {
    const requestUrl = new URL(request.url);
    const aliasResponse = redirectAlias(requestUrl, env);
    if (aliasResponse) return aliasResponse;
    const healthResponse = routeHealthCheck(request, requestUrl, env);
    if (healthResponse) return healthResponse;
    if (isApiPath(requestUrl.pathname)) return proxySiteApi(request, requestUrl, env);
    if (typeof env?.ASSETS?.fetch !== 'function') {
      return serviceUnavailable('The static assets binding is missing.');
    }
    let assetResponse;
    try {
      assetResponse = await env.ASSETS.fetch(request);
    } catch {
      return serviceUnavailable('The static assets are unavailable.');
    }
    const contentType = assetResponse.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
    if (isAssetPath(requestUrl.pathname) && contentType === 'text/html') {
      return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
    return assetResponse;
  },
};
