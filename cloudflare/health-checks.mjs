/** Builds the public health contract: a tiny success body or a named 503 failure list. */
export const healthJson = (ok, failing = [], ttl = 60) => Response.json(
  ok ? { ok: true } : { ok: false, failing },
  { status: ok ? 200 : 503, headers: { 'Cache-Control': `public, max-age=${ttl}` } },
);

/** Caches equivalent GET health requests briefly so polling does not repeat D1 or R2 work. */
export async function edgeCachedHealth(request, check) {
  const cache = globalThis.caches?.default;
  const cacheUrl = new URL(request.url);
  cacheUrl.search = '';
  const key = new Request(cacheUrl.toString(), { method: 'GET' });
  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit) return hit;
    } catch { /* A cache failure must not hide the live health check. */ }
  }

  const response = await runHealthCheck(check);
  if (cache && [200, 503].includes(response.status)) {
    try { await cache.put(key, response.clone()); } catch { /* The next request can repeat the check. */ }
  }
  return response;
}

/** Checks a Worker D1 binding with a read and zero-row write, using one named public failure component. */
export const d1ProbeHealth = (request, database, component, writeSql) => edgeCachedHealth(request, async () => {
  try {
    if (!database) throw new Error('unavailable');
    await database.prepare('SELECT 1').first();
    await database.prepare(writeSql).run();
    return healthJson(true);
  } catch {
    return healthJson(false, [`${component}.d1`]);
  }
});

/** Converts unexpected probe exceptions into a sanitized 503 response. */
const runHealthCheck = async (check) => {
  try { return await check(); } catch { return healthJson(false, ['health.check_failed']); }
};

/** Loads the app root and returns its HTML only when the asset binding serves it correctly. */
const fetchHtml = async (assets, rootUrl) => {
  try {
    const response = await assets.fetch(new Request(rootUrl));
    if (response.ok && response.headers.get('content-type')?.toLowerCase().includes('text/html')) return response.text();
  } catch { /* A failed asset fetch is reported as a health component. */ }
  return null;
};

/** Selects the first same-origin script under the app asset directory. */
const findAppBundle = (html, rootUrl) => {
  for (const match of html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    try {
      const scriptUrl = new URL(match[1], rootUrl);
      if (scriptUrl.origin === rootUrl.origin && scriptUrl.pathname.startsWith('/assets/')) return scriptUrl;
    } catch { /* Skip malformed script URLs and inspect the next reference. */ }
  }
  return null;
};

/** Confirms a referenced JavaScript asset loads with a JavaScript content type. */
const bundleIsAvailable = async (assets, scriptUrl) => {
  try {
    const response = await assets.fetch(new Request(scriptUrl));
    return response.ok && response.headers.get('content-type')?.toLowerCase().includes('javascript');
  } catch { return false; }
};

/** Checks app or marketing HTML markers and confirms that one referenced first-party script loads. */
export async function inspectAppAssets(request, env, { requireRoot = true } = {}) {
  const assets = env?.ASSETS;
  if (typeof assets?.fetch !== 'function') return ['app.assets_binding'];
  const rootUrl = new URL('/', request.url);
  const html = await fetchHtml(assets, rootUrl);
  if (html === null) return ['app.html_unavailable'];
  const failing = appHtmlFailures(html, requireRoot);
  const scriptUrl = findAppBundle(html, rootUrl);
  if (!scriptUrl) return [...failing, 'app.bundle_missing'];
  if (!await bundleIsAvailable(assets, scriptUrl)) failing.push('app.bundle_unavailable');
  return failing;
}

/** Finds missing product text and, for app shells, the root mount element. */
const appHtmlFailures = (html, requireRoot) => {
  const failing = [];
  if (!html.toLowerCase().includes('graphical forecast creator')) failing.push('app.html_marker');
  if (requireRoot && !/\bid\s*=\s*["']root["']/i.test(html)) failing.push('app.root_mount');
  return failing;
};
