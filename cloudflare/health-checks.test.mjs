import assert from 'node:assert/strict';
import test from 'node:test';
import { d1ProbeHealth, edgeCachedHealth, healthJson, inspectAppAssets } from './health-checks.mjs';
import { readHtmlBodyWithinLimit } from './health-checks-html.mjs';

test('health cache ignores query parameters', async () => {
  const originalCaches = globalThis.caches;
  let cachedResponse = null;
  let checkCount = 0;
  const cacheKeys = [];
  globalThis.caches = {
    default: {
      match(key) {
        cacheKeys.push(new URL(key.url).search);
        return Promise.resolve(cachedResponse ? cachedResponse.clone() : null);
      },
      put(_key, response) { cachedResponse = response; return Promise.resolve(); },
    },
  };
  const check = () => {
    checkCount += 1;
    return Response.json({ ok: true }, { headers: { 'Cache-Control': 'public, max-age=60' } });
  };

  try {
    await edgeCachedHealth(new Request('https://service.example/health?noise=1'), check);
    await edgeCachedHealth(new Request('https://service.example/health?noise=2'), check);
    assert.equal(checkCount, 1);
    assert.deepEqual(cacheKeys, ['', '']);
  } finally {
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  }
});

test('health check without a request runs uncached instead of throwing', async () => {
  const response = await edgeCachedHealth(undefined, () => Response.json({ ok: true }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
});

/**
 * Builds an assets env for an app shell whose referenced assets load, except for `failingPath`.
 *
 * @param {string} html The app shell HTML returned for the root request.
 * @param {string|null} failingPath The asset path that returns 404, or null when every asset loads.
 * @returns {object} A Worker env with an `ASSETS` binding for the shell.
 */
const assetsEnv = (html, failingPath) => ({
  ASSETS: {
    fetch: (request) => {
      const { pathname } = new URL(request.url);
      if (pathname === '/') return Promise.resolve(new Response(html, { headers: { 'content-type': 'text/html' } }));
      if (pathname === failingPath) return Promise.resolve(new Response('missing', { status: 404 }));
      return Promise.resolve(new Response('window.app = true', { headers: { 'content-type': 'application/javascript' } }));
    },
  },
});

/**
 * Asserts that one app shell is healthy when its assets load and fails when one asset is missing.
 *
 * @param {string} html The app shell HTML to inspect.
 * @param {string} failingPath The referenced asset path that should make the check fail.
 */
const assertBundleHealth = async (html, failingPath) => {
  const request = new Request('https://service.example/api/app-health');
  assert.deepEqual(await inspectAppAssets(request, assetsEnv(html, null)), []);
  assert.deepEqual(await inspectAppAssets(request, assetsEnv(html, failingPath)), ['app.bundle_unavailable']);
};

test('every referenced first-party bundle must load, not only the first', async () => {
  const html = '<title>Graphical Forecast Creator</title><div id="root"></div>'
    + '<script src="/assets/first.js"></script><script src="/assets/second.js"></script>';
  await assertBundleHealth(html, '/assets/second.js');
});

test('the health probe checks more than one batch of bundles without exceeding the fan-out limit', async () => {
  const scriptTags = Array.from({ length: 17 }, (_, index) => `<script src="/assets/${index}.js"></script>`).join('');
  const fetched = [];
  let activeBundleFetches = 0;
  let maxActiveBundleFetches = 0;
  const html = `<title>Graphical Forecast Creator</title><div id="root"></div>${scriptTags}`;
  const env = { ASSETS: { fetch: async (request) => {
    const { pathname } = new URL(request.url);
    fetched.push(pathname);
    if (pathname === '/') return new Response(html, { headers: { 'content-type': 'text/html' } });
    activeBundleFetches += 1;
    maxActiveBundleFetches = Math.max(maxActiveBundleFetches, activeBundleFetches);
    await Promise.resolve();
    activeBundleFetches -= 1;
    return new Response('window.app = true', { headers: { 'content-type': 'application/javascript' } });
  } } };
  assert.deepEqual(await inspectAppAssets(new Request('https://service.example/api/app-health'), env), []);
  assert.equal(fetched.length, 18);
  assert.ok(maxActiveBundleFetches <= 16);
});

test('bundle requests share a phase deadline independent of the HTML fetch', async () => {
  const originalTimeout = AbortSignal.timeout;
  const timeoutControllers = [];
  const bundleSignals = [];
  let rootSignal;
  AbortSignal.timeout = (milliseconds) => {
    assert.equal(milliseconds, 5000);
    const controller = new AbortController();
    timeoutControllers.push(controller);
    return controller.signal;
  };
  const html = '<title>Graphical Forecast Creator</title><div id="root"></div>'
    + '<script src="/assets/one.js"></script><script src="/assets/two.js"></script><script src="/assets/three.js"></script>';
  let markAllStarted;
  const allStarted = new Promise((resolve) => { markAllStarted = resolve; });
  const bundleResolvers = [];
  const env = { ASSETS: { fetch: (request) => {
    const { pathname } = new URL(request.url);
    if (pathname === '/') {
      rootSignal = request.signal;
      return Promise.resolve(new Response(html, { headers: { 'content-type': 'text/html' } }));
    }
    bundleSignals.push(request.signal);
    return new Promise((resolve) => {
      bundleResolvers.push(resolve);
      if (bundleResolvers.length === 3) markAllStarted();
    });
  } } };
  try {
    const result = inspectAppAssets(new Request('https://service.example/api/app-health'), env);
    await allStarted;
    assert.equal(timeoutControllers.length, 2);
    assert.equal(bundleSignals.length, 3);
    for (const resolve of bundleResolvers) resolve(new Response('window.app = true', { headers: { 'content-type': 'application/javascript' } }));
    assert.deepEqual(await result, []);
    timeoutControllers[1].abort();
    assert.deepEqual(bundleSignals.map((signal) => signal.aborted), [true, true, true]);
    assert.equal(rootSignal.aborted, false);
    timeoutControllers[0].abort();
    assert.equal(rootSignal.aborted, true);
  } finally {
    AbortSignal.timeout = originalTimeout;
  }
});

test('the root fetch deadline settles when the assets binding ignores abort', async () => {
  const originalTimeout = AbortSignal.timeout;
  const controller = new AbortController();
  AbortSignal.timeout = () => controller.signal;
  const env = { ASSETS: { fetch: () => new Promise(() => {}) } };
  try {
    const result = inspectAppAssets(new Request('https://service.example/api/app-health'), env);
    controller.abort();
    assert.deepEqual(await result, ['app.html_unavailable']);
  } finally {
    AbortSignal.timeout = originalTimeout;
  }
});

test('the bundle phase deadline settles when asset fetch ignores abort', async () => {
  const originalTimeout = AbortSignal.timeout;
  const controller = new AbortController();
  let markBundleStarted;
  const bundleStarted = new Promise((resolve) => { markBundleStarted = resolve; });
  AbortSignal.timeout = () => controller.signal;
  const html = '<title>Graphical Forecast Creator</title><div id="root"></div><script src="/assets/app.js"></script>';
  const env = { ASSETS: { fetch: (request) => {
    if (new URL(request.url).pathname === '/') return Promise.resolve(new Response(html, { headers: { 'content-type': 'text/html' } }));
    markBundleStarted();
    return new Promise(() => {});
  } } };
  try {
    const result = inspectAppAssets(new Request('https://service.example/api/app-health'), env);
    await bundleStarted;
    controller.abort();
    assert.deepEqual(await result, ['app.bundle_unavailable']);
  } finally {
    AbortSignal.timeout = originalTimeout;
  }
});

test('a late root response is cancelled after the deadline returns', async () => {
  const originalTimeout = AbortSignal.timeout;
  const controller = new AbortController();
  let resolveRoot;
  let bodyCancelled = false;
  AbortSignal.timeout = () => controller.signal;
  const env = { ASSETS: { fetch: () => new Promise((resolve) => { resolveRoot = resolve; }) } };
  try {
    const result = inspectAppAssets(new Request('https://service.example/api/app-health'), env);
    controller.abort();
    assert.deepEqual(await result, ['app.html_unavailable']);
    const body = new ReadableStream({ cancel() { bodyCancelled = true; } });
    resolveRoot(new Response(body, { headers: { 'content-type': 'text/html' } }));
    await new Promise(setImmediate);
    assert.equal(bodyCancelled, true);
  } finally {
    AbortSignal.timeout = originalTimeout;
  }
});

test('a late bundle response is cancelled after the deadline returns', async () => {
  const originalTimeout = AbortSignal.timeout;
  const controllers = [];
  let resolveBundle;
  let markBundleStarted;
  let bodyCancelled = false;
  const bundleStarted = new Promise((resolve) => { markBundleStarted = resolve; });
  AbortSignal.timeout = () => {
    const controller = new AbortController();
    controllers.push(controller);
    return controller.signal;
  };
  const html = '<title>Graphical Forecast Creator</title><div id="root"></div><script src="/assets/app.js"></script>';
  const env = { ASSETS: { fetch: (request) => {
    if (new URL(request.url).pathname === '/') return Promise.resolve(new Response(html, { headers: { 'content-type': 'text/html' } }));
    markBundleStarted();
    return new Promise((resolve) => { resolveBundle = resolve; });
  } } };
  try {
    const result = inspectAppAssets(new Request('https://service.example/api/app-health'), env);
    await bundleStarted;
    controllers[1].abort();
    assert.deepEqual(await result, ['app.bundle_unavailable']);
    const body = new ReadableStream({ cancel() { bodyCancelled = true; } });
    resolveBundle(new Response(body, { headers: { 'content-type': 'application/javascript' } }));
    await new Promise(setImmediate);
    assert.equal(bodyCancelled, true);
  } finally {
    AbortSignal.timeout = originalTimeout;
  }
});

test('markup-like strings in raw-text elements are ignored by mount and bundle scans', async () => {
  const html = '<title>Graphical Forecast Creator</title>'
    + '<script src="/assets/app.js"></script>'
    + '<script>const sample = \'<div id="root"><link rel="modulepreload" href="/assets/missing.js">\';</script>'
    + '<style>.sample::after { content: "<div id=root>"; }</style>'
    + '<textarea><div id="root"><link rel="modulepreload" href="/assets/missing.js"></textarea>';
  const fetched = [];
  const env = { ASSETS: { fetch: (request) => {
    const { pathname } = new URL(request.url);
    fetched.push(pathname);
    return Promise.resolve(pathname === '/'
      ? new Response(html, { headers: { 'content-type': 'text/html' } })
      : new Response('window.app = true', { headers: { 'content-type': 'application/javascript' } }));
  } } };
  const failing = await inspectAppAssets(new Request('https://service.example/api/app-health'), env, { marker: 'graphical forecast creator' });
  assert.deepEqual(failing, ['app.root_mount']);
  assert.deepEqual(fetched, ['/', '/assets/app.js']);
});

test('legacy raw-text elements cannot satisfy the mount or bundle checks', async () => {
  const request = new Request('https://service.example/api/app-health');
  for (const element of ['noscript', 'iframe', 'xmp', 'noembed', 'noframes']) {
    const html = `<title>Graphical Forecast Creator</title><${element}><div id="root"></div>`
      + '<script src="/assets/fake.js"></script></' + element + '>';
    assert.deepEqual(await inspectAppAssets(request, assetsEnv(html, null)), ['app.root_mount', 'app.bundle_missing']);
  }
  const plaintext = '<title>Graphical Forecast Creator</title><plaintext><div id="root"></div>'
    + '<script src="/assets/fake.js"></script>';
  assert.deepEqual(await inspectAppAssets(request, assetsEnv(plaintext, null)), ['app.root_mount', 'app.bundle_missing']);
});

test('HTML5 abrupt comment terminators leave later shell markup visible', async () => {
  const html = '<!-- ignored mount <div id="fake"></div> --!>'
    + '<title>Graphical Forecast Creator</title><div id="root"></div><script src="/assets/app.js"></script>';
  assert.deepEqual(await inspectAppAssets(
    new Request('https://service.example/api/app-health'),
    assetsEnv(html, null),
  ), []);
});

test('raw-text end tags with attributes or a solidus resume HTML scanning', async () => {
  const request = new Request('https://service.example/api/app-health');
  for (const closingTag of ['</script data-ignored>', '</script/>', '</script data-x="a>b">']) {
    const html = `<title>Graphical Forecast Creator</title><script><div id="fake"></div>${closingTag}`
      + '<div id="root"></div><script src="/assets/app.js"></script>';
    assert.deepEqual(await inspectAppAssets(request, assetsEnv(html, null)), []);
  }
});

test('declarations and inline SVG CDATA cannot satisfy shell checks', async () => {
  const html = '<!DOCTYPE html PUBLIC "Graphical Forecast Creator" "urn:example">'
    + '<title>Other</title><svg><![CDATA[<div id="root"></div>'
    + '<script src="/assets/fake.js"></script>Graphical Forecast Creator]]></svg>'
    + '<div id="root"></div><script src="/assets/app.js"></script>';
  const fetched = [];
  const env = { ASSETS: { fetch: (request) => {
    const { pathname } = new URL(request.url);
    fetched.push(pathname);
    return Promise.resolve(pathname === '/'
      ? new Response(html, { headers: { 'content-type': 'text/html' } })
      : new Response('window.app = true', { headers: { 'content-type': 'application/javascript' } }));
  } } };
  assert.deepEqual(await inspectAppAssets(new Request('https://service.example/api/app-health'), env), ['app.html_marker']);
  assert.deepEqual(fetched, ['/', '/assets/app.js']);
});

test('attribute parsing continues after a stray slash separator', async () => {
  const html = '<title>Graphical Forecast Creator</title><div class="a" / id="root"></div>'
    + '<script type="module" / src="/assets/app.js"></script>';
  await assertBundleHealth(html, '/assets/app.js');
});

test('attribute scanning skips long mixed malformed whitespace runs', async () => {
  const html = '<title>Graphical Forecast Creator</title><div class="a" /'
    + Array.from({ length: 12_500 }, (_, index) => index % 2 === 0 ? ' ' : '\t').join('')
    + '></div><script src="/assets/app.js"></script>';
  assert.deepEqual(await inspectAppAssets(
    new Request('https://service.example/api/app-health'),
    assetsEnv(html, null),
  ), ['app.root_mount']);
});

test('a malformed unclosed quoted tag stops scanning without rescanning its tail', async () => {
  const html = '<title>Graphical Forecast Creator</title><div title="unclosed '
    + '<div id="root"><script src="/assets/fake.js"></script>';
  assert.deepEqual(await inspectAppAssets(
    new Request('https://service.example/api/app-health'),
    assetsEnv(html, null),
  ), ['app.root_mount', 'app.bundle_missing']);
});

test('a broken module-preload bundle fails health even when the entry script loads', async () => {
  const html = '<title>Graphical Forecast Creator</title><div id="root"></div>'
    + '<script type="module" src="/assets/index.js"></script>'
    + '<link rel="modulepreload" crossorigin href="/assets/vendor.js">';
  await assertBundleHealth(html, '/assets/vendor.js');
  const preloadHtml = '<title>Graphical Forecast Creator</title><div id="root"></div>'
    + '<script type="module" src="/assets/index.js"></script>'
    + '<link rel="preload" as="script" href="/assets/vendor.js">';
  await assertBundleHealth(preloadHtml, '/assets/vendor.js');
});

test('health response cache lifetimes fall back safely for invalid values', () => {
  assert.equal(healthJson(true).headers.get('Cache-Control'), 'public, max-age=60');
  assert.equal(healthJson(false, ['example']).headers.get('Cache-Control'), 'public, max-age=5');
  assert.equal(healthJson(true, [], Number.NaN).headers.get('Cache-Control'), 'public, max-age=60');
  assert.equal(healthJson(true, [], -10).headers.get('Cache-Control'), 'public, max-age=60');
  assert.equal(healthJson(true, [], 0.5).headers.get('Cache-Control'), 'public, max-age=1');
  assert.equal(healthJson(true, [], 1000).headers.get('Cache-Control'), 'public, max-age=300');
  assert.equal(healthJson(false, ['example'], 30).headers.get('Cache-Control'), 'public, max-age=30');
  assert.equal(healthJson(true).headers.get('X-Content-Type-Options'), 'nosniff');
});

test('the D1 probe refuses mutating statements without executing them', async () => {
  const originalCaches = globalThis.caches;
  delete globalThis.caches;
  try {
    const prepared = [];
    const database = {
      prepare(sql) {
        prepared.push(sql);
        return { first: () => Promise.resolve({ ok: 1 }), run: () => Promise.resolve({ meta: { changes: 0 } }) };
      },
    };
    const refused = await d1ProbeHealth(new Request('https://service.example/health'), database, 'example', 'UPDATE example SET enabled = 1');
    assert.equal(refused.status, 503);
    assert.deepEqual(await refused.json(), { ok: false, failing: ['example.d1'] });
    assert.deepEqual(prepared, []);
    const allowed = await d1ProbeHealth(new Request('https://service.example/health'), database, 'example', 'DELETE FROM example WHERE 0');
    assert.equal(allowed.status, 200);
    assert.deepEqual(prepared, ['SELECT 1', 'DELETE FROM example WHERE 0']);
    const emptyRead = { prepare: () => ({ first: () => Promise.resolve(null), run: () => Promise.resolve({ meta: { changes: 0 } }) }) };
    const unhealthy = await d1ProbeHealth(new Request('https://service.example/health'), emptyRead, 'example', 'DELETE FROM example WHERE 0');
    assert.equal(unhealthy.status, 503);
    assert.deepEqual(await unhealthy.json(), { ok: false, failing: ['example.d1'] });
  } finally {
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  }
});

test('health cache variants keep different probes on one path separate', async () => {
  const originalCaches = globalThis.caches;
  const store = new Map();
  globalThis.caches = {
    default: {
      match(key) { return Promise.resolve(store.get(key.url)?.clone() ?? null); },
      put(key, response) { store.set(key.url, response); return Promise.resolve(); },
    },
  };
  let checks = 0;
  /**
   * Counts probe executions and answers healthy.
   *
   * @returns {Response} A healthy JSON response.
   */
  const check = () => { checks += 1; return Response.json({ ok: true }); };
  try {
    await edgeCachedHealth(new Request('https://service.example/health'), check, 'probe-a');
    await edgeCachedHealth(new Request('https://service.example/health'), check, 'probe-b');
    await edgeCachedHealth(new Request('https://service.example/health'), check, 'probe-a');
    assert.equal(checks, 2);
  } finally {
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  }
});

test('a data attribute does not satisfy the root mount check', async () => {
  const env = {
    ASSETS: {
      fetch: (request) => {
        const { pathname } = new URL(request.url);
        if (pathname === '/') return Promise.resolve(new Response('<title>Graphical Forecast Creator</title><div data-id="root"></div><script src="/assets/app.js"></script>', { headers: { 'content-type': 'text/html' } }));
        return Promise.resolve(new Response('window.app = true', { headers: { 'content-type': 'application/javascript' } }));
      },
    },
  };
  const failing = await inspectAppAssets(new Request('https://service.example/api/app-health'), env, { marker: 'graphical forecast creator', rootId: 'root' });
  assert.deepEqual(failing, ['app.root_mount']);
});

test('an unquoted root mount id satisfies the shell check', async () => {
  const html = '<title>Graphical Forecast Creator</title><div id=root></div><script src="/assets/app.js"></script>';
  assert.deepEqual(await inspectAppAssets(
    new Request('https://service.example/api/app-health'),
    assetsEnv(html, null),
    { marker: 'graphical forecast creator', rootId: 'root' },
  ), []);
});

test('unquoted root mount IDs must end at an HTML attribute boundary', async () => {
  const request = new Request('https://service.example/api/app-health');
  for (const id of ['root.other', 'root/']) {
    const html = `<title>Graphical Forecast Creator</title><div id=${id}></div><script src="/assets/app.js"></script>`;
    assert.deepEqual(await inspectAppAssets(request, assetsEnv(html, null), { marker: 'graphical forecast creator', rootId: 'root' }), ['app.root_mount']);
  }
});

test('root mount parsing keeps greater-than signs inside quoted attributes', async () => {
  const html = '<title>Graphical Forecast Creator</title><div title="a>b" id="root"></div><script src="/assets/app.js"></script>';
  assert.deepEqual(await inspectAppAssets(
    new Request('https://service.example/api/app-health'),
    assetsEnv(html, null),
    { marker: 'graphical forecast creator', rootId: 'root' },
  ), []);
});

test('attribute values cannot satisfy a different root mount attribute', async () => {
  const html = '<title>Graphical Forecast Creator</title><div title=" id=root"></div><script src="/assets/app.js"></script>';
  assert.deepEqual(await inspectAppAssets(
    new Request('https://service.example/api/app-health'),
    assetsEnv(html, null),
    { marker: 'graphical forecast creator', rootId: 'root' },
  ), ['app.root_mount']);
});

test('underscore tag names contribute mount and bundle attributes', async () => {
  const html = '<title>Graphical Forecast Creator</title><my_widget id="root"></my_widget>'
    + '<script_loader data-x="1"></script_loader><script src="/assets/app.js"></script>';
  assert.deepEqual(await inspectAppAssets(
    new Request('https://service.example/api/app-health'),
    assetsEnv(html, null),
  ), []);
});

test('attribute values cannot satisfy the visible product marker', async () => {
  const html = '<title>Other product</title><div data-marker="Graphical Forecast Creator" id="root"></div>'
    + '<script src="/assets/app.js"></script>';
  assert.deepEqual(await inspectAppAssets(
    new Request('https://service.example/api/app-health'),
    assetsEnv(html, null),
  ), ['app.html_marker']);
});

test('a quoted attribute can be followed immediately by another attribute', async () => {
  const html = '<title>Graphical Forecast Creator</title><div class="app"id="root"></div>'
    + '<script src="/assets/app.js"></script>';
  assert.deepEqual(await inspectAppAssets(
    new Request('https://service.example/api/app-health'),
    assetsEnv(html, null),
    { marker: 'graphical forecast creator', rootId: 'root' },
  ), []);
});

test('script and preload tags keep greater-than signs inside quoted attributes', async () => {
  const scriptHtml = '<title>Graphical Forecast Creator</title><div id="root"></div>'
    + '<script data-x="a>b" src="/assets/app.js"></script>';
  await assertBundleHealth(scriptHtml, '/assets/app.js');

  const preloadHtml = '<title>Graphical Forecast Creator</title><div id="root"></div>'
    + '<script src="/assets/app.js"></script><link rel="modulepreload" data-x="a>b" href="/assets/vendor.js">';
  await assertBundleHealth(preloadHtml, '/assets/vendor.js');
});

test('missing or empty module preload hrefs do not resolve to the app root', async () => {
  for (const href of ['', ' ', null]) {
    const preload = href === null ? '<link rel="modulepreload">' : `<link rel="modulepreload" href="${href}">`;
    const html = `<title>Graphical Forecast Creator</title><div id="root"></div><script src="/assets/app.js"></script>${preload}`;
    const fetched = [];
    const env = { ASSETS: { fetch: (request) => {
      const { pathname } = new URL(request.url);
      fetched.push(pathname);
      return pathname === '/'
        ? Promise.resolve(new Response(html, { headers: { 'content-type': 'text/html' } }))
        : Promise.resolve(new Response('window.app = true', { headers: { 'content-type': 'application/javascript' } }));
    } } };
    assert.deepEqual(await inspectAppAssets(new Request('https://service.example/api/app-health'), env, { assetPrefix: '/' }), []);
    assert.deepEqual(fetched, ['/', '/assets/app.js']);
  }
});

test('mismatched quote marks and data-src attributes do not satisfy the shell check', async () => {
  const request = new Request('https://service.example/api/app-health');
  const mismatched = '<title>Graphical Forecast Creator</title><div id="root\'></div><script src="/assets/app.js"></script>';
  assert.deepEqual(await inspectAppAssets(request, assetsEnv(mismatched, null), { marker: 'graphical forecast creator', rootId: 'root' }), ['app.root_mount', 'app.bundle_missing']);
  const prose = '<title>Graphical Forecast Creator</title><div></div><p>id=root</p><script src="/assets/app.js"></script>';
  assert.deepEqual(await inspectAppAssets(request, assetsEnv(prose, null), { marker: 'graphical forecast creator', rootId: 'root' }), ['app.root_mount']);
  const upper = '<title>Graphical Forecast Creator</title><div id="ROOT"></div><script src="/assets/app.js"></script>';
  assert.deepEqual(await inspectAppAssets(request, assetsEnv(upper, null), { marker: 'graphical forecast creator', rootId: 'root' }), ['app.root_mount']);
  const dataSrc = '<title>Graphical Forecast Creator</title><div id="root"></div><script data-src="/assets/app.js"></script>';
  assert.deepEqual(await inspectAppAssets(request, assetsEnv(dataSrc, null), { marker: 'graphical forecast creator', rootId: 'root' }), ['app.bundle_missing']);
});

test('an oversized declared HTML response is treated as unavailable', async () => {
  let cancelled = false;
  const body = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(1)); }, cancel() { cancelled = true; } });
  const env = { ASSETS: { fetch: () => new Response(body, { headers: { 'content-type': 'text/html', 'content-length': '500001' } }) } };
  const failing = await inspectAppAssets(new Request('https://service.example/api/app-health'), env);
  assert.deepEqual(failing, ['app.html_unavailable']);
  assert.equal(cancelled, true);
});

