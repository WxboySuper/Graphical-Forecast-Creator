import { serviceUnavailable } from './site-worker-response.mjs';

const ASSET_MOUNT = '/assets';

/** Matches the asset mount itself and all paths beneath it. */
export const isAssetPath = (pathname) => pathname === ASSET_MOUNT || pathname.startsWith(`${ASSET_MOUNT}/`);

// `_headers` security headers are applied by the assets binding; synthesized responses must carry them forward.
const SECURITY_HEADERS = [
  'strict-transport-security',
  'x-content-type-options',
  'referrer-policy',
  'permissions-policy',
  'content-security-policy',
];

/**
 * Returns the same status, headers and body with `Cache-Control: no-store`, so an error never inherits the
 * immutable `_headers` cache policy for `/assets/*`.
 *
 * @param {Response} response The failed response from the assets binding.
 * @returns {Response} A copy of the response that must not be cached.
 */
const withNoStore = (response) => {
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'no-store');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
};

/**
 * Hides SPA HTML fallbacks under the assets mount behind an uncached 404.
 *
 * Successful HTML becomes that 404. Failed responses keep their status and body but are marked no-store.
 * Other responses pass through unchanged.
 *
 * @param {Response} assetResponse The response returned by the assets binding.
 * @param {string} pathname The request pathname.
 * @returns {Promise<Response>} The asset response, or a no-store 404 with the asset security headers.
 */
// Known limit, tracked in #2181 (beta binding failures).
export const guardAssetResponse = async (assetResponse, pathname) => {
  // A 304 is a revalidation, not a failure.
  if (!isAssetPath(pathname) || assetResponse.status === 304) return assetResponse;
  // Every failed response, whatever its type: `_headers` marks /assets/* immutable by path.
  if (!assetResponse.ok) return withNoStore(assetResponse);
  const contentType = assetResponse.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'text/html') return assetResponse;
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  for (const name of SECURITY_HEADERS) {
    const value = assetResponse.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  await assetResponse.body?.cancel().catch(() => {});
  return new Response(null, { status: 404, headers });
};

/**
 * Reads a static asset and guards it, answering a missing or failing assets binding with a no-store 503.
 *
 * @param {Request} request The incoming request.
 * @param {object} env The Worker environment holding the assets binding.
 * @param {string} pathname The request pathname.
 * @returns {Promise<Response>} The guarded asset response or a no-store 503.
 */
export const serveGuardedAsset = async (request, env, pathname) => {
  if (typeof env?.ASSETS?.fetch !== 'function') return serviceUnavailable('The static assets binding is missing.');
  let assetResponse;
  try { assetResponse = await env.ASSETS.fetch(request); }
  catch (error) {
    console.error('[assets] the static assets binding failed', error);
    return serviceUnavailable('The static assets are unavailable.');
  }
  return guardAssetResponse(assetResponse, pathname);
};
