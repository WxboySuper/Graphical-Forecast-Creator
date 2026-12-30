import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import worker from './site-worker.mjs';
import { getTrustedClientIp, WORKER_CLIENT_IP_HEADER, WORKER_SECRET_HEADER } from './site-worker-client-ip.mjs';
import { parseJsonc } from './jsonc-test-helper.mjs';

const apiRequest = (path = '/api/capabilities/status', options = {}) =>
  new Request(`https://gfcweather.com/api${path.startsWith('/api') ? path.slice(4) : path}`, options);

const noAssetsForApi = { fetch: () => assert.fail('API paths must not fall through to assets') };

test('serves application paths from the SPA asset binding on the canonical host', async () => {
  const request = new Request('https://gfcweather.com/forecast/workspace');
  const expected = new Response('app shell');
  let assetRequest;
  const response = await worker.fetch(request, {
    ASSETS: { fetch: async (forwardedRequest) => { assetRequest = forwardedRequest; return expected; } },
  });
  assert.equal(response, expected);
  assert.equal(assetRequest, request);
});

test('production app health checks the app shell and its deployed JavaScript bundle', async () => {
  const originalCaches = globalThis.caches;
  delete globalThis.caches;
  try {
    const assets = { fetch: (request) => new URL(request.url).pathname === '/'
      ? new Response('<title>Graphical Forecast Creator</title><div id="root"></div><script type="module" src="/assets/index-abc12345.js"></script>', { headers: { 'content-type': 'text/html' } })
      : new Response('window.app = true', { headers: { 'content-type': 'application/javascript' } }) };
    const healthy = await worker.fetch(new Request('https://app.gfcweather.com/api/app-health'), { ASSETS: assets });
    assert.equal(healthy.status, 200);
    assert.deepEqual(await healthy.json(), { ok: true });
    assert.equal(healthy.headers.get('cache-control'), 'public, max-age=60');

    const broken = await worker.fetch(new Request('https://app.gfcweather.com/api/app-health'), { ASSETS: { fetch: () => new Response('offline', { status: 503 }) } });
    assert.equal(broken.status, 503);
    assert.deepEqual(await broken.json(), { ok: false, failing: ['app.html_unavailable'] });
    assert.equal(broken.headers.get('cache-control'), 'public, max-age=5');
  } finally {
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  }
});

test('production API health probes the origin without client credentials or a query string', async () => {
  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  delete globalThis.caches;
  let proxiedRequest = null;
  globalThis.fetch = (forwardedRequest) => { proxiedRequest = forwardedRequest; return Promise.resolve(Response.json({ ok: true })); };
  try {
    const response = await worker.fetch(new Request('https://app.gfcweather.com/api/health?noise=1', {
      headers: { authorization: 'Bearer client-token', cookie: 'session=example' },
    }), { API_ORIGIN: 'https://api.example.test', ASSETS: noAssetsForApi });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
    assert.equal(proxiedRequest.url, 'https://api.example.test/api/health');
    assert.equal(proxiedRequest.method, 'GET');
    assert.equal(proxiedRequest.headers.get('authorization'), null);
    assert.equal(proxiedRequest.headers.get('cookie'), null);
    assert.ok(proxiedRequest.signal instanceof AbortSignal);
    assert.equal(proxiedRequest.signal.aborted, false);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  }
});