test('a non-HTML health response body is cancelled', async () => {
  let cancelled = false;
  const body = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(1)); }, cancel() { cancelled = true; } });
  const env = { ASSETS: { fetch: () => new Response(body, { status: 503, headers: { 'content-type': 'text/plain' } }) } };
  const failing = await inspectAppAssets(new Request('https://service.example/api/app-health'), env);
  assert.deepEqual(failing, ['app.html_unavailable']);
  assert.equal(cancelled, true);
});

test('an unavailable bundle response body is cancelled', async () => {
  let cancelled = false;
  const body = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(1)); }, cancel() { cancelled = true; } });
  const html = '<title>Graphical Forecast Creator</title><div id="root"></div><script src="/assets/app.js"></script>';
  const env = { ASSETS: { fetch: (request) => new URL(request.url).pathname === '/'
    ? Promise.resolve(new Response(html, { headers: { 'content-type': 'text/html' } }))
    : Promise.resolve(new Response(body, { status: 404 })) } };
  assert.deepEqual(await inspectAppAssets(new Request('https://service.example/api/app-health'), env), ['app.bundle_unavailable']);
  assert.equal(cancelled, true);
});

test('a healthy bundle response body is cancelled after its headers are checked', async () => {
  let cancelled = false;
  const body = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(1)); }, cancel() { cancelled = true; } });
  const html = '<title>Graphical Forecast Creator</title><div id="root"></div><script src="/assets/app.js"></script>';
  const env = { ASSETS: { fetch: (request) => new URL(request.url).pathname === '/'
    ? Promise.resolve(new Response(html, { headers: { 'content-type': 'text/html' } }))
    : Promise.resolve(new Response(body, { headers: { 'content-type': 'application/javascript' } })) } };
  assert.deepEqual(await inspectAppAssets(new Request('https://service.example/api/app-health'), env), []);
  assert.equal(cancelled, true);
});

