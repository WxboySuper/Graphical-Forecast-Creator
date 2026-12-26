import { proxyMarketingApi } from './marketing-worker-api.mjs';
import { downloadPlatform, downloadRedirect } from './marketing-worker-downloads.mjs';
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

const hostMatches = (url, host) => url.hostname.toLowerCase() === host.toLowerCase();

const isAllowedMarketingHost = (url, env) => {
  if (!hasMarketingHosts(env)) return false;
  return [env.CANONICAL_HOST, env.WWW_HOST].some((host) => hostMatches(url, host));
};

const legacyRedirect = (url, env, appOrigin) => {
  if (!isLegacyPath(url.pathname)) return null;
  if (!isAllowedMarketingHost(url, env)) return null;
  return redirect(url, appOrigin.hostname);
};

const canonicalRedirect = (url, env) => {
  if (url.hostname.toLowerCase() !== env.WWW_HOST.toLowerCase()) return null;
  return redirect(url, env.CANONICAL_HOST);
};

const httpsRedirect = (url, env) => {
  if (url.protocol === 'https:') return null;
  if (!isAllowedMarketingHost(url, env)) return null;
  if (isLegacyPath(url.pathname)) return null;
  const isWww = hostMatches(url, env.WWW_HOST);
  return redirect(url, isWww ? env.CANONICAL_HOST : url.hostname);
};

const validateEnvironment = (env) => {
  if (!hasMarketingAssets(env)) return serviceUnavailable('The marketing assets binding is missing.');
  const appOrigin = parseAppOrigin(env?.APP_ORIGIN);
  if (!isConfiguredAppOrigin(appOrigin)) return serviceUnavailable('The marketing Worker host configuration is missing.');
  if (!hasMarketingHosts(env)) return serviceUnavailable('The marketing Worker host configuration is missing.');
  return { appOrigin };
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const secureRedirect = httpsRedirect(url, env);
    if (secureRedirect) return secureRedirect;
    // Health runs before environment validation so a missing binding reports the structured contract.
    // The response returns directly so the HTML cache policy can never overwrite its lifetime.
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    if (pathname === '/health') {
      if (request.method !== 'GET') {
        return new Response(null, { status: 405, headers: { Allow: 'GET', 'Cache-Control': 'no-store' } });
      }
      return edgeCachedHealth(request, async () => {
        const failing = await inspectAppAssets(request, env, { requireRoot: false });
        return healthJson(failing.length === 0, failing);
      }, 'marketing-assets');
    }
    const configuration = validateEnvironment(env);
    if (configuration instanceof Response) return configuration;
    const appRedirect = legacyRedirect(url, env, configuration.appOrigin);
    if (appRedirect) return appRedirect;
    const hostRedirect = canonicalRedirect(url, env);
    if (hostRedirect) return hostRedirect;
    const platform = downloadPlatform(url.pathname);
    if (platform) return downloadRedirect(request, platform);
    if (isApiPath(url.pathname)) return proxyMarketingApi(request, env, configuration.appOrigin);
    try {
      return secureMarketingResponse(await env.ASSETS.fetch(request), url);
    } catch {
      return serviceUnavailable('The marketing assets are unavailable.');
    }
  },
};
