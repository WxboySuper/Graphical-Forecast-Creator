import { applyTrustedClientIp, getTrustedClientIp, WORKER_CLIENT_IP_HEADER, WORKER_SECRET_HEADER } from './site-worker-client-ip.mjs';
import { isHostname } from './site-worker-hosts.mjs';

// Replaces the VPS nginx legacy redirect for the old weatherboysuper.com
// hostnames. Page requests get a 308 to the matching gfcweather.com host.
// API requests are never redirected. They are forwarded untouched to a
// configured API origin, or answered with 410 when the host retires its API.
// See docs/operations/legacy-redirect-worker.md for cutover order. The
// forwarding origin must never be a legacy hostname, or requests loop.

const HSTS_HEADER = 'max-age=31536000';
const MAX_FORWARD_HOPS = 3;
const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1']);
const HOP_HEADER = 'x-gfc-legacy-hop';

const HOST_SPECS = [
  {
    hostVar: 'LEGACY_PRODUCTION_HOST',
    targetVar: 'LEGACY_PRODUCTION_TARGET_HOST',
    modeVar: 'LEGACY_PRODUCTION_API_MODE',
    originVar: 'LEGACY_PRODUCTION_API_ORIGIN',
    secretVars: ['LEGACY_PRODUCTION_WORKER_SHARED_SECRET', 'PRODUCTION_WORKER_SHARED_SECRET'],
  },
  {
    hostVar: 'LEGACY_BETA_HOST',
    targetVar: 'LEGACY_BETA_TARGET_HOST',
    modeVar: 'LEGACY_BETA_API_MODE',
    originVar: 'LEGACY_BETA_API_ORIGIN',
    secretVars: ['LEGACY_BETA_WORKER_SHARED_SECRET', 'BETA_WORKER_SHARED_SECRET'],
  },
];

/** Matches the API mount itself and all paths beneath it, including the Sentry tunnel. */
const isApiPath = (pathname) => pathname === '/api' || pathname.startsWith('/api/');

/** Reads a trimmed string config value, treating anything non-string as unset. */
const configValue = (env, name) => (typeof env?.[name] === 'string' ? env[name].trim() : '');

/** Builds the JSON error shape the other site workers use, with no-store caching. */
const jsonError = (status, error) =>
  Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store', 'Strict-Transport-Security': HSTS_HEADER } });

/** Extracts a valid hostname from the Host header, without its port. */
const hostnameFromHostHeader = (headers) => {
  const hostname = (headers.get('host') || '').trim().toLowerCase().split(':')[0];
  return isHostname(hostname) ? hostname : null;
};

/**
 * Resolves the hostname this request belongs to. Local wrangler dev requests
 * arrive on a loopback URL hostname, so the Host header names the legacy host.
 */
const effectiveHostname = (request, requestUrl) => {
  const hostname = requestUrl.hostname.toLowerCase();
  if (!LOOPBACK_HOSTNAMES.has(hostname)) return hostname;
  return hostnameFromHostHeader(request.headers) || hostname;
};

/** Lists every valid configured legacy hostname, for the anti-loop guard. */
const configuredLegacyHosts = (env) =>
  HOST_SPECS.map((spec) => configValue(env, spec.hostVar).toLowerCase()).filter((host) => isHostname(host));

/** Picks the shared secret paired with a host config, failing to no secret when unset. */
const workerSecretFor = (env, spec) => spec.secretVars.map((name) => configValue(env, name)).find(Boolean) || '';

/** Finds the host config for a hostname and validates its page target host. */
const resolveHostConfig = (env, hostname) => {
  const spec = HOST_SPECS.find((candidate) => configValue(env, candidate.hostVar).toLowerCase() === hostname);
  if (!spec) return null;
  const targetHost = configValue(env, spec.targetVar).toLowerCase();
  if (!isHostname(targetHost) || targetHost === hostname) {
    return { error: jsonError(503, 'The legacy redirect target host is missing or invalid.') };
  }
  return { spec, targetHost, workerSecret: workerSecretFor(env, spec) };
};

/** Builds the permanent page redirect, keeping path and query and dropping credentials and fragment. */
const pageRedirect = (requestUrl, targetHost) => {
  const targetUrl = new URL(requestUrl);
  targetUrl.protocol = 'https:';
  targetUrl.hostname = targetHost;
  targetUrl.port = '';
  targetUrl.username = '';
  targetUrl.password = '';
  targetUrl.hash = '';
  return new Response(null, {
    status: 308,
    headers: { Location: targetUrl.toString(), 'Strict-Transport-Security': HSTS_HEADER },
  });
};