test('production API health returns a named failure when the origin probe times out', async () => {
  const originalFetch = globalThis.fetch;
  const originalTimeout = AbortSignal.timeout;
  const originalCaches = globalThis.caches;
  const controller = new AbortController();
  let signalForwarded;
  const forwardedSignal = new Promise((resolve) => { signalForwarded = resolve; });
  let timeoutMs;
  delete globalThis.caches;
  AbortSignal.timeout = (milliseconds) => {
    timeoutMs = milliseconds;
    return controller.signal;
  };
  globalThis.fetch = (request) => new Promise((resolve, reject) => {
    request.signal.addEventListener('abort', () => reject(request.signal.reason), { once: true });
    signalForwarded(request.signal);
  });
  try {
    const pendingResponse = worker.fetch(apiRequest('/health'), {
      API_ORIGIN: 'https://api.example.test',
      ASSETS: noAssetsForApi,
    });
    let signalWaitTimer;
    let originSignal;
    try {
      originSignal = await Promise.race([
        forwardedSignal,
        pendingResponse.then(() => { throw new Error('health response completed before the origin fetch'); }),
        new Promise((_, reject) => {
          signalWaitTimer = setTimeout(() => reject(new Error('origin fetch was not called within 1 second')), 1000);
        }),
      ]);
    } finally {
      clearTimeout(signalWaitTimer);
    }
    controller.abort(new DOMException('The operation timed out', 'TimeoutError'));
    assert.equal(timeoutMs, 5000);
    assert.equal(originSignal.aborted, true);
    const response = await pendingResponse;
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { ok: false, failing: ['production.api'] });
  } finally {
    controller.abort(new DOMException('The operation timed out', 'TimeoutError'));
    AbortSignal.timeout = originalTimeout;
    globalThis.fetch = originalFetch;
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  }
});

test('production API health shares cache and origin probe across trailing-slash aliases', async () => {
  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  const store = new Map();
  let probes = 0;
  globalThis.caches = {
    default: {
      match(key) { return Promise.resolve(store.get(key.url)?.clone() ?? null); },
      put(key, response) { store.set(key.url, response); return Promise.resolve(); },
    },
  };
  globalThis.fetch = (request) => { probes += 1; assert.equal(request.url, 'https://api.example.test/api/health'); return Promise.resolve(Response.json({ ok: true })); };
  try {
    const first = await worker.fetch(new Request('https://app.gfcweather.com/api/health/?noise=1'), { API_ORIGIN: 'https://api.example.test', ASSETS: noAssetsForApi });
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('cache-control'), 'public, max-age=60');
    const second = await worker.fetch(new Request('https://app.gfcweather.com/api/health?other=2'), { API_ORIGIN: 'https://api.example.test', ASSETS: noAssetsForApi });
    assert.equal(second.status, 200);
    assert.deepEqual(await second.json(), { ok: true });
    assert.equal(probes, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  }
});

