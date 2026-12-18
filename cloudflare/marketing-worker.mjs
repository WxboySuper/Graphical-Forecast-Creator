import { proxyMarketingApi } from './marketing-worker-api.mjs';
import { isApiPath, isLegacyPath } from './marketing-worker-paths.mjs';
import { parseAppOrigin } from './marketing-worker-origin.mjs';
import { secureMarketingResponse } from './marketing-worker-response.mjs';
import { serviceUnavailable } from './site-worker-response.mjs';
import { isHostname } from './site-worker-hosts.mjs';
import { edgeCachedHealth, healthJson, inspectAppAssets } from './health-checks.mjs';

const hasMarketingAssets = (env) => typeof env?.ASSETS?.fetch === 'function';
const isMarketingHost = (value) => isHostname(value ?? '');
const hasMarketingHosts = (env) => isMarketingHost(env?.CANONICAL_HOST) && isMarketingHost(env?.WWW_HOST);
const isConfiguredAppOrigin = (origin) => Boolean(origin);

const bodylessHealthResponse = (response) => {
  void response.body?.cancel().catch(() => {});
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.delete('content-encoding');
  return new Response(null, { status: response.status, headers });
};

const redirect = (url, hostname) => {
  const target = new URL(url);
  target.protocol = 'https:';
  target.hostname = hostname;
  target.port = '';
  target.username = '';
  target.password = '';
  target.hash = '';
  return Response.redirect(target, 308);
};

const isAllowedMarketingHost = (url, env) => [env.CANONICAL_HOST, env.WWW_HOST].some((host) => url.hostname.toLowerCase() === host.toLowerCase());

const legacyRedirect = (url, env, appOrigin) => {
  if (!isLegacyPath(url.pathname)) return null;
  if (!isAllowedMarketingHost(url, env)) return null;
  return redirect(url, appOrigin.hostname);
};

const canonicalRedirect = (url, env) => {
  if (url.hostname.toLowerCase() !== env.WWW_HOST.toLowerCase()) return null;
  return redirect(url, env.CANONICAL_HOST);
};

const validateEnvironment = (env) => {
  if (!hasMarketingAssets(env)) return serviceUnavailable('The marketing assets binding is missing.');
  const appOrigin = parseAppOrigin(env?.APP_ORIGIN);
  if (!isConfiguredAppOrigin(appOrigin)) return serviceUnavailable('The marketing Worker host configuration is missing.');
  if (!hasMarketingHosts(env)) return serviceUnavailable('The marketing Worker host configuration is missing.');
  return { appOrigin };
};

/**
 * Routes marketing health aliases through the GET cache entry; HEAD cancels only its response copy.
 *
 * @param {Request} request The incoming health request.
 * @param {URL} url The parsed request URL.
 * @param {object} env The Worker environment holding the assets binding.
 * @returns {Promise<Response|null>} The health response, or null when this is not a health path.
 */
const healthResponse = async (request, url, env) => {
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  if (pathname !== '/health') return null;
  const isHead = request.method === 'HEAD';
  if (request.method !== 'GET' && !isHead) {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' } });
  }
  const normalizedUrl = new URL(url);
  normalizedUrl.pathname = pathname;
  normalizedUrl.search = '';
  normalizedUrl.hash = '';
  const normalizedRequest = new Request(normalizedUrl, { method: 'GET' });
  const response = await edgeCachedHealth(normalizedRequest, async () => {
    const failing = await inspectAppAssets(normalizedRequest, env, { requireRoot: false, marker: 'graphical forecast creator' });
    return healthJson(failing.length === 0, failing);
  }, 'marketing-assets');
  if (!isHead) return response;
  return bodylessHealthResponse(response);
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // Health runs before environment validation so a missing binding reports the structured contract.
    // The response returns directly so the HTML cache policy can never overwrite its lifetime.
    const health = await healthResponse(request, url, env);
    if (health) return health;
    const configuration = validateEnvironment(env);
    if (configuration instanceof Response) return configuration;
    const appRedirect = legacyRedirect(url, env, configuration.appOrigin);
    if (appRedirect) return appRedirect;
    const hostRedirect = canonicalRedirect(url, env);
    if (hostRedirect) return hostRedirect;
    if (isApiPath(url.pathname)) return proxyMarketingApi(request, env, configuration.appOrigin);
    try {
      return secureMarketingResponse(await env.ASSETS.fetch(request), url);
    } catch {
      return serviceUnavailable('The marketing assets are unavailable.');
    }
  },
};
