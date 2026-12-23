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

/** Builds a GET request on the canonical path for a public health endpoint. */
export const healthGetRequest = (request, pathname) => {
  const url = new URL(request.url);
  url.pathname = pathname;
  return new Request(url, { method: 'GET' });
};

/** Keeps GET responses intact and cancels the unused body when converting HEAD responses. */
export const headResponse = (response, method) => {
  if (method !== 'HEAD') return response;
  response.body?.cancel().catch(() => {});
  return new Response(null, { status: response.status, statusText: response.statusText, headers: response.headers });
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
    await database.prepare('SELECT 1').first();
    await database.prepare(writeSql).run();
    return healthJson(true);
  } catch {
    return healthJson(false, [`${component}.d1`]);
  }
}, `${component}:${writeSql}`);

const MAX_HTML_BYTES = 1024 * 1024;
const MAX_BUNDLE_PROBES = 16;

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
    if (!response.ok || !response.headers.get('content-type')?.toLowerCase().includes('text/html') || !response.body) {
      response.body?.cancel().catch(() => {});
      return null;
    }
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_HTML_BYTES) { await reader.cancel(); return null; }
        chunks.push(value);
      }
    } catch {
      await reader.cancel().catch(() => {});
      return null;
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return new TextDecoder().decode(bytes);
  } catch { /* A failed asset fetch is reported as a health component. */ }
  return null;
};

/**
 * Checks fetched HTML for the expected product marker text.
 *
 * @param {string} html The fetched root HTML.
 * @param {string} marker The marker text the shell must contain, or empty to skip the check.
 * @returns {boolean} True when the marker is present or no marker is required.
 */
const hasMarker = (html, marker) => {
  if (!marker) return true;
  return html.toLowerCase().includes(marker.toLowerCase());
};