/** Parses a forwarding origin. Plain HTTP is allowed only for a loopback origin, for local stubs. */
const parseApiOrigin = (configured) => {
  let originUrl;
  try {
    originUrl = new URL(configured);
  } catch {
    return { error: jsonError(503, 'The API origin is invalid.') };
  }
  if (!originUrl.hostname) return { error: jsonError(503, 'The API origin must include a host.') };
  if (originUrl.username || originUrl.password) return { error: jsonError(503, 'The API origin must not include credentials.') };
  if (originUrl.search || originUrl.hash) return { error: jsonError(503, 'The API origin must not include a query or fragment.') };
  const loopbackHttp = originUrl.protocol === 'http:' && LOOPBACK_HOSTNAMES.has(originUrl.hostname.toLowerCase());
  if (originUrl.protocol !== 'https:' && !loopbackHttp) return { error: jsonError(503, 'The API origin must be an HTTPS URL.') };
  return { originUrl };
};

/** Reads the incoming forward hop count, treating a missing or malformed value as zero. */
const incomingHops = (headers) => {
  const hops = Number.parseInt(headers.get(HOP_HEADER) || '', 10);
  return Number.isFinite(hops) && hops > 0 ? hops : 0;
};

/**
 * Copies request headers for forwarding. Spoofable client-IP and forwarding
 * headers are dropped, then rebuilt from the Cloudflare client IP, matching
 * what the nginx legacy redirect set from $remote_addr.
 */
const forwardingHeaders = (request, workerSecret, hops) => {
  const headers = new Headers(request.headers);
  headers.delete('host');
  headers.delete(WORKER_CLIENT_IP_HEADER);
  headers.delete(WORKER_SECRET_HEADER);
  headers.delete('x-forwarded-for');
  headers.delete('x-real-ip');
  headers.delete('x-forwarded-proto');
  const clientIp = getTrustedClientIp(request.headers, workerSecret) || request.headers.get('cf-connecting-ip');
  applyTrustedClientIp(headers, clientIp, workerSecret);
  const trustedIp = headers.get(WORKER_CLIENT_IP_HEADER);
  if (trustedIp) {
    headers.set('x-forwarded-for', trustedIp);
    headers.set('x-real-ip', trustedIp);
  }
  headers.set('x-forwarded-proto', 'https');
  headers.set(HOP_HEADER, String(hops + 1));
  return headers;
};

/** Forwards an API request byte for byte so signed webhook bodies still verify at the origin. */
const forwardApiRequest = async (request, requestUrl, env, config, hostname) => {
  const configuredOrigin = configValue(env, config.spec.originVar);
  if (!configuredOrigin) return jsonError(503, 'The API origin is not configured.');
  const parsed = parseApiOrigin(configuredOrigin);
  if (parsed.error) return parsed.error;
  const originHostname = parsed.originUrl.hostname.toLowerCase();
  if (originHostname === hostname || configuredLegacyHosts(env).includes(originHostname)) {
    return jsonError(503, 'The API origin must not point back to a legacy hostname.');
  }
  const hops = incomingHops(request.headers);
  if (hops >= MAX_FORWARD_HOPS) return jsonError(508, 'The API request looped through the legacy redirect too many times.');

  parsed.originUrl.pathname = `${parsed.originUrl.pathname.replace(/\/$/, '')}${requestUrl.pathname}`;
  parsed.originUrl.search = requestUrl.search;
  parsed.originUrl.hash = '';
  const headers = forwardingHeaders(request, config.workerSecret, hops);
  let apiResponse;
  try {
    apiResponse = await fetch(new Request(parsed.originUrl.toString(), new Request(request, { headers })), { cf: { cacheTtl: 0 } });
  } catch {
    return jsonError(502, 'The API is temporarily unavailable.');
  }
  const responseHeaders = new Headers(apiResponse.headers);
  responseHeaders.set('Cache-Control', 'no-store');
  responseHeaders.set('Strict-Transport-Security', HSTS_HEADER);
  return new Response(apiResponse.body, { status: apiResponse.status, statusText: apiResponse.statusText, headers: responseHeaders });
};

/** Handles /api paths per host. Forward is the default mode, gone answers 410 JSON. */
const handleApiPath = async (request, requestUrl, env, config, hostname) => {
  const mode = (configValue(env, config.spec.modeVar) || 'forward').toLowerCase();
  if (mode === 'gone') return jsonError(410, 'The API is no longer available on this hostname.');
  if (mode !== 'forward') return jsonError(503, 'The legacy redirect API mode is invalid.');
  return forwardApiRequest(request, requestUrl, env, config, hostname);
};

/** Redirects pages to the new host and handles API paths per host config. */
export default {
  async fetch(request, env) {
    const requestUrl = new URL(request.url);
    const hostname = effectiveHostname(request, requestUrl);
    const config = resolveHostConfig(env, hostname);
    if (!config) return jsonError(404, 'This hostname is not served by the legacy redirect.');
    if (config.error) return config.error;
    if (!isApiPath(requestUrl.pathname)) return pageRedirect(requestUrl, config.targetHost);
    return handleApiPath(request, requestUrl, env, config, hostname);
  },
};