test('an HTML response with no body is unavailable', async () => {
  const env = { ASSETS: { fetch: () => Promise.resolve(new Response(null, { headers: { 'content-type': 'text/html' } })) } };
  assert.deepEqual(await inspectAppAssets(new Request('https://service.example/api/app-health'), env), ['app.html_unavailable']);
});

test('an empty streamed HTML response is unavailable', async () => {
  const response = new Response('', { headers: { 'content-type': 'text/html' } });
  const env = { ASSETS: { fetch: () => Promise.resolve(response) } };
  assert.deepEqual(await inspectAppAssets(new Request('https://service.example/api/app-health'), env), ['app.html_unavailable']);
});

test('a failed HTML stream is released and reported unavailable', async () => {
  const response = new Response(new ReadableStream({ start(controller) { controller.error(new Error('stream failed')); } }), {
    headers: { 'content-type': 'text/html' },
  });
  const env = { ASSETS: { fetch: () => Promise.resolve(response) } };
  assert.deepEqual(await inspectAppAssets(new Request('https://service.example/api/app-health'), env), ['app.html_unavailable']);
  assert.equal(response.body.locked, false);
});

test('the shared deadline cancels a stalled HTML body reader', async () => {
  const controller = new AbortController();
  let cancelled = false;
  const body = new ReadableStream({
    pull(stream) { stream.enqueue(new Uint8Array([65])); },
    cancel() { cancelled = true; },
  });
  const reading = readHtmlBodyWithinLimit(new Response(body), 500, controller.signal);
  controller.abort();
  assert.equal(await reading, null);
  assert.equal(cancelled, true);
});

