import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import worker from './marketing-worker.mjs';
import { marketingWorkerFirstPaths } from './marketing-worker-paths.mjs';
import { secureMarketingResponse } from './marketing-worker-response.mjs';

/** Provides valid Worker bindings and permits targeted test overrides. */
const env = (overrides = {}) => ({
  CANONICAL_HOST: 'gfcweather.com', WWW_HOST: 'www.gfcweather.com', APP_ORIGIN: 'https://app.gfcweather.com', PRODUCTION_WORKER_SHARED_SECRET: 'shared-secret',
  ASSETS: { fetch: () => Promise.resolve(new Response('site')) }, ...overrides,
});

test('redirects legacy application routes on apex and www to app with 308 and query', () => {
  const hosts = ['gfcweather.com', 'www.gfcweather.com'];
  const paths = ['/forecast', '/forecast/x', '/discussion', '/discussion/x', '/monitor', '/monitor/foo', '/verification', '/verification/report', '/cloud', '/cloud/settings', '/account', '/account/settings', '/admin', '/admin/users', '/beta', '/beta/enroll', '/beta-access', '/beta-access/x'];
  const routes = hosts.flatMap((host) => paths.map((path) => ({ host, path })));
  return Promise.all(routes.map(({ host, path }) => worker.fetch(new Request(`https://${host}${path}?from=old`), env()).then((response) => {
    assert.equal(response.status, 308, `${host}${path}`);
    assert.equal(response.headers.get('location'), `https://app.gfcweather.com${path}?from=old`);
  })));
});

test('wrangler sends every marketing route through the Worker before asset handling', () => {
  const source = readFileSync(new URL('./wrangler.marketing.jsonc', import.meta.url), 'utf8');
  const json = source.replace(/\/\*[\s\S]*?\*\/|\n\s*\/\/.*$/gm, '');
  const configuration = JSON.parse(json);
  assert.deepEqual(configuration.assets.run_worker_first, marketingWorkerFirstPaths());
  assert.deepEqual(configuration.assets.run_worker_first, ['/*']);
});

test('does not redirect marketing pricing or updates paths', () => {
  return Promise.all(['/pricing', '/updates'].map((path) => worker.fetch(new Request(`https://gfcweather.com${path}`), env()).then((response) => response.text()).then((body) => {
    assert.equal(body, 'site');
  })));
});

test('returns a no-store 503 when the assets binding rejects', () => {
  return worker.fetch(new Request('https://gfcweather.com/'), env({ ASSETS: { fetch: () => Promise.reject(new Error('offline')) } })).then((response) => {
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  });
});

test('rejects malformed marketing host configuration', () => {
  return Promise.all(['gfcweather.com:443', 'user@gfcweather.com', 'gfcweather.com/path', 'https://gfcweather.com'].map((host) => worker.fetch(new Request('https://gfcweather.com/'), env({ CANONICAL_HOST: host })).then((response) => {
    assert.equal(response.status, 503, host);
    assert.equal(response.headers.get('cache-control'), 'no-store', host);
  })));
});

test('redirects www alias to apex while preserving path and query and clearing port', () => {
  const request = new Request('https://www.gfcweather.com:8443/pricing?q=1');
  return worker.fetch(request, env()).then((response) => {
    assert.equal(response.status, 308);
    assert.equal(response.headers.get('location'), 'https://gfcweather.com/pricing?q=1');
  });
});

