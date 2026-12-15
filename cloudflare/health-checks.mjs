/**
 * Builds the public health contract: a tiny success body or a named 503 failure list.
 *
 * @param {boolean} ok Whether every probed component answered correctly.
 * @param {string[]} failing Names of the components that failed, used when `ok` is false.
 * @param {number} ttl Public cache lifetime in seconds for the health response.
 * @returns {Response} A 200 `{ ok: true }` body, or a 503 body naming each failing component.
 */
export const healthJson = (ok, failing = [], ttl = 60) => Response.json(
  ok ? { ok: true } : { ok: false, failing },
  { status: ok ? 200 : 503, headers: { 'Cache-Control': `public, max-age=${ttl}` } },
);

/**
 * Converts unexpected probe exceptions into a sanitized 503 response.
 *
 * @param {() => Promise<Response>} check The health probe to run.
 * @returns {Promise<Response>} The probe response, or a generic 503 when it throws.
 */
const runHealthCheck = async (check) => {
  try { return await check(); } catch { return healthJson(false, ['health.check_failed']); }
};

/**
 * Caches equivalent GET health requests briefly so polling does not repeat D1 or R2 work.
 *
 * @param {Request} request The incoming health request; calls without one run uncached.
 * @param {() => Promise<Response>} check The health probe to run on a cache miss.
 * @returns {Promise<Response>} The cached or freshly computed health response.
 */
export async function edgeCachedHealth(request, check) {
  if (!request?.url) return runHealthCheck(check);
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

/**
 * Checks a Worker D1 binding with a read and zero-row write, using one named public failure component.
 *
 * @param {Request} request The incoming health request.
 * @param {object} database The D1 binding to probe.
 * @param {string} component Public component name used in the failure list.
 * @param {string} writeSql A zero-row write statement that proves the binding accepts writes.
 * @returns {Promise<Response>} 200 when both probes succeed, otherwise a named 503.
 */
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

/**
 * Loads the app root and returns its HTML only when the asset binding serves it correctly.
 *
 * @param {object} assets The Workers static assets binding.
 * @param {URL} rootUrl The same-origin root URL to fetch.
 * @returns {Promise<string|null>} The root HTML, or null when it cannot be served as HTML.
 */
const fetchHtml = async (assets, rootUrl) => {
  try {
    const response = await assets.fetch(new Request(rootUrl));
    if (response.ok && response.headers.get('content-type')?.toLowerCase().includes('text/html')) return response.text();
  } catch { /* A failed asset fetch is reported as a health component. */ }
  return null;
};

/**
 * Finds missing product text and, for app shells, the root mount element.
 *
 * @param {string} html The fetched root HTML.
 * @param {boolean} requireRoot Whether the root mount element is required.
 * @returns {string[]} The named HTML failures, empty when the markers are present.
 */
const appHtmlFailures = (html, requireRoot) => {
  const failing = [];
  if (!html.toLowerCase().includes('graphical forecast creator')) failing.push('app.html_marker');
  if (requireRoot && !/\bid\s*=\s*["']root["']/i.test(html)) failing.push('app.root_mount');
  return failing;
};

/**
 * Selects every same-origin script under the app asset directory.
 *
 * @param {string} html The fetched root HTML.
 * @param {URL} rootUrl The same-origin root URL scripts resolve against.
 * @returns {URL[]} The distinct first-party bundle URLs referenced by the page.
 */
const findAppBundles = (html, rootUrl) => {
  const bundles = [];
  const seen = new Set();
  for (const match of html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    try {
      const scriptUrl = new URL(match[1], rootUrl);
      if (scriptUrl.origin !== rootUrl.origin || !scriptUrl.pathname.startsWith('/assets/')) continue;
      if (seen.has(scriptUrl.href)) continue;
      seen.add(scriptUrl.href);
      bundles.push(scriptUrl);
    } catch { /* Skip malformed script URLs and inspect the next reference. */ }
  }
  return bundles;
};

/**
 * Confirms a referenced JavaScript asset loads with a JavaScript content type.
 *
 * @param {object} assets The Workers static assets binding.
 * @param {URL} scriptUrl The bundle URL to fetch.
 * @returns {Promise<boolean>} True when the bundle loads as JavaScript.
 */
const bundleIsAvailable = async (assets, scriptUrl) => {
  try {
    const response = await assets.fetch(new Request(scriptUrl));
    return response.ok && response.headers.get('content-type')?.toLowerCase().includes('javascript');
  } catch { return false; }
};

/**
 * Checks app or marketing HTML markers and confirms that every referenced first-party script loads.
 *
 * @param {Request} request The incoming health request.
 * @param {object} env The Worker environment holding the assets binding.
 * @param {object} [options] Health options.
 * @param {boolean} [options.requireRoot=true] Whether the app root mount element is required.
 * @returns {Promise<string[]>} The named failures, empty when the shell and bundles are healthy.
 */
export async function inspectAppAssets(request, env, { requireRoot = true } = {}) {
  const assets = env?.ASSETS;
  if (typeof assets?.fetch !== 'function') return ['app.assets_binding'];
  const rootUrl = new URL('/', request.url);
  const html = await fetchHtml(assets, rootUrl);
  if (html === null) return ['app.html_unavailable'];
  const failing = appHtmlFailures(html, requireRoot);
  const bundles = findAppBundles(html, rootUrl);
  if (bundles.length === 0) return [...failing, 'app.bundle_missing'];
  const available = await Promise.all(bundles.map((scriptUrl) => bundleIsAvailable(assets, scriptUrl)));
  if (available.includes(false)) failing.push('app.bundle_unavailable');
  return failing;
}
