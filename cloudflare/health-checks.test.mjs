import assert from 'node:assert/strict';
import test from 'node:test';
import { edgeCachedHealth, inspectAppAssets } from './health-checks.mjs';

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
