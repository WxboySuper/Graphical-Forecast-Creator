import assert from 'node:assert/strict';
import test from 'node:test';
import { edgeCachedHealth } from './health-checks.mjs';

test('health cache ignores query parameters', async () => {
  const originalCaches = globalThis.caches;
  let cachedResponse;
  let checkCount = 0;
  const cacheKeys = [];
  globalThis.caches = {
    default: {
      async match(key) {
        cacheKeys.push(new URL(key.url).search);
        return cachedResponse?.clone();
      },
      async put(_key, response) { cachedResponse = response; },
    },
  };
  const check = async () => {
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
