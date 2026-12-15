export const healthJson = (ok, failing = [], ttl = 60) => Response.json(
  ok ? { ok: true } : { ok: false, failing },
  { status: ok ? 200 : 503, headers: { 'Cache-Control': `public, max-age=${ttl}` } },
);

export async function edgeCachedHealth(request, check) {
  const cache = globalThis.caches?.default;
  const key = new Request(new URL(request.url).toString(), { method: 'GET' });
  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit) return hit;
    } catch { /* A cache failure must not hide the live health check. */ }
  }

  let response;
  try { response = await check(); }
  catch { response = healthJson(false, ['health.check_failed']); }
  if (cache && [200, 503].includes(response.status)) {
    try { await cache.put(key, response.clone()); } catch { /* The next request can repeat the check. */ }
  }
  return response;
}

export async function inspectAppAssets(request, env, { requireRoot = true } = {}) {
  if (typeof env?.ASSETS?.fetch !== 'function') return ['app.assets_binding'];
  const rootUrl = new URL('/', request.url);
  let htmlResponse;
  try { htmlResponse = await env.ASSETS.fetch(new Request(rootUrl)); }
  catch { return ['app.html_unavailable']; }
  if (!htmlResponse.ok || !htmlResponse.headers.get('content-type')?.toLowerCase().includes('text/html')) return ['app.html_unavailable'];

  const html = await htmlResponse.text();
  const failing = [];
  if (!html.toLowerCase().includes('graphical forecast creator')) failing.push('app.html_marker');
  if (requireRoot && !/\bid\s*=\s*["']root["']/i.test(html)) failing.push('app.root_mount');

  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)]
    .map((match) => match[1])
    .map((src) => { try { return new URL(src, rootUrl); } catch { return null; } })
    .filter((url) => url && url.origin === rootUrl.origin && url.pathname.startsWith('/assets/'));
  if (!scripts.length) return [...failing, 'app.bundle_missing'];

  try {
    const response = await env.ASSETS.fetch(new Request(scripts[0]));
    if (!response.ok || !response.headers.get('content-type')?.toLowerCase().includes('javascript')) failing.push('app.bundle_unavailable');
  } catch { failing.push('app.bundle_unavailable'); }
  return failing;
}