test('a pre-aborted deadline skips HTML body reading', async () => {
  const controller = new AbortController();
  let cancelled = false;
  const response = new Response(new ReadableStream({ cancel() { cancelled = true; } }));
  controller.abort();
  assert.equal(await readHtmlBodyWithinLimit(response, 500, controller.signal), null);
  assert.equal(cancelled, true);
});

test('an oversized streamed HTML body is cancelled before the whole response is buffered', async () => {
  let cancelled = false;
  const body = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(500_001)); }, cancel() { cancelled = true; } });
  const env = { ASSETS: { fetch: () => new Response(body, { headers: { 'content-type': 'text/html' } }) } };
  const failing = await inspectAppAssets(new Request('https://service.example/api/app-health'), env);
  assert.deepEqual(failing, ['app.html_unavailable']);
  assert.equal(cancelled, true);
});

test('an asset inspection exception reports a named app failure', async () => {
  const env = { get ASSETS() { throw new Error('binding unavailable'); } };
  const originalError = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args);
  try {
    assert.deepEqual(await inspectAppAssets(new Request('https://service.example/api/app-health'), env), ['app.check_failed']);
  } finally {
    console.error = originalError;
  }
  assert.deepEqual(logged, [['Health app asset inspection failed', 'Error']]);
});

test('commented-out markers and mount elements do not satisfy the shell check', async () => {
  const html = '<!-- <title>Graphical Forecast Creator</title><div id="root"></div> -->'
    + '<title>Other</title><div id="app"></div><script src="/assets/app.js"></script>';
  const failing = await inspectAppAssets(
    new Request('https://service.example/api/app-health'),
    assetsEnv(html, null),
    { marker: 'graphical forecast creator', rootId: 'root' },
  );
  assert.deepEqual(failing, ['app.html_marker', 'app.root_mount']);
});

