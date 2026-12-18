import { readHtmlBodyWithinLimit, scanHtmlForHealth } from './health-checks-html.mjs';

/**
 * Resolves the public cache lifetime for one health response.
 *
 * @param {boolean} ok Whether every probed component answered correctly.
 * @param {number} ttl Requested cache lifetime in seconds.
 * @returns {number} A finite positive integer lifetime; successes fall back to 60 seconds and failures to 5.
 */
const effectiveTtl = (ok, ttl) => {
  const fallback = ok ? 60 : 5;
  if (!Number.isFinite(ttl)) return fallback;
  if (ttl <= 0) return fallback;
  return Math.min(300, Math.max(1, Math.floor(ttl)));
};

/**
 * Builds the public health contract: a tiny success body or a named 503 failure list.
 *
 * @param {boolean} ok Whether every probed component answered correctly.
 * @param {string[]} [failing] Names of the components that failed, used when `ok` is false.
 * @param {number} ttl Public cache lifetime in seconds for the health response.
 * @returns {Response} A 200 `{ ok: true }` body, or a 503 body naming each failing component.
 */
export const healthJson = (ok, failing, ttl) => {
  const failures = Array.isArray(failing) ? failing : [];
  return Response.json(
    ok ? { ok: true } : { ok: false, failing: failures },
    { status: ok ? 200 : 503, headers: { 'Cache-Control': `public, max-age=${effectiveTtl(ok, ttl)}`, 'X-Content-Type-Options': 'nosniff' } },
  );
};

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
 * Reads one cached health response, treating a failing cache as a miss.
 *
 * @param {object} cache The default edge cache.
 * @param {Request} key The normalized cache key request.
 * @returns {Promise<Response|null>} The cached response, or null on a miss or cache failure.
 */
const cacheLookup = async (cache, key) => {
  try { return await cache.match(key); } catch { return null; }
};

/**
 * Stores one health response in the edge cache when its status is cacheable here.
 *
 * @param {object} cache The default edge cache.
 * @param {Request} key The normalized cache key request.
 * @param {Response} response The health response to store.
 * @returns {Promise<void>} Resolves once the write settles; cache failures are ignored.
 */
const cacheStore = async (cache, key, response) => {
  if (!cache) return;
  if (![200, 503].includes(response.status)) return;
  try { await cache.put(key, response.clone()); } catch { /* The next request can repeat the check. */ }
};

/**
 * Builds the normalized GET cache key for one health request.
 *
 * Query parameters are dropped because every health check ignores them, and the production API
 * probe strips them before proxying. The optional variant keeps different probes that share a
 * path from colliding in the cache.
 *
 * @param {Request} request The incoming health request.
 * @param {string} variant Probe identity included in the key, empty for the sole probe on a path.
 * @returns {Request|null} The cache key request, or null when the request URL cannot be parsed.
 */
const buildCacheKey = (request, variant) => {
  try {
    const cacheUrl = new URL(request.url);
    cacheUrl.search = '';
    if (variant) cacheUrl.searchParams.set('__probe', variant);
    return new Request(cacheUrl.toString(), { method: 'GET' });
  } catch { return null; }
};

/**
 * Caches equivalent GET health requests briefly so polling does not repeat D1 or R2 work.
 *
 * Non-GET requests always run uncached.
 *
 * @param {Request} request The incoming health request; calls without one run uncached.
 * @param {() => Promise<Response>} check The health probe to run on a cache miss.
 * @param {string} [variant] Probe identity separating cache entries that share a path.
 * @returns {Promise<Response>} The cached or freshly computed health response.
 */
export async function edgeCachedHealth(request, check, variant) {
  if (!request?.url) return runHealthCheck(check);
  if (request.method !== 'GET') return runHealthCheck(check);
  const key = buildCacheKey(request, typeof variant === 'string' ? variant : '');
  if (!key) return runHealthCheck(check);
  const cache = globalThis.caches?.default;
  if (cache) {
    const hit = await cacheLookup(cache, key);
    if (hit) return hit;
  }
  const response = await runHealthCheck(check);
  await cacheStore(cache, key, response);
  return response;
}

/** Matches exactly one zero-row delete probe statement and nothing else. */
const ZERO_ROW_DELETE_PATTERN = /^\s*DELETE\s+FROM\s+[A-Za-z_][A-Za-z0-9_]*\s+WHERE\s+0\s*;?\s*$/i;

/**
 * Checks that a probe statement is a single zero-row delete, never a mutating statement.
 *
 * @param {string} sql The candidate probe statement.
 * @returns {boolean} True only for `DELETE FROM <table> WHERE 0` with an optional trailing semicolon.
 */