const START_TAG_PATTERN = /<[A-Za-z](?:[^>"']|"[^"]*"|'[^']*')*>/gi;
const ATTRIBUTE_PATTERN = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/g;

/**
 * Checks fetched HTML for the root mount element.
 *
 * @param {string} html The fetched root HTML.
 * @param {string} rootId The required mount element id.
 * @returns {boolean} True when the mount element is present.
 */
const hasRootMount = (html, rootId) => {
  const expected = rootId ?? 'root';
  for (const match of html.matchAll(START_TAG_PATTERN)) {
    if (attributeValue(match[0], 'id') === expected) return true;
  }
  return false;
};

/**
 * Finds missing product text and, for app shells, the root mount element.
 *
 * @param {string} html The fetched root HTML.
 * @param {object} expectations The marker and mount expectations for this shell.
 * @param {string} expectations.marker The marker text the shell must contain.
 * @param {boolean} expectations.requireRoot Whether the root mount element is required.
 * @param {string} expectations.rootId The required mount element id.
 * @returns {string[]} The named HTML failures, empty when the markers are present.
 */
const appHtmlFailures = (html, { marker, requireRoot, rootId }) => {
  const failing = [];
  if (!hasMarker(html, marker)) failing.push('app.html_marker');
  if (requireRoot) {
    if (!hasRootMount(html, rootId)) failing.push('app.root_mount');
  }
  return failing;
};

/**
 * Reads one HTML attribute value from a start tag, handling quoted and unquoted forms.
 *
 * @param {string} tag The start tag text.
 * @param {string} name The case-insensitive attribute name.
 * @returns {string} The attribute value, or an empty string when the attribute is absent.
 */
const attributeValue = (tag, name) => {
  const expectedName = name.toLowerCase();
  for (const match of tag.matchAll(ATTRIBUTE_PATTERN)) {
    if (match[1].toLowerCase() === expectedName) return match[2] ?? match[3] ?? match[4] ?? '';
  }
  return '';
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

const RAW_TEXT_TAGS = new Set(['script', 'style', 'textarea', 'title', 'noscript']);

const tagEndIndex = (html, start) => {
  let quote = '';
  for (let index = start + 1; index < html.length; index += 1) {
    const character = html[index];
    if (quote) {
      if (character === quote) quote = '';
    } else if (character === '"' || character === "'") quote = character;
    else if (character === '>') return index + 1;
  }
  return html.length;
};

const tagName = (tag) => tag.match(/^<\s*\/?\s*([a-z][\w:-]*)\b/i)?.[1]?.toLowerCase() ?? '';

// Browsers also close a comment on --!>.
const COMMENT_END = /--!?>/g;

// Raw text ends only at its own closing tag; any other "</" inside it, quoted or not, is plain text.
const findRawClose = (html, start, name) => {
  const closing = new RegExp(`</${name}\\s*>`, 'gi');
  closing.lastIndex = start;
  const match = closing.exec(html);
  return match ? { start: match.index, end: closing.lastIndex } : null;
};

/**
 * Hides comments and raw text bodies while keeping visible markup and title text.
 *
 * @param {string} html The fetched root HTML.
 * Raw text is masked with same-length spaces so it cannot join nearby markup into a tag. Title text stays
 * for product markers, with its < characters blanked so it cannot open tags.
 *
 * @returns {string} HTML with comments dropped and raw text masked.
 */
const visibleHtml = (html) => {
  let output = '';
  let cursor = 0;
  let keptStart = 0;
  while (cursor < html.length) {
    if (html.startsWith('<!--', cursor)) {
      output += html.slice(keptStart, cursor);
      const contentStart = cursor + 4;
      if (html[contentStart] === '>') {
        cursor = contentStart + 1;
      } else if (html[contentStart] === '-' && html[contentStart + 1] === '>') {
        cursor = contentStart + 2;
      } else {
        COMMENT_END.lastIndex = contentStart;
        if (!COMMENT_END.test(html)) return output;
        cursor = COMMENT_END.lastIndex;
      }
      keptStart = cursor;
      continue;
    }
    if (html[cursor] !== '<') { cursor += 1; continue; }
    const end = tagEndIndex(html, cursor);
    if (html[cursor + 1] === '/') { cursor = end; continue; }
    const name = tagName(html.slice(cursor, end));
    if (!RAW_TEXT_TAGS.has(name)) { cursor = end; continue; }
    output += html.slice(keptStart, end);
    const close = findRawClose(html, end, name);
    if (!close) return output;
    if (name === 'title') output += html.slice(end, close.start).replaceAll('<', ' ');
    else output += ' '.repeat(close.start - end);
    output += html.slice(close.start, close.end);
    cursor = close.end;
    keptStart = cursor;
  }
  return output + html.slice(keptStart);
};

const bundleSourceOf = (tag) => {
  if (/^<script\b/i.test(tag)) return attributeValue(tag, 'src') || null;
  if (!/^<link\b/i.test(tag)) return null;
  const rel = attributeValue(tag, 'rel').toLowerCase().split(/\s+/);
  const href = attributeValue(tag, 'href').trim();
  return rel.includes('modulepreload') && href ? href : null;
};

/**
 * Selects bundles from visible HTML after comments and raw-text bodies have been hidden.
 *
 * @param {string} html The visible app HTML.
 * @param {URL} rootUrl The same-origin root URL references resolve against.
 * @param {string} assetPrefix Only bundle URLs under this pathname prefix are accepted.
 * @returns {URL[]} The distinct first-party bundle URLs referenced by the page.
 */
const findAppBundles = (html, rootUrl, assetPrefix) => {
  const bundles = [];
  const seen = new Set();
  for (const match of html.matchAll(START_TAG_PATTERN)) {
    const source = bundleSourceOf(match[0]);
    if (source === null) continue;
    const bundleUrl = bundleUrlFor(source, rootUrl, assetPrefix);
    if (!bundleUrl || bundleUrl.pathname === '/' || seen.has(bundleUrl.href)) continue;
    seen.add(bundleUrl.href);
    bundles.push(bundleUrl);
  }
  return bundles;
};

/**
 * Confirms a referenced JavaScript asset loads with a JavaScript content type when one is served.
 *
 * @param {object} assets The Workers static assets binding.
 * @param {URL} scriptUrl The bundle URL to fetch.
 * @returns {Promise<boolean>} True when the bundle loads successfully as JavaScript.
 */
const bundleIsAvailable = async (assets, scriptUrl) => {
  try {
    const response = await assets.fetch(new Request(scriptUrl));
    if (!response.ok) return false;
    const contentType = response.headers.get('content-type')?.toLowerCase();
    if (!contentType) return false;
    return contentType.includes('javascript');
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
 * Checks up to `MAX_BUNDLE_PROBES` referenced bundles, fetching sequentially.
 *
 * @param {object} assets The Workers static assets binding.
 * @param {URL[]} bundles The distinct first-party bundle URLs referenced by the page.
 * @returns {Promise<boolean>} True when every probed bundle loads as JavaScript. Bundles after `MAX_BUNDLE_PROBES` are not probed.
 */
const bundlesAreAvailable = async (assets, bundles) => {
  for (const scriptUrl of bundles.slice(0, MAX_BUNDLE_PROBES)) {
    if (!await bundleIsAvailable(assets, scriptUrl)) return false;
  }
  return true;
};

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
    rootId: typeof opts.rootId === 'string' && opts.rootId ? opts.rootId : 'root',
    assetPrefix: typeof opts.assetPrefix === 'string' && opts.assetPrefix ? opts.assetPrefix : '/assets/',
  };
};

/**
 * Checks app or marketing HTML markers and confirms that up to `MAX_BUNDLE_PROBES` referenced first-party script and module-preload bundles load.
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
    const { requireRoot, marker, rootId, assetPrefix } = normalizeShellOptions(options);
    const html = await fetchHtml(assets, rootUrl);
    if (html === null) return ['app.html_unavailable'];
    const parsedHtml = visibleHtml(html);
    const failing = appHtmlFailures(parsedHtml, { marker, requireRoot, rootId });
    const bundles = findAppBundles(parsedHtml, rootUrl, assetPrefix);
    if (bundles.length === 0) return [...failing, 'app.bundle_missing'];
    if (!await bundlesAreAvailable(assets, bundles)) failing.push('app.bundle_unavailable');
    return failing;
  } catch (error) {
    console.error('[app-health] inspection failed', error?.name);
    return ['app.check_failed'];
  }
}