test('health paths reject unsupported methods without proxying or reading assets', async () => {
  const originalFetch = globalThis.fetch;
  let proxied = false;
  globalThis.fetch = () => { proxied = true; return Promise.resolve(new Response('unexpected')); };
  const noAssets = { fetch: () => assert.fail('health methods must not fall through to assets') };
  try {
    for (const path of ['/api/health', '/api/app-health']) {
      for (const method of ['POST', 'PUT']) {
        const response = await worker.fetch(new Request(`https://app.gfcweather.com${path}`, { method }), {
          API_ORIGIN: 'https://api.example.test',
          ASSETS: noAssets,
        });
        assert.equal(response.status, 405, `${method} ${path}`);
        assert.equal(response.headers.get('allow'), 'GET, HEAD');
        assert.equal(response.headers.get('cache-control'), 'no-store');
      }
    }
    assert.equal(proxied, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('HEAD health requests return GET status and headers without a body', async () => {
  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  delete globalThis.caches;
  globalThis.fetch = () => Promise.resolve(Response.json({ ok: true }));
  const assets = { fetch: (request) => new URL(request.url).pathname === '/'
    ? new Response('<title>Graphical Forecast Creator</title><div id="root"></div><script src="/assets/app.js"></script>', { headers: { 'content-type': 'text/html' } })
    : new Response('window.app=true', { headers: { 'content-type': 'application/javascript' } }) };
  try {
    for (const path of ['/api/health/', '/api/app-health/']) {
      const response = await worker.fetch(new Request(`https://app.gfcweather.com${path}`, { method: 'HEAD' }), {
        API_ORIGIN: 'https://api.example.test',
        ASSETS: assets,
      });
      assert.equal(response.status, 200, path);
      assert.equal(response.headers.get('cache-control'), 'public, max-age=60', path);
      assert.equal(await response.text(), '', path);
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  }
});

test('the static asset binding response keeps configured security headers', async () => {
  const headers = new Headers({
    'Strict-Transport-Security': 'max-age=31536000',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'",
    'Cache-Control': 'public, max-age=31536000, immutable',
  });
  const response = await worker.fetch(new Request('https://gfcweather.com/assets/app.js'), {
    ASSETS: { fetch: async () => new Response('bundle', { headers }) },
  });
  assert.equal(response.headers.get('strict-transport-security'), 'max-age=31536000');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(response.headers.get('cache-control'), /immutable/);
});

test('static header rules cover CSP and avoid caching runtime release markers', () => {
  const headers = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  assert.match(headers, /Content-Security-Policy:.*frame-ancestors 'none'/);
  assert.match(headers, /\/assets\/\*[\s\S]*Cache-Control: public, max-age=31536000, immutable/);
  // Clerk (beta sign-in) loads its script and API from its own subdomain and uses Turnstile and a blob worker.
  const cspLine = headers.match(/Content-Security-Policy: (.*)/);
  assert.ok(cspLine, 'public/_headers must declare a Content-Security-Policy');
  const directive = (name) => cspLine[1].split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name} `)) ?? '';
  const expected = {
    'script-src': ['https://clerk.gfcweather.com', 'https://challenges.cloudflare.com', 'https://accounts.google.com', 'https://*.protect.clerk.com'],
    // Clerk Protect probes its client host on several ports and may use a WebSocket.
    'connect-src': ['https://clerk.gfcweather.com', 'https://*.protect.clerk.com:*', 'wss://*.protect.clerk.com:*'],
    'frame-src': ['https://challenges.cloudflare.com', 'https://*.protect.clerk.com'],
    'img-src': ['https://img.clerk.com', 'https://tile.openstreetmap.org'],
    'style-src': ['https://accounts.google.com'],
    'worker-src': ["'self'", 'blob:'],
  };
  for (const [name, sources] of Object.entries(expected)) {
    const allowed = directive(name).split(/\s+/);
    for (const source of sources) assert.ok(allowed.includes(source), `${name} should allow ${source}`);
  }
  assert.match(headers, /\/share\/\*\s+X-Robots-Tag: noindex, nofollow/);
  assert.match(headers, /\/version\.json\s+Cache-Control: no-store/);
  assert.match(headers, /\/alert-banner\.json\s+Cache-Control: no-store/);
  const nginx = readFileSync(new URL('../server/nginx-legacy-redirect.conf', import.meta.url), 'utf8');
  assert.match(nginx, /return 308 https:\/\/app\.gfcweather\.com\$request_uri;/);
  const productionConfig = parseJsonc(readFileSync(new URL('./wrangler.production.jsonc', import.meta.url), 'utf8'));
  assert.ok(productionConfig.assets.run_worker_first.includes('/assets'));
  assert.ok(productionConfig.assets.run_worker_first.includes('/assets/*'));
});

test('a missing app asset never receives the SPA HTML fallback', async () => {
  const response = await worker.fetch(new Request('https://app.gfcweather.com/assets/ForecastGradeDashboard-old.css'), {
    ASSETS: { fetch: () => Promise.resolve(new Response('<!doctype html><html></html>', { headers: { 'content-type': 'text/html' } })) },
  });
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('the exact assets mount never receives the SPA HTML fallback', async () => {
  const response = await worker.fetch(new Request('https://app.gfcweather.com/assets'), {
    ASSETS: { fetch: () => Promise.resolve(new Response('<!doctype html><html></html>', { headers: { 'content-type': 'text/html' } })) },
  });
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('non-2xx HTML responses under the assets mount keep status and body but never inherit the immutable cache header', async () => {
  for (const status of [301, 403, 404, 500, 503]) {
    const upstream = new Response(`<html><body>error ${status}</body></html>`, {
      status,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'x-asset-error': String(status),
        'cache-control': 'public, max-age=31536000, immutable',
      },
    });
    const response = await worker.fetch(new Request('https://app.gfcweather.com/assets/app.js'), {
      ASSETS: { fetch: () => Promise.resolve(upstream) },
    });
    assert.equal(response.status, status, String(status));
    assert.equal(response.headers.get('x-asset-error'), String(status));
    assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(response.headers.get('cache-control'), 'no-store', String(status));
    assert.equal(await response.text(), `<html><body>error ${status}</body></html>`, String(status));
  }
});

test('a successful HTML response under the assets mount becomes the uncached 404', async () => {
  const response = await worker.fetch(new Request('https://app.gfcweather.com/assets/missing.js'), {
    ASSETS: { fetch: () => Promise.resolve(new Response('<!doctype html><html></html>', { status: 201, headers: { 'content-type': 'text/html' } })) },
  });
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('the missing-asset 404 keeps asset security headers and cancels the dropped body', async () => {
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('<!doctype html><html></html>')); },
    cancel() { cancelled = true; },
  });
  const response = await worker.fetch(new Request('https://app.gfcweather.com/assets/missing.js'), {
    ASSETS: {
      fetch: () => Promise.resolve(new Response(body, {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'strict-transport-security': 'max-age=31536000',
          'x-content-type-options': 'nosniff',
          'referrer-policy': 'strict-origin-when-cross-origin',
          'permissions-policy': 'camera=(), microphone=(), geolocation=()',
          'content-security-policy': "default-src 'self'; frame-ancestors 'none'",
          'cache-control': 'public, max-age=31536000, immutable',
        },
      })),
    },
  });
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('content-type'), null);
  assert.equal(response.headers.get('strict-transport-security'), 'max-age=31536000');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.equal(response.headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()');
  assert.equal(response.headers.get('content-security-policy'), "default-src 'self'; frame-ancestors 'none'");
  assert.equal(cancelled, true);
});

test('the missing-asset 404 keeps every security header configured in public/_headers', async () => {
  const source = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  const rootBlock = source.split(/\r?\n\r?\n/, 1)[0];
  const configured = [...rootBlock.matchAll(/^\s+([^:]+):\s*(.*)$/gm)]
    .map(([, name, value]) => [name.trim(), value.trim()])
    .filter(([name]) => name.toLowerCase() !== 'cache-control');
  assert.ok(configured.some(([name]) => name === 'Content-Security-Policy'), 'public/_headers must declare security headers');
  const headers = Object.fromEntries(configured);
  const response = await worker.fetch(new Request('https://app.gfcweather.com/assets/missing.js'), {
    ASSETS: {
      fetch: () => Promise.resolve(new Response('<!doctype html><html></html>', {
        headers: { ...headers, 'content-type': 'text/html', 'cache-control': 'public, max-age=31536000, immutable' },
      })),
    },
  });
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  for (const [name, value] of configured) {
    assert.equal(response.headers.get(name), value, `${name} must stay on the synthesized 404`);
  }
});

test('only HTML under the assets mount is turned into a 404', async () => {
  const serve = (path, contentType) => worker.fetch(new Request(`https://app.gfcweather.com${path}`), {
    ASSETS: { fetch: () => Promise.resolve(new Response('body', { headers: { 'content-type': contentType } })) },
  });
  assert.equal((await serve('/forecast', 'text/html')).status, 200);
  assert.equal((await serve('/assets-guide', 'text/html')).status, 200);
  assert.equal((await serve('/assets/app.js', 'application/javascript')).status, 200);
});

test('a failing asset binding answers 503 without caching', async () => {
  const response = await worker.fetch(new Request('https://app.gfcweather.com/assets/app.js'), {
    ASSETS: { fetch: () => Promise.reject(new Error('binding failed')) },
  });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('redirects www to the canonical host with a method-preserving permanent redirect', async () => {
  const request = new Request('https://www.gfcweather.com/api/feedback?mode=full', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message: 'test' }),
  });
  const response = await worker.fetch(request, {
    CANONICAL_HOST: 'gfcweather.com',
    WWW_HOST: 'www.gfcweather.com',
    ASSETS: { fetch: () => assert.fail('Alias requests must redirect before assets') },
  });
  assert.equal(response.status, 308);
  assert.equal(response.headers.get('location'), 'https://gfcweather.com/api/feedback?mode=full');
});

test('fails closed without redirecting when canonical host is missing or malformed', async () => {
  for (const canonicalHost of [undefined, '', 'www.gfcweather.com', 'GFCWEATHER.com:443', 'user@gfcweather.com', 'gfcweather.com/path']) {
    const response = await worker.fetch(new Request('https://www.gfcweather.com/forecast?day=2'), {
      CANONICAL_HOST: canonicalHost,
      WWW_HOST: 'www.gfcweather.com',
      ASSETS: { fetch: () => assert.fail('Misconfigured alias must fail closed') },
    });
    assert.equal(response.status, 503, String(canonicalHost));
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
});

test('proxies API method, path, query, body, response status, and no-store headers', async () => {
  const originalFetch = globalThis.fetch;
  const request = apiRequest('/capabilities/status?detail=full', {
    method: 'POST',
    headers: { authorization: 'Bearer example-token', 'content-type': 'application/json' },
    body: JSON.stringify({ check: true }),
  });
  let proxiedRequest;
  globalThis.fetch = async (forwardedRequest, options) => {
    proxiedRequest = forwardedRequest;
    assert.equal(options.cf.cacheTtl, 0);
    return Response.json({ ok: true }, { status: 201, headers: { 'x-origin': 'production-vps' } });
  };
  try {
    const response = await worker.fetch(request, { API_ORIGIN: 'https://gfc.weatherboysuper.com', ASSETS: noAssetsForApi });
    assert.equal(proxiedRequest.url, 'https://gfc.weatherboysuper.com/api/capabilities/status?detail=full');
    assert.equal(proxiedRequest.method, 'POST');
    assert.equal(proxiedRequest.headers.get('authorization'), 'Bearer example-token');
    assert.deepEqual(await proxiedRequest.json(), { check: true });
    assert.equal(response.status, 201);
    assert.equal(response.headers.get('x-origin'), 'production-vps');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), { ok: true });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('uses the secret paired with the selected API origin and replaces spoofed headers', async () => {
  const originalFetch = globalThis.fetch;
  const request = apiRequest('/test', {
    headers: {
      'cf-connecting-ip': '203.0.113.8',
      'x-gfc-worker-client-ip': '198.51.100.55',
      'x-gfc-worker-secret': 'attacker-value',
    },
  });
  const cases = [
    { API_ORIGIN: 'https://production.example.test', PRODUCTION_WORKER_SHARED_SECRET: 'production-secret', expectedOrigin: 'https://production.example.test/api/test', expectedSecret: 'production-secret' },
  ];
  try {
    for (const env of cases) {
      let proxiedRequest;
      globalThis.fetch = async (forwardedRequest) => { proxiedRequest = forwardedRequest; return new Response('ok'); };
      await worker.fetch(request, { ...env, ASSETS: noAssetsForApi });
      assert.equal(proxiedRequest.url, env.expectedOrigin);
      assert.equal(proxiedRequest.headers.get('x-gfc-worker-client-ip'), '203.0.113.8');
      assert.equal(proxiedRequest.headers.get('x-gfc-worker-secret'), env.expectedSecret);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('accepts the marketing Worker client IP only with the production shared secret', async () => {
  const originalFetch = globalThis.fetch;
  let proxiedRequest;
  globalThis.fetch = async (request) => { proxiedRequest = request; return new Response('ok'); };
  try {
    const request = apiRequest('/test', {
      headers: {
        'cf-connecting-ip': '2a06:98c0:3600::103',
        'x-gfc-worker-client-ip': '203.0.113.18',
        'x-gfc-worker-secret': 'production-secret',
      },
    });
    await worker.fetch(request, {
      API_ORIGIN: 'https://api.example.test',
      PRODUCTION_WORKER_SHARED_SECRET: 'production-secret',
      ASSETS: noAssetsForApi,
    });
    assert.equal(proxiedRequest.headers.get('x-gfc-worker-client-ip'), '203.0.113.18');
    assert.equal(proxiedRequest.headers.get('x-gfc-worker-secret'), 'production-secret');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('strips spoofed worker headers and does not add trusted identity without a secret', async () => {
  const originalFetch = globalThis.fetch;
  const request = apiRequest('/test', {
    headers: {
      'cf-connecting-ip': '203.0.113.8',
      'x-gfc-worker-client-ip': '198.51.100.55',
      'x-gfc-worker-secret': 'attacker-value',
    },
  });
  let proxiedRequest;
  globalThis.fetch = async (forwardedRequest) => { proxiedRequest = forwardedRequest; return new Response('ok'); };
  try {
    await worker.fetch(request, { API_ORIGIN: 'https://gfc.weatherboysuper.com', ASSETS: noAssetsForApi });
    assert.equal(proxiedRequest.headers.has('x-gfc-worker-client-ip'), false);
    assert.equal(proxiedRequest.headers.has('x-gfc-worker-secret'), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('forwards valid IPv4 and IPv6 client addresses and drops invalid or missing ones', async () => {
  const originalFetch = globalThis.fetch;
  const env = {
    API_ORIGIN: 'https://gfc.weatherboysuper.com',
    PRODUCTION_WORKER_SHARED_SECRET: 'configured-secret',
    ASSETS: noAssetsForApi,
  };
  const proxy = async (clientIp) => {
    let proxiedRequest;
    globalThis.fetch = async (forwardedRequest) => { proxiedRequest = forwardedRequest; return new Response('ok'); };
    const headers = clientIp === undefined ? {} : { 'cf-connecting-ip': clientIp };
    await worker.fetch(apiRequest('/test', { headers }), env);
    return proxiedRequest.headers.get('x-gfc-worker-client-ip');
  };
  try {
    assert.equal(await proxy('203.0.113.8'), '203.0.113.8');
    assert.equal(await proxy('2001:db8::1'), '2001:db8::1');
    for (const invalid of [undefined, '...', '::::', 'evil', '1.2.3', '999.999.999.999', 'a'.repeat(60)]) {
      assert.equal(await proxy(invalid), null, String(invalid));
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('all invalid API-origin branches fail closed without caching', async () => {
  for (const origin of [undefined, '', 'not a URL', 'http://api.example.test', 'https://user@api.example.test', 'https://:pass@api.example.test']) {
    const response = await worker.fetch(apiRequest(), { API_ORIGIN: origin, ASSETS: noAssetsForApi });
    assert.equal(response.status, 503, String(origin));
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
});

test('returns an uncached 502 when the API origin cannot be reached', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('network down'); };
  try {
    const response = await worker.fetch(apiRequest(), { API_ORIGIN: 'https://gfc.weatherboysuper.com', ASSETS: noAssetsForApi });
    assert.equal(response.status, 502);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('the alias redirect drops the port from the target', async () => {
  const response = await worker.fetch(new Request('https://www.gfcweather.com:8443/forecast?day=2'), {
    CANONICAL_HOST: 'gfcweather.com',
    WWW_HOST: 'www.gfcweather.com',
    ASSETS: { fetch: () => assert.fail('Alias requests must redirect before assets') },
  });
  assert.equal(response.status, 308);
  assert.equal(response.headers.get('location'), 'https://gfcweather.com/forecast?day=2');
});

test('a missing environment or assets binding fails closed instead of throwing', async () => {
  for (const env of [undefined, {}, { ASSETS: {} }]) {
    const response = await worker.fetch(new Request('https://gfcweather.com/forecast'), env);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
});

test('API requests with no environment fail closed without needing the assets binding', async () => {
  const response = await worker.fetch(apiRequest(), undefined);
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('a beta API origin alone fails closed; only the production origin is read', async () => {
  const response = await worker.fetch(apiRequest(), {
    BETA_API_ORIGIN: 'https://beta-api.example.test',
    ASSETS: noAssetsForApi,
  });
  assert.equal(response.status, 503);
});

test('getTrustedClientIp accepts matching secrets and rejects mismatched, empty, non-string, or missing values', async () => {
  const secret = 'production-shared-secret';

  assert.equal(
    await getTrustedClientIp(new Headers({
      [WORKER_SECRET_HEADER]: secret,
      [WORKER_CLIENT_IP_HEADER]: '203.0.113.18',
    }), secret),
    '203.0.113.18',
  );
  assert.equal(
    await getTrustedClientIp(new Headers({
      [WORKER_SECRET_HEADER]: secret,
      [WORKER_CLIENT_IP_HEADER]: ' 2001:db8::42 ',
    }), secret),
    '2001:db8::42',
  );
  assert.equal(
    await getTrustedClientIp(new Headers({
      [WORKER_SECRET_HEADER]: secret,
    }), secret),
    null,
  );
  assert.equal(
    await getTrustedClientIp(new Headers({
      [WORKER_SECRET_HEADER]: secret,
      [WORKER_CLIENT_IP_HEADER]: 'not-an-ip',
    }), secret),
    null,
  );

  // Differing-length and same-length mismatched secrets.
  for (const wrongSecret of ['short', `${secret}-extra-bytes`, 'production-shared-secreX']) {
    assert.equal(
      await getTrustedClientIp(new Headers({
        [WORKER_SECRET_HEADER]: wrongSecret,
        [WORKER_CLIENT_IP_HEADER]: '203.0.113.18',
      }), secret),
      null,
      `wrong secret: ${wrongSecret}`,
    );
  }

  // Missing or blank secret header.
  assert.equal(
    await getTrustedClientIp(new Headers({
      [WORKER_CLIENT_IP_HEADER]: '203.0.113.18',
    }), secret),
    null,
  );
  for (const blankHeader of ['', '   ']) {
    assert.equal(
      await getTrustedClientIp(new Headers({
        [WORKER_SECRET_HEADER]: blankHeader,
        [WORKER_CLIENT_IP_HEADER]: '203.0.113.18',
      }), secret),
      null,
    );
  }

  // Empty, whitespace-only, or non-string configured secrets fail closed.
  for (const invalidSecret of [undefined, null, '', '   ', 12345, {}]) {
    assert.equal(
      await getTrustedClientIp(new Headers({
        [WORKER_SECRET_HEADER]: typeof invalidSecret === 'string' ? invalidSecret : secret,
        [WORKER_CLIENT_IP_HEADER]: '203.0.113.18',
      }), invalidSecret),
      null,
    );
  }
});

test('a failed non-HTML response under the assets mount is not cached either', async () => {
  const upstream = new Response('boom', {
    status: 500,
    headers: { 'content-type': 'text/plain', 'cache-control': 'public, max-age=31536000, immutable' },
  });
  const response = await worker.fetch(new Request('https://app.gfcweather.com/assets/app.js'), {
    ASSETS: { fetch: () => Promise.resolve(upstream) },
  });
  assert.equal(response.status, 500);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(await response.text(), 'boom');
});

test('a 304 under the assets mount passes through with its cache headers', async () => {
  const upstream = new Response(null, {
    status: 304,
    headers: { 'content-type': 'text/html', 'cache-control': 'public, max-age=31536000, immutable' },
  });
  const response = await worker.fetch(new Request('https://app.gfcweather.com/assets/app.js'), {
    ASSETS: { fetch: () => Promise.resolve(upstream) },
  });
  assert.equal(response.status, 304);
  assert.equal(response.headers.get('cache-control'), 'public, max-age=31536000, immutable');
});