const isZeroRowDelete = (sql) => {
  if (typeof sql !== 'string') return false;
  return ZERO_ROW_DELETE_PATTERN.test(sql);
};

/**
 * Checks a Worker D1 binding with a read and zero-row write, using one named public failure component.
 *
 * @param {Request} request The incoming health request.
 * @param {object} database The D1 binding to probe.
 * @param {string} component Public component name used in the failure list.
 * @param {string} writeSql A zero-row delete statement that proves the binding accepts writes.
 * @returns {Promise<Response>} 200 when both probes succeed, otherwise a named 503.
 */
export const d1ProbeHealth = (request, database, component, writeSql) => edgeCachedHealth(request, async () => {
  try {
    if (!database) throw new Error('unavailable');
    if (!isZeroRowDelete(writeSql)) throw new Error('invalid probe');
    const row = await database.prepare('SELECT 1').first();
    if (row === null || row === undefined) throw new Error('empty read');
    await database.prepare(writeSql).run();
    return healthJson(true);
  } catch {
    return healthJson(false, [`${component}.d1`]);
  }
}, `${component}:${writeSql}`);

/** Maximum root HTML body accepted for health inspection, in bytes. */
const MAX_ROOT_HTML_BYTES = 500_000;
// Keep bundle fan-out bounded; overflow fails closed because unprobed assets cannot be verified healthy.
const MAX_BUNDLE_PROBES = 16;
const ASSET_FETCH_TIMEOUT_MS = 5000;
const TAG_NAME_PATTERN = /^<[A-Za-z][^\s/>]*/;
const ATTRIBUTE_PATTERN_SOURCE = '(?:\\s+|(?<=["\']))([^\\s=/>]+)(?:\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s"\'=<>]+)))?';

const awaitBeforeAbort = (operation, signal) => {
  if (signal.aborted) return Promise.resolve(null);
  let onAbort;
  const deadline = new Promise((resolve) => {
    onAbort = () => resolve(null);
    signal.addEventListener('abort', onAbort, { once: true });
  });
  return Promise.race([operation, deadline]).finally(() => signal.removeEventListener('abort', onAbort));
};

/**
 * Loads the app root and returns its HTML only when the asset binding serves it correctly.
 *
 * @param {object} assets The Workers static assets binding.
 * @param {URL} rootUrl The same-origin root URL to fetch.
 * @param {AbortSignal} signal The overall deadline for fetching and inspecting the shell.
 * @returns {Promise<string|null>} The root HTML, or null when it cannot be served as HTML.
 */
const fetchHtml = async (assets, rootUrl, signal) => {
  try {
    const response = await awaitBeforeAbort(assets.fetch(new Request(rootUrl, { signal })), signal);
    if (!response) return null;
    if (!response.ok || !response.headers.get('content-type')?.toLowerCase().includes('text/html')) {
      await response.body?.cancel();
      return null;
    }
    return await awaitBeforeAbort(readHtmlBodyWithinLimit(response, MAX_ROOT_HTML_BYTES), signal);
  } catch { /* A failed asset fetch is reported as a health component. */ }
  return null;
};

/**
 * Checks fetched HTML for the expected product marker text.
 *
 * @param {string} html The visible shell text, with comments and raw-text bodies removed.
 * @param {string} marker The marker text the shell must contain, or empty to skip the check.
 * @returns {boolean} True when the marker is present or no marker is required.
 */
const hasMarker = (html, marker) => {
  if (!marker) return true;
  return html.toLowerCase().includes(marker.toLowerCase());
};

/**
 * Parses a start tag's attributes once, handling quoted and unquoted forms.
 *
 * @param {string} tag The start tag text.
 * @returns {Map<string, string>} The lower-case attribute names and their first values.
 */
const attributesOf = (tag, attributePattern) => {
  const attributes = new Map();
  const tagName = TAG_NAME_PATTERN.exec(tag);
  if (!tagName) return attributes;
  attributePattern.lastIndex = tagName[0].length;
  let cursor = attributePattern.lastIndex;
  while (cursor < tag.length - 1) {
    attributePattern.lastIndex = cursor;
    const match = attributePattern.exec(tag);
    if (!match) {
      const repeatedCharacter = tag[cursor];
      cursor += 1;
      while (cursor < tag.length - 1 && tag[cursor] === repeatedCharacter) cursor += 1;
      continue;
    }
    const name = match[1].toLowerCase();
    if (!attributes.has(name)) attributes.set(name, match[2] ?? match[3] ?? match[4] ?? '');
    cursor = attributePattern.lastIndex;
  }
  return attributes;
};

