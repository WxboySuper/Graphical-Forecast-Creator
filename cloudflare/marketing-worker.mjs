import { proxyMarketingApi } from './marketing-worker-api.mjs';
import { downloadPlatform, downloadRedirect } from './marketing-worker-downloads.mjs';
import { isApiPath, isDownloadsAlias, isLegacyPath } from './marketing-worker-paths.mjs';
import { parseAppOrigin } from './marketing-worker-origin.mjs';
import { marketingRedirect, secureMarketingResponse } from './marketing-worker-response.mjs';
import { serviceUnavailable } from './site-worker-response.mjs';
import { isHostname } from './site-worker-hosts.mjs';
import { edgeCachedHealth, headResponse, healthGetRequest, healthJson, inspectAppAssets } from './health-checks.mjs';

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
  return marketingRedirect(target.href);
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
  const isWww = hostMatches(url, env.WWW_HOST);
  return redirect(url, isWww ? env.CANONICAL_HOST : url.hostname);
};

/** /downloads is an alias for the download page. It goes straight to the canonical host in one hop. */
const downloadsAliasRedirect = (url, env) => (isDownloadsAlias(url.pathname) ? redirect(new URL(`/download/${url.search}`, url).href, env.CANONICAL_HOST) : null);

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
    const healthPath = url.pathname.replace(/\/+$/, '') || '/';
    // Health runs before environment validation so a missing binding reports the structured contract.
    // The response returns directly so the HTML cache policy can never overwrite its lifetime.
    if (healthPath === '/health') {
      if (!['GET', 'HEAD'].includes(request.method)) {
        return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' } });
      }
      const canonicalRequest = healthGetRequest(request, healthPath);
      const response = await edgeCachedHealth(canonicalRequest, async () => {
        const failing = await inspectAppAssets(canonicalRequest, env, { requireRoot: false });
        return healthJson(failing.length === 0, failing);
      }, 'marketing-assets');
      return headResponse(response, request.method);
    }
    const configuration = validateEnvironment(env);
    if (configuration instanceof Response) return configuration;
    const appRedirect = legacyRedirect(url, env, configuration.appOrigin);
    const siteRedirect = appRedirect ?? downloadsAliasRedirect(url, env) ?? canonicalRedirect(url, env);
    if (siteRedirect) return siteRedirect;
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
