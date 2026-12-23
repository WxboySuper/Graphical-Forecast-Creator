import assert from 'node:assert/strict';
import test from 'node:test';
import { d1ProbeHealth, edgeCachedHealth, headResponse, healthGetRequest, healthJson, inspectAppAssets } from './health-checks.mjs';

test('canonical health GET requests omit the caller headers', () => {
  const request = new Request('https://service.example/health/?noise=1', {
    headers: { authorization: 'Bearer example', cookie: 'session=example' },
  });
  const canonical = healthGetRequest(request, '/health');
  assert.equal(canonical.url, 'https://service.example/health?noise=1');
  assert.equal(canonical.method, 'GET');
  assert.equal(canonical.headers.get('authorization'), null);
  assert.equal(canonical.headers.get('cookie'), null);
});

test('HEAD conversion cancels the unused response body', async () => {
  let cancelled = false;
  const response = new Response(new ReadableStream({ cancel() { cancelled = true; } }), { status: 503 });
  const head = headResponse(response, 'HEAD');
  assert.equal(head.status, 503);
  assert.equal(head.body, null);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(cancelled, true);
});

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
 * @param {{requests?: string[]}} options Optional request recording for assertions.
 * @returns {object} A Worker env with an `ASSETS` binding for the shell.
 */
const assetsEnv = (html, failingPath, { requests } = {}) => ({
  ASSETS: {
    fetch: (request) => {
      const { pathname } = new URL(request.url);
      requests?.push(pathname);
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

test('stray raw-text end tags do not hide later bundle references', async () => {
  const html = '<title>Graphical Forecast Creator</title><div id="root"></div></script>'
    + '<script src="/assets/app.js"></script>';
  const requests = [];
  assert.deepEqual(await inspectAppAssets(
    new Request('https://service.example/api/app-health'),
    assetsEnv(html, null, { requests }),
  ), []);
  assert.deepEqual(requests, ['/', '/assets/app.js']);
});

test('title markup is masked while title text remains visible', async () => {
  const html = '<title>Graphical Forecast Creator <script src="/assets/ghost.js">x</script></title>'
    + '<div id="root"></div><script src="/assets/app.js"></script>';
  const requests = [];
  assert.deepEqual(await inspectAppAssets(
    new Request('https://service.example/api/app-health'),
    assetsEnv(html, null, { requests }),
  ), []);
  assert.deepEqual(requests, ['/', '/assets/app.js']);
});

test('a broken module-preload bundle fails health even when the entry script loads', async () => {
  const html = '<title>Graphical Forecast Creator</title><div id="root"></div>'
    + '<script type="module" src="/assets/index.js"></script>'
    + '<link rel="modulepreload" crossorigin href="/assets/vendor.js">';
  await assertBundleHealth(html, '/assets/vendor.js');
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

test('custom root ids are matched literally', async () => {
  const html = '<title>Graphical Forecast Creator</title><div id="app.root+"></div><script src="/assets/app.js"></script>';
  assert.deepEqual(await inspectAppAssets(
    new Request('https://service.example/api/app-health'),
    assetsEnv(html, null),
    { marker: 'graphical forecast creator', rootId: 'app.root+' },
  ), []);
});

test('mismatched quote marks and data-src attributes do not satisfy the shell check', async () => {
  const request = new Request('https://service.example/api/app-health');
  const mismatched = '<title>Graphical Forecast Creator</title><div id="root\'></div><script src="/assets/app.js"></script>';
  assert.deepEqual(await inspectAppAssets(request, assetsEnv(mismatched, null), { marker: 'graphical forecast creator', rootId: 'root' }), ['app.root_mount']);
  const dataSrc = '<title>Graphical Forecast Creator</title><div id="root"></div><script data-src="/assets/app.js"></script>';
  assert.deepEqual(await inspectAppAssets(request, assetsEnv(dataSrc, null), { marker: 'graphical forecast creator', rootId: 'root' }), ['app.bundle_missing']);
});

test('quoted attribute values cannot impersonate attributes or truncate tags', async () => {
  const request = new Request('https://service.example/api/app-health');
  const fakeId = '<title>Graphical Forecast Creator</title><div title=" id=root"></div><script src="/assets/app.js"></script>';
  assert.deepEqual(await inspectAppAssets(request, assetsEnv(fakeId, null)), ['app.root_mount']);
  const quotedGreaterThan = '<title>Graphical Forecast Creator</title><div title="a>b" id="root"></div>'
    + '<script data-note="a>b" src="/assets/app.js"></script>';
  assert.deepEqual(await inspectAppAssets(request, assetsEnv(quotedGreaterThan, null)), []);
});

test('attributes remain discoverable without whitespace after quoted values', async () => {
  const html = '<title>Graphical Forecast Creator</title><div title="ignored"id="root"></div>'
    + '<script defer="defer"src="/assets/app.js"></script>';
  assert.deepEqual(await inspectAppAssets(
    new Request('https://service.example/api/app-health'),
    assetsEnv(html, null),
  ), []);
});

test('modulepreload attributes are read after greater-than signs inside quoted values', async () => {
  const html = '<title>Graphical Forecast Creator</title><div id="root"></div>'
    + '<script src="/assets/app.js"></script><link rel="modulepreload" data-note="a>b" href="/assets/vendor.js">';
  await assertBundleHealth(html, '/assets/vendor.js');
});

test('empty modulepreload href is not treated as a root bundle', async () => {
  const html = '<title>Graphical Forecast Creator</title><div id="root"></div><link rel="modulepreload">';
  const failures = await inspectAppAssets(
    new Request('https://service.example/api/app-health'),
    assetsEnv(html, null),
    { assetPrefix: '/' },
  );
  assert.deepEqual(failures, ['app.bundle_missing']);
});

test('an asset inspection exception reports a named app failure', async () => {
  const env = { get ASSETS() { throw new Error('binding unavailable'); } };
  assert.deepEqual(await inspectAppAssets(new Request('https://service.example/api/app-health'), env), ['app.check_failed']);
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

test('all supported HTML comment endings hide commented-out bundles', async () => {
  for (const ending of ['-->', '--!>', '<!-->', '<!--->']) {
    const html = '<title>Graphical Forecast Creator</title><div id="root"></div>'
      + `<script src="/assets/app.js"></script><!-- <script src="/assets/ghost.js"></script>${ending}`;
    const requests = [];
    const env = assetsEnv(html, null, { requests });
    assert.deepEqual(await inspectAppAssets(new Request('https://service.example/api/app-health'), env), [], ending);
    assert.deepEqual(requests, ['/', '/assets/app.js'], ending);
  }
});

test('commented-out bundles are not fetched', async () => {
  const html = '<title>Graphical Forecast Creator</title><div id="root"></div>'
    + '<script src="/assets/app.js"></script><!-- <script src="/assets/ghost.js"></script> -->';
  const requests = [];
  const env = { ASSETS: { fetch: async (request) => {
    const { pathname } = new URL(request.url);
    requests.push(pathname);
    if (pathname === '/') return new Response(html, { headers: { 'content-type': 'text/html' } });
    if (pathname === '/assets/ghost.js') return new Response('missing', { status: 404 });
    return new Response('window.app = true', { headers: { 'content-type': 'application/javascript' } });
  } } };
  assert.deepEqual(await inspectAppAssets(new Request('https://service.example/api/app-health'), env), []);
  assert.deepEqual(requests, ['/', '/assets/app.js']);
});

test('an unclosed comment hides the rest of the document', async () => {
  const html = '<title>Graphical Forecast Creator</title><div id="root"></div><!-- <script src="/assets/ghost.js"></script>';
  assert.deepEqual(await inspectAppAssets(new Request('https://service.example/api/app-health'), assetsEnv(html, null)), ['app.bundle_missing']);
});

test('whitespace and root-document modulepreload references are ignored', async () => {
  const html = '<title>Graphical Forecast Creator</title><div id="root"></div><script src="/assets/app.js"></script>'
    + '<link rel="modulepreload" href="   "><link rel="modulepreload" href="/">';
  const requests = [];
  const env = assetsEnv(html, null, { requests });
  assert.deepEqual(await inspectAppAssets(new Request('https://service.example/api/app-health'), env, { assetPrefix: '/' }), []);
  assert.deepEqual(requests, ['/', '/assets/app.js']);
});

test('HTML reads stop and cancel after the size limit', async () => {
  let cancelled = false;
  const env = { ASSETS: { fetch: async () => new Response(new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(1024 * 1024 + 1)); }, cancel() { cancelled = true; } }), { headers: { 'content-type': 'text/html' } }) } };
  assert.deepEqual(await inspectAppAssets(new Request('https://service.example/api/app-health'), env), ['app.html_unavailable']);
  assert.equal(cancelled, true);
});

test('HTML reader is cancelled when a read rejects', async () => {
  let cancelled = false;
  let released = false;
  const env = { ASSETS: { fetch: async () => ({
    ok: true,
    headers: new Headers({ 'content-type': 'text/html' }),
    body: { getReader: () => ({
      read: async () => { throw new Error('stream failed'); },
      cancel: async () => { cancelled = true; },
      releaseLock: () => { released = true; },
    }) },
  }) } };
  assert.deepEqual(await inspectAppAssets(new Request('https://service.example/api/app-health'), env), ['app.html_unavailable']);
  assert.equal(cancelled, true);
  assert.equal(released, true);
});

test('bundle probes stop at the documented cap', async () => {
  const refs = Array.from({ length: 30 }, (_, i) => `<script src="/assets/${i}.js"></script>`).join('');
  const requests = [];
  const env = assetsEnv(`<title>Graphical Forecast Creator</title><div id="root"></div>${refs}`, null, { requests });
  assert.deepEqual(await inspectAppAssets(new Request('https://service.example/api/app-health'), env), []);
  assert.deepEqual(requests, ['/', ...Array.from({ length: 16 }, (_, i) => `/assets/${i}.js`)]);
});

test('quoted tag attributes do not start raw text elements', async () => {
  const html = '<title>Graphical Forecast Creator</title><div id="root" data-x="<script>"></div>'
    + '<script src="/assets/app.js"></script>';
  const requests = [];
  const env = assetsEnv(html, null, { requests });
  assert.deepEqual(await inspectAppAssets(new Request('https://service.example/api/app-health'), env), []);
  assert.deepEqual(requests, ['/', '/assets/app.js']);
});

test('an unclosed raw text element hides the remaining document', async () => {
  const html = '<title>Graphical Forecast Creator</title><div id="root"></div>'
    + '<script>const text = "</style>";</script><style>body { color: red; }'
    + '<script src="/assets/ghost.js"></script>';
  const requests = [];
  const env = assetsEnv(html, null, { requests });
  assert.deepEqual(await inspectAppAssets(new Request('https://service.example/api/app-health'), env), ['app.bundle_missing']);
  assert.deepEqual(requests, ['/']);
});

test('markup and comment markers in raw text elements are ignored', async () => {
  const html = '<title>Graphical Forecast Creator</title><div id="root"></div>'
    + '<script>"<!--"; "<script src=\'/assets/ghost.js\'>";</script>'
    + '<textarea><div id="fake"></div></textarea><script src="/assets/app.js"></script>';
  const requests = [];
  const env = assetsEnv(html, null, { requests });
  assert.deepEqual(await inspectAppAssets(new Request('https://service.example/api/app-health'), env), []);
  assert.deepEqual(requests, ['/', '/assets/app.js']);
});

test('a mismatched closing tag inside a script does not swallow the real closing tag', async () => {
  const html = `<html><head><title>Graphical Forecast Creator</title></head><body><div id="root"></div><script>"</b>x/"</script><script src="/assets/app.js"></script></body></html>`;
  assert.deepEqual(await inspectAppAssets(new Request('https://example.test/health'), { ASSETS: assetsEnv(html).ASSETS }), []);
});

test('an unmatched quote after "</" inside a script does not hide the rest of the page', async () => {
  const html = `<html><head><title>Graphical Forecast Creator</title></head><body><script>const a = "</";</script><div id="root"></div><script src="/assets/app.js"></script></body></html>`;
  assert.deepEqual(await inspectAppAssets(new Request('https://example.test/health'), { ASSETS: assetsEnv(html).ASSETS }), []);
});