/**
 * Checks fetched HTML for the root mount element with an exact id value.
 *
 * @param {Array<{attributes: Map<string, string>}>} parsedTags Parsed start tags from the fetched root HTML.
 * @param {string} rootId The required mount element id.
 * @returns {boolean} True when the mount element is present.
 */
const hasRootMount = (parsedTags, rootId) => {
  const expected = rootId ?? 'root';
  for (const { attributes } of parsedTags) {
    if (attributes.get('id') === expected) return true;
  }
  return false;
};

/**
 * Finds missing product text and, for app shells, the root mount element.
 *
 * @param {string} html The visible shell text, with comments and raw-text bodies removed.
 * @param {Array<{attributes: Map<string, string>}>} parsedTags Parsed start tags from the fetched root HTML.
 * @param {object} expectations The marker and mount expectations for this shell.
 * @param {string} expectations.marker The marker text the shell must contain.
 * @param {boolean} expectations.requireRoot Whether the root mount element is required.
 * @param {string} expectations.rootId The required mount element id.
 * @returns {string[]} The named HTML failures, empty when the markers are present.
 */
const appHtmlFailures = (html, parsedTags, { marker, requireRoot, rootId }) => {
  const failing = [];
  if (!hasMarker(html, marker)) failing.push('app.html_marker');
  if (requireRoot) {
    if (!hasRootMount(parsedTags, rootId)) failing.push('app.root_mount');
  }
  return failing;
};

/**
 * Resolves one bundle reference to a same-origin URL under the asset prefix.
 *
 * @param {string} source The script or module-preload reference from the fetched HTML.
 * @param {URL} rootUrl The same-origin root URL references resolve against.
 * @param {string} assetPrefix Only bundle URLs under this pathname prefix are accepted.
 * @returns {URL|null} The bundle URL, or null for malformed, external, or out-of-prefix sources.
 */
const bundleUrlFor = (source, rootUrl, assetPrefix) => {
  try {
    const bundleUrl = new URL(source, rootUrl);
    if (bundleUrl.origin !== rootUrl.origin) return null;
    if (!bundleUrl.pathname.startsWith(assetPrefix)) return null;
    return bundleUrl;
  } catch { return null; }
};

const scriptSourceOf = (attributes) => (attributes.get('src') ?? '').trim();

const preloadSourceOf = (attributes) => {
  const rel = (attributes.get('rel') ?? '').toLowerCase().split(/\s+/);
  const isScriptPreload = rel.includes('preload') && (attributes.get('as') ?? '').toLowerCase() === 'script';
  if (!rel.includes('modulepreload') && !isScriptPreload) return '';
  return (attributes.get('href') ?? '').trim();
};

/**
 * Selects every same-origin script and module-preload bundle under the app asset directory.
 *
 * @param {Array<{tag: string, attributes: Map<string, string>}>} parsedTags Parsed start tags from the fetched root HTML.
 * @param {URL} rootUrl The same-origin root URL references resolve against.
 * @param {string} assetPrefix Only bundle URLs under this pathname prefix are accepted.
 * @returns {{bundles: URL[], exceedsLimit: boolean}} The distinct first-party bundle URLs and whether the probe cap was exceeded.
 */
const findAppBundles = (parsedTags, rootUrl, assetPrefix) => {
  const bundles = [];
  const seen = new Set();
  let exceedsLimit = false;
  const addBundle = (source) => {
    const trimmedSource = source.trim();
    if (!trimmedSource) return;
    const bundleUrl = bundleUrlFor(trimmedSource, rootUrl, assetPrefix);
    if (!bundleUrl) return;
    if (seen.has(bundleUrl.href)) return;
    if (bundles.length === MAX_BUNDLE_PROBES) {
      exceedsLimit = true;
      return;
    }
    seen.add(bundleUrl.href);
    bundles.push(bundleUrl);
  };
  for (const { tag, attributes } of parsedTags) {
    if (/^<script\b/i.test(tag)) addBundle(scriptSourceOf(attributes));
    else if (/^<link\b/i.test(tag)) addBundle(preloadSourceOf(attributes));
  }
  return { bundles, exceedsLimit };
};

const isJavaScriptContentType = (contentType) => ['javascript', 'ecmascript'].some((type) => contentType.includes(type));

/**
 * Confirms a referenced JavaScript asset loads with a JavaScript content type when one is served.
 *
 * @param {object} assets The Workers static assets binding.
 * @param {URL} scriptUrl The bundle URL to fetch.
 * @param {AbortSignal} signal Shared deadline for the bundle probe phase.
 * @returns {Promise<boolean>} True when the bundle loads successfully as JavaScript.
 */
