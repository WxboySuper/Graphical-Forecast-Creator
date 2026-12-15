import assert from 'node:assert/strict';
import test from 'node:test';
import { d1ProbeHealth, edgeCachedHealth, healthJson, inspectAppAssets } from './health-checks.mjs';

test('health cache ignores query parameters', async () => {
  const originalCaches = globalThis.caches;
  let cachedResponse = null;
  let checkCount = 0;
  const cacheKeys = [];
  globalThis.caches = {
    default: {
      match(key) {
        cacheKeys.push(new URL(key.url).search);
        return Promise.resolve(cachedResponse?.clone());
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

test('every referenced first-party bundle must load, not only the first', async () => {
  const html = '<title>Graphical Forecast Creator</title><div id="root"></div>'
    + '<script src="/assets/first.js"></script><script src="/assets/second.js"></script>';
  /** Builds an assets env whose second bundle loads only when `secondOk` is set. */
  const envWith = (secondOk) => ({
    ASSETS: {
      fetch: (request) => {
        const { pathname } = new URL(request.url);
        if (pathname === '/') return Promise.resolve(new Response(html, { headers: { 'content-type': 'text/html' } }));
        if (pathname === '/assets/second.js' && !secondOk) return Promise.resolve(new Response('missing', { status: 404 }));
        return Promise.resolve(new Response('window.app = true', { headers: { 'content-type': 'application/javascript' } }));
      },
    },
  });
  const request = new Request('https://service.example/api/app-health');
  assert.deepEqual(await inspectAppAssets(request, envWith(true)), []);
  assert.deepEqual(await inspectAppAssets(request, envWith(false)), ['app.bundle_unavailable']);
});

test('a broken module-preload bundle fails health even when the entry script loads', async () => {
  const html = '<title>Graphical Forecast Creator</title><div id="root"></div>'
    + '<script type="module" src="/assets/index.js"></script>'
    + '<link rel="modulepreload" crossorigin href="/assets/vendor.js">';
  const envWith = (vendorOk) => ({
    ASSETS: {
      fetch: (request) => {
        const { pathname } = new URL(request.url);
        if (pathname === '/') return Promise.resolve(new Response(html, { headers: { 'content-type': 'text/html' } }));
        if (pathname === '/assets/vendor.js' && !vendorOk) return Promise.resolve(new Response('missing', { status: 404 }));
        return Promise.resolve(new Response('window.app = true', { headers: { 'content-type': 'application/javascript' } }));
      },
    },
  });
  const request = new Request('https://service.example/api/app-health');
  assert.deepEqual(await inspectAppAssets(request, envWith(true)), []);
  assert.deepEqual(await inspectAppAssets(request, envWith(false)), ['app.bundle_unavailable']);
});

test('health response cache lifetimes fall back safely for invalid values', () => {
  assert.equal(healthJson(true).headers.get('Cache-Control'), 'public, max-age=60');
  assert.equal(healthJson(false, ['example']).headers.get('Cache-Control'), 'public, max-age=5');
  assert.equal(healthJson(true, [], Number.NaN).headers.get('Cache-Control'), 'public, max-age=60');
  assert.equal(healthJson(true, [], -10).headers.get('Cache-Control'), 'public, max-age=60');
  assert.equal(healthJson(false, ['example'], 30).headers.get('Cache-Control'), 'public, max-age=30');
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