test('an unclosed HTML comment hides all following markers and mount elements', async () => {
  const html = '<script src="/assets/app.js"></script><!-- <title>Graphical Forecast Creator</title><div id="root"></div>';
  const failing = await inspectAppAssets(
    new Request('https://service.example/api/app-health'),
    assetsEnv(html, null),
    { marker: 'graphical forecast creator', rootId: 'root' },
  );
  assert.deepEqual(failing, ['app.html_marker', 'app.root_mount']);
});

test('comment openers in quoted attributes and raw-text strings do not hide real shell markup', async () => {
  const html = '<title>Graphical Forecast Creator</title><div title="<!--"></div><div id="root"></div>'
    + '<script src="/assets/app.js"></script><script>const comment = \'<!--\';</script>';
  assert.deepEqual(await inspectAppAssets(
    new Request('https://service.example/api/app-health'),
    assetsEnv(html, null),
    { marker: 'graphical forecast creator', rootId: 'root' },
  ), []);
});

test('abruptly closed HTML comments leave later shell markup visible', async () => {
  const html = '<!--><title>Graphical Forecast Creator</title><div id="root"></div><!--->'
    + '<script src="/assets/app.js"></script>';
  assert.deepEqual(await inspectAppAssets(
    new Request('https://service.example/api/app-health'),
    assetsEnv(html, null),
    { marker: 'graphical forecast creator', rootId: 'root' },
  ), []);
});