const bundleIsAvailable = async (assets, scriptUrl, signal) => {
  try {
    const response = await assets.fetch(new Request(scriptUrl, { signal }));
    const contentType = response.headers.get('content-type')?.toLowerCase();
    await response.body?.cancel();
    return response.ok && isJavaScriptContentType(contentType ?? '');
  } catch { return false; }
};

/**
 * Builds the same-origin root URL for an asset inspection, or null for a missing or invalid request.
 *
 * @param {Request} request The incoming health request.
 * @returns {URL|null} The root URL, or null when the request URL cannot be parsed.
 */
const rootUrlFor = (request) => {
  try { return new URL('/', request?.url); } catch { return null; }
};

/**
 * Checks every referenced bundle concurrently under the shell inspection deadline; the caller bounds fan-out.
 *
 * @param {object} assets The Workers static assets binding.
 * @param {URL[]} bundles The distinct first-party bundle URLs referenced by the page.
 * @param {AbortSignal} signal The overall deadline for fetching and inspecting the shell.
 * @returns {Promise<boolean>} True when every bundle loads as JavaScript.
 */
const bundlesAreAvailable = async (assets, bundles, signal) => {
  const results = await awaitBeforeAbort(Promise.all(bundles.map((scriptUrl) => bundleIsAvailable(assets, scriptUrl, signal))), signal);
  return Boolean(results?.every(Boolean));
};

const nonEmptyStringOr = (value, fallback) => typeof value === 'string' && value ? value : fallback;

/**
 * Normalizes caller-provided shell expectations, falling back safely for missing or mistyped values.
 *
 * @param {object} options Caller-provided shell expectations.
 * @returns {object} Validated expectations with string marker, root id, and asset prefix.
 */
const normalizeShellOptions = (options) => {
  const opts = options && typeof options === 'object' ? options : {};
  return {
    requireRoot: opts.requireRoot !== false,
    marker: typeof opts.marker === 'string' ? opts.marker : 'graphical forecast creator',
    rootId: nonEmptyStringOr(opts.rootId, 'root'),
    assetPrefix: nonEmptyStringOr(opts.assetPrefix, '/assets/'),
  };
};

/**
 * Inspects fetched shell HTML and probes its first-party bundles.
 *
 * @param {object} assets The Workers static assets binding.
 * @param {URL} rootUrl The same-origin root URL.
 * @param {object} expectations Normalized shell expectations.
 * @returns {Promise<string[]>} The named health failures, empty when the shell is healthy.
 */
const inspectFetchedShell = async (assets, rootUrl, expectations) => {
  const signal = AbortSignal.timeout(ASSET_FETCH_TIMEOUT_MS);
  const html = await fetchHtml(assets, rootUrl, signal);
  if (html === null) return ['app.html_unavailable'];
  const { visibleHtml, startTags } = scanHtmlForHealth(html);
  const attributePattern = new RegExp(ATTRIBUTE_PATTERN_SOURCE, 'gy');
  const parsedTags = startTags.map((tag) => ({ tag, attributes: attributesOf(tag, attributePattern) }));
  const failing = appHtmlFailures(visibleHtml, parsedTags, expectations);
  const { bundles, exceedsLimit } = findAppBundles(parsedTags, rootUrl, expectations.assetPrefix);
  if (exceedsLimit) return [...failing, 'app.bundle_limit'];
  if (bundles.length === 0) return [...failing, 'app.bundle_missing'];
  if (!await bundlesAreAvailable(assets, bundles, signal)) failing.push('app.bundle_unavailable');
  return failing;
};

/**
 * Checks app or marketing HTML markers and confirms that every referenced first-party script and module-preload bundle loads.
 *
 * @param {Request} request The incoming health request.
 * @param {object} env The Worker environment holding the assets binding.
 * @param {object} [options] Shell expectations for this caller.
 * @param {boolean} [options.requireRoot=true] Whether the app root mount element is required.
 * @param {string} [options.marker='graphical forecast creator'] Marker text the shell must contain.
 * @param {string} [options.rootId='root'] Required mount element id when `requireRoot` is set.
 * @param {string} [options.assetPrefix='/assets/'] Only bundle URLs under this prefix are probed.
 * @returns {Promise<string[]>} The named failures, empty when the shell and bundles are healthy.
 */
export async function inspectAppAssets(request, env, options) {
  try {
    const assets = env?.ASSETS;
    if (typeof assets?.fetch !== 'function') return ['app.assets_binding'];
    const rootUrl = rootUrlFor(request);
    if (!rootUrl) return ['app.invalid_request'];
    return await inspectFetchedShell(assets, rootUrl, normalizeShellOptions(options));
  } catch (error) {
    console.error('Health app asset inspection failed', error?.name ?? 'Error');
    return ['app.check_failed'];
  }
}

