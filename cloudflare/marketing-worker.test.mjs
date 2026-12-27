import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import worker from './marketing-worker.mjs';
import { marketingWorkerFirstPaths } from './marketing-worker-paths.mjs';
import { secureMarketingResponse } from './marketing-worker-response.mjs';

/** Provides valid default bindings for marketing Worker tests. */
const env = (overrides = {}) => ({
  CANONICAL_HOST: 'gfcweather.com', WWW_HOST: 'www.gfcweather.com', APP_ORIGIN: 'https://app.gfcweather.com', PRODUCTION_WORKER_SHARED_SECRET: 'shared-secret',
  ASSETS: { fetch: async () => new Response('site') }, ...overrides,
});

test('redirects legacy application routes on apex and www to app with 308 and query', async () => {
  for (const host of ['gfcweather.com', 'www.gfcweather.com']) {
    for (const path of ['/forecast', '/forecast/x', '/discussion', '/discussion/x', '/monitor', '/monitor/foo', '/verification', '/verification/report', '/cloud', '/cloud/settings', '/account', '/account/settings', '/admin', '/admin/users', '/beta', '/beta/enroll', '/beta-access', '/beta-access/x']) {
      const response = await worker.fetch(new Request(`https://${host}${path}?from=old`), env());
      assert.equal(response.status, 308, `${host}${path}`);
      assert.equal(response.headers.get('location'), `https://app.gfcweather.com${path}?from=old`);
    }
  }
});

test('wrangler sends all marketing routes through the Worker before asset handling', () => {
  const configuration = JSON.parse(readFileSync(new URL('./wrangler.marketing.jsonc', import.meta.url), 'utf8'));
  assert.deepEqual(configuration.assets.run_worker_first, marketingWorkerFirstPaths());
  assert.deepEqual(configuration.assets.run_worker_first, ['/*']);
});

test('does not redirect marketing pricing or updates paths', async () => {
  for (const path of ['/pricing', '/updates']) {
    const response = await worker.fetch(new Request(`https://gfcweather.com${path}`), env());
    assert.equal(await response.text(), 'site');
  }
});

test('redirects the plural /downloads alias to the download page', async () => {
  for (const path of ['/downloads', '/downloads/']) {
    const response = await worker.fetch(new Request(`https://gfcweather.com${path}?from=home`), env());
    assert.equal(response.status, 308, path);
    assert.equal(response.headers.get('location'), 'https://gfcweather.com/download/?from=home');
  }
  const www = await worker.fetch(new Request('https://www.gfcweather.com/downloads?from=home'), env());
  assert.equal(www.status, 308);
  assert.equal(www.headers.get('location'), 'https://gfcweather.com/download/?from=home');
  const download = await worker.fetch(new Request('https://gfcweather.com/download/'), env());
  assert.equal(await download.text(), 'site');
});

test('marketing health checks the deployed page marker and its first-party script', async () => {
  const originalCaches = globalThis.caches;
  delete globalThis.caches;
  try {
    const assets = { fetch: (request) => new URL(request.url).pathname === '/'
      ? new Response('<title>Graphical Forecast Creator</title><script src="/assets/h/site-abc12345.js"></script>', { headers: { 'content-type': 'text/html' } })
      : new Response('window.site = true', { headers: { 'content-type': 'application/javascript' } }) };
    const response = await worker.fetch(new Request('https://gfcweather.com/health'), env({ ASSETS: assets }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
    assert.equal(response.headers.get('cache-control'), 'public, max-age=60');

    const wrongMarker = await worker.fetch(new Request('https://gfcweather.com/health'), env({ ASSETS: { fetch: (request) => new URL(request.url).pathname === '/'
      ? new Response('<title>Weather toolkit</title><script src="/assets/site.js"></script>', { headers: { 'content-type': 'text/html' } })
      : new Response('window.site = true', { headers: { 'content-type': 'application/javascript' } }) } }));
    assert.equal(wrongMarker.status, 503);
    assert.deepEqual(await wrongMarker.json(), { ok: false, failing: ['app.html_marker'] });

    const broken = await worker.fetch(new Request('https://gfcweather.com/health'), env({ ASSETS: { fetch: () => new Response('offline', { status: 503 }) } }));
    assert.equal(broken.status, 503);
    assert.deepEqual(await broken.json(), { ok: false, failing: ['app.html_unavailable'] });
    assert.equal(broken.headers.get('cache-control'), 'public, max-age=5');
  } finally {
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  }
});

test('marketing health returns structured failures when the environment is missing', async () => {
  const response = await worker.fetch(new Request('https://gfcweather.com/health'), {});
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { ok: false, failing: ['app.assets_binding'] });
});

test('marketing health treats HEAD and the trailing-slash alias as the same cached probe', async () => {
  const originalCaches = globalThis.caches;
  const store = new Map();
  globalThis.caches = {
    default: {
      match(key) { return Promise.resolve(store.get(key.url)?.clone() ?? null); },
      put(key, response) { store.set(key.url, response); return Promise.resolve(); },
    },
  };
  let assetReads = 0;
  const assets = { fetch: (request) => {
    assetReads += 1;
    return new URL(request.url).pathname === '/'
      ? new Response('<title>Graphical Forecast Creator</title><script src="/assets/site.js"></script>', { headers: { 'content-type': 'text/html' } })
      : new Response('window.site=true', { headers: { 'content-type': 'application/javascript' } });
  } };
  try {
    const get = await worker.fetch(new Request('https://gfcweather.com/health'), env({ ASSETS: assets }));
    assert.equal(get.status, 200);
    assert.deepEqual(await get.json(), { ok: true });
    const head = await worker.fetch(new Request('https://gfcweather.com/health/', { method: 'HEAD' }), env({ ASSETS: assets }));
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('cache-control'), 'public, max-age=60');
    assert.equal(await head.text(), '');
    assert.equal(assetReads, 2, 'the alias and HEAD request reuse the GET probe');
    const unsupported = await worker.fetch(new Request('https://gfcweather.com/health', { method: 'POST' }), env({ ASSETS: assets }));
    assert.equal(unsupported.status, 405);
    assert.equal(unsupported.headers.get('allow'), 'GET, HEAD');
    assert.equal(assetReads, 2, 'unsupported methods do not run the health probe');
  } finally {
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  }
});