test('forwards API method and body through service binding and strips spoofed trusted headers', () => {
  let forwarded = null;
  const request = new Request('https://gfcweather.com/api/stripe/webhook?x=1', {
    method: 'POST', headers: { authorization: 'Bearer webhook-key', 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.7', 'x-gfc-worker-client-ip': '198.51.100.1', 'x-gfc-worker-secret': 'spoofed' }, body: '{"ok":true}',
  });
  return worker.fetch(request, env({ APP_WORKER: { fetch: (req) => { forwarded = req; return Promise.resolve(new Response('proxied', { status: 202 })); } } })).then((response) => {
    assert.equal(forwarded.url, 'https://app.gfcweather.com/api/stripe/webhook?x=1');
    assert.equal(forwarded.method, 'POST');
    assert.equal(forwarded.headers.get('authorization'), 'Bearer webhook-key');
    assert.equal(forwarded.headers.get('x-gfc-worker-client-ip'), '203.0.113.7');
    assert.equal(forwarded.headers.get('x-gfc-worker-secret'), 'shared-secret');
    assert.equal(forwarded.headers.get('cf-connecting-ip'), '203.0.113.7');
    assert.equal(response.status, 202);
    return forwarded.text();
  }).then((body) => assert.equal(body, '{"ok":true}'));
});

test('strips URL credentials and hash when forwarding API requests', () => {
  let forwarded = null;
  const request = new Request('https://gfcweather.com/api/health?q=1', { headers: { 'cf-connecting-ip': '203.0.113.7' } });
  Object.defineProperty(request, 'url', { value: 'https://user:secret@gfcweather.com/api/health?q=1#fragment' });
  return worker.fetch(request, env({ APP_WORKER: { fetch: (req) => { forwarded = req; return Promise.resolve(new Response('ok')); } } })).then(() => {
    assert.equal(forwarded.url, 'https://app.gfcweather.com/api/health?q=1');
  });
});

test('rejects explicit APP_ORIGIN ports', () => {
  return worker.fetch(new Request('https://gfcweather.com/'), env({ APP_ORIGIN: 'https://app.gfcweather.com:8443' })).then((response) => {
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  });
});

test('fails closed without app service binding or assets binding', () => {
  return Promise.all([
    worker.fetch(new Request('https://gfcweather.com/api/health'), env()),
    worker.fetch(new Request('https://gfcweather.com/'), env({ ASSETS: undefined })),
    worker.fetch(new Request('https://gfcweather.com/'), env({ APP_ORIGIN: undefined })),
    worker.fetch(new Request('https://gfcweather.com/api/health'), env({
      PRODUCTION_WORKER_SHARED_SECRET: undefined,
      APP_WORKER: { fetch: () => Promise.resolve(new Response('unexpected')) },
    })),
    worker.fetch(new Request('https://gfcweather.com/api/health'), env({
      APP_WORKER: { fetch: () => Promise.resolve(new Response('unexpected')) },
      PRODUCTION_WORKER_SHARED_SECRET: 'shared-secret',
    })),
  ]).then(([api, missingAssets, missingOrigin, missingSecret, missingIp]) => {
  assert.equal(api.status, 503);
  assert.equal(api.headers.get('cache-control'), 'no-store');
  assert.equal(missingAssets.status, 503);
  assert.equal(missingOrigin.status, 503);
  assert.equal(missingOrigin.headers.get('cache-control'), 'no-store');
  assert.equal(missingSecret.status, 503);
  assert.equal(missingSecret.headers.get('cache-control'), 'no-store');
  assert.equal(missingIp.status, 503);
  assert.equal(missingIp.headers.get('cache-control'), 'no-store');
  });
});

test('serves the asset 404 and sets marketing security and cache headers', () => {
  return worker.fetch(new Request('https://gfcweather.com/not-found'), env({ ASSETS: { fetch: () => Promise.resolve(new Response('not found', { status: 404 })) } })).then((response) => {
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('cache-control'), 'public, max-age=300');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.doesNotMatch(response.headers.get('content-security-policy'), /unpkg/i);
    assert.match(response.headers.get('content-security-policy'), /script-src 'self'(;|$)/);
    assert.match(response.headers.get('content-security-policy'), /style-src 'self' 'unsafe-inline'/);
    assert.ok(response.headers.get('content-security-policy').includes("connect-src 'self' https://tiles.openfreemap.org https://telemetry.gfcweather.com"));
    assert.match(response.headers.get('content-security-policy'), /worker-src 'self' blob:/);
  });
});

test('hashed assets receive immutable caching', () => {
  return worker.fetch(new Request('https://gfcweather.com/assets/site-Abcdef012345.js'), env()).then((response) => {
    assert.equal(response.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  });
});

test('marketing response handles null-body statuses and invalid status text', () => {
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
