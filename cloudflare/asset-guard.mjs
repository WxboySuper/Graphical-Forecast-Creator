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
 * Hides SPA HTML fallbacks under the assets mount behind an uncached 404.
 *
 * Only successful HTML responses are rewritten, so real asset errors pass through.
 *
 * @param {Response} assetResponse The response returned by the assets binding.
 * @param {string} pathname The request pathname.
 * @returns {Promise<Response>} The asset response, or a no-store 404 with the asset security headers.
 */
// Known limits, tracked in #2182 (error responses and the immutable cache header) and #2181 (beta binding failures).
export const guardAssetResponse = async (assetResponse, pathname) => {
  if (!assetResponse.ok || !isAssetPath(pathname)) return assetResponse;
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