test('returns a no-store 503 when the assets binding rejects', async () => {
  const response = await worker.fetch(new Request('https://gfcweather.com/'), env({ ASSETS: { fetch: () => { throw new Error('offline'); } } }));
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('sends HSTS without includeSubDomains or preload on pages and redirects', async () => {
  for (const requestUrl of ['https://gfcweather.com/', 'http://gfcweather.com/pricing', 'https://www.gfcweather.com/pricing', 'https://gfcweather.com/forecast']) {
    const response = await worker.fetch(new Request(requestUrl), env());
    assert.equal(response.headers.get('strict-transport-security'), 'max-age=31536000', requestUrl);
  }
});

test('rejects malformed marketing host configuration', async () => {
  for (const host of ['gfcweather.com:443', 'user@gfcweather.com', 'gfcweather.com/path', 'https://gfcweather.com']) {
    const response = await worker.fetch(new Request('https://gfcweather.com/'), env({ CANONICAL_HOST: host }));
    assert.equal(response.status, 503, host);
    assert.equal(response.headers.get('cache-control'), 'no-store', host);
  }
});

test('redirects www alias to apex while preserving path and query and clearing port', async () => {
  const request = new Request('https://www.gfcweather.com:8443/pricing?q=1');
  const response = await worker.fetch(request, env());
  assert.equal(response.status, 308);
  assert.equal(response.headers.get('location'), 'https://gfcweather.com/pricing?q=1');
});

test('redirects www static marketing routes to apex before asset handling', async () => {
  let assetFetches = 0;
  const response = await worker.fetch(new Request('https://www.gfcweather.com/pricing?source=smoke'), env({
    ASSETS: { fetch: async () => { assetFetches += 1; return new Response('site'); } },
  }));
  assert.equal(response.status, 308);
  assert.equal(response.headers.get('location'), 'https://gfcweather.com/pricing?source=smoke');
  assert.equal(assetFetches, 0);
});

test('redirects plain HTTP marketing requests to HTTPS before serving content', async () => {
  let assetFetches = 0;
  const assets = { fetch: async () => { assetFetches += 1; return new Response('site'); } };
  const cases = [
    ['http://gfcweather.com/', 'https://gfcweather.com/'],
    ['http://gfcweather.com/pricing/?q=1', 'https://gfcweather.com/pricing/?q=1'],
    ['http://www.gfcweather.com/pricing?q=1', 'https://gfcweather.com/pricing?q=1'],
  ];
  for (const [requestUrl, location] of cases) {
    const response = await worker.fetch(new Request(requestUrl), env({ ASSETS: assets }));
    assert.equal(response.status, 308, requestUrl);
    assert.equal(response.headers.get('location'), location, requestUrl);
  }
  assert.equal(assetFetches, 0);
});

test('leaves non-marketing hosts on HTTP for local Worker development', async () => {
  const response = await worker.fetch(new Request('http://localhost:8787/pricing?q=1'), env());
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'site');
});

test('forwards API method and body through service binding and strips spoofed trusted headers', async () => {
  let forwarded = null;
  const request = new Request('https://gfcweather.com/api/stripe/webhook?x=1', {
    method: 'POST', headers: { authorization: 'Bearer webhook-key', 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.7', 'x-gfc-worker-client-ip': '198.51.100.1', 'x-gfc-worker-secret': 'spoofed' }, body: '{"ok":true}',
  });
  const response = await worker.fetch(request, env({ APP_WORKER: { fetch: async (req) => { forwarded = req; return new Response('proxied', { status: 202 }); } } }));
  assert.equal(forwarded.url, 'https://app.gfcweather.com/api/stripe/webhook?x=1');
  assert.equal(forwarded.method, 'POST');
  assert.equal(forwarded.headers.get('authorization'), 'Bearer webhook-key');
  assert.equal(await forwarded.text(), '{"ok":true}');
  assert.equal(forwarded.headers.get('x-gfc-worker-client-ip'), '203.0.113.7');
  assert.equal(forwarded.headers.get('x-gfc-worker-secret'), 'shared-secret');
  assert.equal(forwarded.headers.get('cf-connecting-ip'), '203.0.113.7');
  assert.equal(response.status, 202);
});

test('strips URL credentials and hash when forwarding API requests', async () => {
  let forwarded = null;
  const request = new Request('https://gfcweather.com/api/health?q=1', { headers: { 'cf-connecting-ip': '203.0.113.7' } });
  Object.defineProperty(request, 'url', { value: 'https://user:secret@gfcweather.com/api/health?q=1#fragment' });
  await worker.fetch(request, env({ APP_WORKER: { fetch: async (req) => { forwarded = req; return new Response('ok'); } } }));
  assert.equal(forwarded.url, 'https://app.gfcweather.com/api/health?q=1');
});

test('rejects explicit APP_ORIGIN ports', async () => {
  const response = await worker.fetch(new Request('https://gfcweather.com/'), env({ APP_ORIGIN: 'https://app.gfcweather.com:8443' }));
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('fails closed without app service binding or assets binding', async () => {
  const api = await worker.fetch(new Request('https://gfcweather.com/api/health'), env());
  assert.equal(api.status, 503);
  assert.equal(api.headers.get('cache-control'), 'no-store');
  const missingAssets = await worker.fetch(new Request('https://gfcweather.com/'), env({ ASSETS: undefined }));
  assert.equal(missingAssets.status, 503);
  const missingOrigin = await worker.fetch(new Request('https://gfcweather.com/'), env({ APP_ORIGIN: undefined }));
  assert.equal(missingOrigin.status, 503);
  assert.equal(missingOrigin.headers.get('cache-control'), 'no-store');
  const missingSecret = await worker.fetch(new Request('https://gfcweather.com/api/health'), env({
    PRODUCTION_WORKER_SHARED_SECRET: undefined,
    APP_WORKER: { fetch: async () => new Response('unexpected') },
  }));
  assert.equal(missingSecret.status, 503);
  assert.equal(missingSecret.headers.get('cache-control'), 'no-store');
  const missingIp = await worker.fetch(new Request('https://gfcweather.com/api/health'), env({
    APP_WORKER: { fetch: async () => new Response('unexpected') },
    PRODUCTION_WORKER_SHARED_SECRET: 'shared-secret',
  }));
  assert.equal(missingIp.status, 503);
  assert.equal(missingIp.headers.get('cache-control'), 'no-store');
});

test('serves the asset 404 and sets marketing security and cache headers', async () => {
  const response = await worker.fetch(new Request('https://gfcweather.com/not-found'), env({ ASSETS: { fetch: async () => new Response('not found', { status: 404 }) } }));
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('cache-control'), 'public, max-age=300');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.doesNotMatch(response.headers.get('content-security-policy'), /unpkg/i);
  assert.match(response.headers.get('content-security-policy'), /script-src 'self'(;|$)/);
  assert.match(response.headers.get('content-security-policy'), /style-src 'self' 'unsafe-inline'/);
  assert.ok(response.headers.get('content-security-policy').includes("connect-src 'self' https://tiles.openfreemap.org https://telemetry.gfcweather.com https://api.github.com"));
  assert.match(response.headers.get('content-security-policy'), /worker-src 'self' blob:/);
});

test('hashed assets receive immutable caching', async () => {
  const response = await worker.fetch(new Request('https://gfcweather.com/assets/site-Abcdef012345.js'), env());
  assert.equal(response.headers.get('cache-control'), 'public, max-age=31536000, immutable');
});

test('marketing response handles null-body statuses and invalid status text', async () => {
  const response = secureMarketingResponse({
    status: 204,
    statusText: 'invalid\rstatus',
    headers: new Headers(),
    body: new ReadableStream(),
  }, new URL('https://gfcweather.com/'));
  assert.equal(response.status, 204);
  assert.equal(response.body, null);
  assert.equal(response.statusText, '');
});
