import assert from 'node:assert/strict';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import worker from './legacy-redirect-worker.mjs';

const PRODUCTION_HOST = 'gfc.weatherboysuper.com';
const BETA_HOST = 'beta-gfc.weatherboysuper.com';

/** Builds a complete legacy host configuration, then applies test overrides. */
const baseEnv = (overrides = {}) => ({
  LEGACY_PRODUCTION_HOST: PRODUCTION_HOST,
  LEGACY_PRODUCTION_TARGET_HOST: 'app.gfcweather.com',
  LEGACY_PRODUCTION_API_ORIGIN: 'https://api-origin.example.test',
  LEGACY_PRODUCTION_WORKER_SHARED_SECRET: 'production-secret',
  LEGACY_BETA_HOST: BETA_HOST,
  LEGACY_BETA_TARGET_HOST: 'beta.gfcweather.com',
  LEGACY_BETA_API_ORIGIN: 'https://beta-api-origin.example.test',
  LEGACY_BETA_WORKER_SHARED_SECRET: 'beta-secret',
  ...overrides,
});

/** Runs a callback with global fetch replaced, restoring the real fetch after. */
const withMockFetch = async (mockFetch, callback) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockFetch;
  try {
    return await callback();
  } finally {
    globalThis.fetch = originalFetch;
  }
};

/** Fails the test when a redirect or error path unexpectedly calls the network. */
const failFetch = async () => assert.fail('fetch must not run for this request');

/** Parse a Wrangler config, dropping the comments and trailing commas JSONC allows. */
const parseJsonc = (source) =>
  JSON.parse(source.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, '$1').replace(/,\s*([}\]])/g, '$1'));

/** Verifies a Stripe-style signature over raw bytes, the way the billing webhook does. */
const signatureValid = (payload, header, secret) => {
  const parts = Object.fromEntries(header.split(',').map((part) => part.split('=')));
  const expected = createHmac('sha256', secret).update(`${parts.t}.${payload}`, 'utf8').digest('hex');
  const supplied = Buffer.from(parts.v1 || '', 'utf8');
  const wanted = Buffer.from(expected, 'utf8');
  return supplied.length === wanted.length && timingSafeEqual(supplied, wanted);
};

test('redirects production pages to the app host with path and query intact', async () => {
  const response = await withMockFetch(failFetch, () =>
    worker.fetch(new Request(`https://${PRODUCTION_HOST}/forecast/workspace?day=2&period=full`), baseEnv()));
  assert.equal(response.status, 308);
  assert.equal(response.headers.get('location'), 'https://app.gfcweather.com/forecast/workspace?day=2&period=full');
  assert.equal(response.headers.get('strict-transport-security'), 'max-age=31536000');
});

test('redirects beta pages to the beta host', async () => {
  const response = await withMockFetch(failFetch, () =>
    worker.fetch(new Request(`https://${BETA_HOST}/discussion/draft-1?mode=edit`), baseEnv()));
  assert.equal(response.status, 308);
  assert.equal(response.headers.get('location'), 'https://beta.gfcweather.com/discussion/draft-1?mode=edit');
});

test('page redirects use 308 so POST submissions keep their method', async () => {
  const response = await withMockFetch(failFetch, () =>
    worker.fetch(new Request(`https://${PRODUCTION_HOST}/account`, { method: 'POST', body: 'ignored-by-redirect' }), baseEnv()));
  assert.equal(response.status, 308);
  assert.equal(response.headers.get('location'), 'https://app.gfcweather.com/account');
});

test('page redirects drop the request port and fragment', async () => {
  const response = await withMockFetch(failFetch, () =>
    worker.fetch(new Request(`https://${PRODUCTION_HOST}:8443/monitor#now`), baseEnv()));
  assert.equal(response.status, 308);
  assert.equal(response.headers.get('location'), 'https://app.gfcweather.com/monitor');
});

test('a loopback dev request uses the Host header to pick the legacy host', async () => {
  const request = new Request('http://127.0.0.1:8787/forecast?day=1', { headers: { host: PRODUCTION_HOST } });
  const response = await withMockFetch(failFetch, () => worker.fetch(request, baseEnv()));
  assert.equal(response.status, 308);
  assert.equal(response.headers.get('location'), 'https://app.gfcweather.com/forecast?day=1');
});

test('unknown hosts fail closed with a 404 and no redirect', async () => {
  const response = await withMockFetch(failFetch, () =>
    worker.fetch(new Request('https://unknown.example.test/forecast'), baseEnv()));
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'This hostname is not served by the legacy redirect.' });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('strict-transport-security'), 'max-age=31536000');
});

test('a missing or invalid target host fails closed with 503 instead of redirecting', async () => {
  for (const target of [undefined, '', 'not a host', PRODUCTION_HOST, 'app.gfcweather.com/path']) {
    const response = await withMockFetch(failFetch, () =>
      worker.fetch(new Request(`https://${PRODUCTION_HOST}/forecast`), baseEnv({ LEGACY_PRODUCTION_TARGET_HOST: target })));
    assert.equal(response.status, 503, String(target));
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
});

test('forwards API method, path, query, headers, and body to the configured origin', async () => {
  let forwarded;
  const response = await withMockFetch(
    async (forwardedRequest) => {
      forwarded = forwardedRequest;
      return Response.json({ ok: true }, { status: 201, headers: { 'x-origin': 'vps-api' } });
    },
    () =>
      worker.fetch(
        new Request(`https://${PRODUCTION_HOST}/api/capabilities/status?detail=full`, {
          method: 'POST',
          headers: { authorization: 'Bearer example-token', 'content-type': 'application/json' },
          body: JSON.stringify({ check: true }),
        }),
        baseEnv(),
      ),
  );
  assert.equal(forwarded.url, 'https://api-origin.example.test/api/capabilities/status?detail=full');
  assert.equal(forwarded.method, 'POST');
  assert.equal(forwarded.headers.get('authorization'), 'Bearer example-token');
  assert.deepEqual(await forwarded.json(), { check: true });
  assert.equal(response.status, 201);
  assert.equal(response.headers.get('x-origin'), 'vps-api');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { ok: true });
});

test('joins a base path on the configured API origin to the request path', async () => {
  let forwardedUrl;
  await withMockFetch(async (forwardedRequest) => { forwardedUrl = forwardedRequest.url; return new Response('ok'); }, () =>
    worker.fetch(new Request(`https://${BETA_HOST}/api/tstm/latest?day=1`), baseEnv({ LEGACY_BETA_API_ORIGIN: 'https://beta-api-origin.example.test/base/' })));
  assert.equal(forwardedUrl, 'https://beta-api-origin.example.test/base/api/tstm/latest?day=1');
});

test('a signed Stripe-style webhook body survives forwarding byte for byte', async () => {
  const secret = 'whsec_test_secret';
  const timestamp = '1700000000';
  const payload = '{"id":  "evt_1", "type":"invoice.paid",  "data" : {"object":{"note":"café ☃"}}}';
  const signature = createHmac('sha256', secret).update(`${timestamp}.${payload}`, 'utf8').digest('hex');
  const header = `t=${timestamp},v1=${signature}`;
  let forwarded;
  await withMockFetch(async (forwardedRequest) => { forwarded = forwardedRequest; return new Response('ok'); }, () =>
    worker.fetch(
      new Request(`https://${PRODUCTION_HOST}/api/billing/webhook`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'stripe-signature': header },
        body: payload,
      }),
      baseEnv(),
    ));
  const forwardedBytes = Buffer.from(await forwarded.arrayBuffer());
  assert.deepEqual(forwardedBytes, Buffer.from(payload, 'utf8'));
  assert.equal(forwarded.headers.get('stripe-signature'), header);
  assert.equal(signatureValid(forwardedBytes.toString('utf8'), forwarded.headers.get('stripe-signature'), secret), true);
});

test('forwards Sentry tunnel POSTs untouched, as the nginx exact location did', async () => {
  const envelope = '{"event_id":"abc","dsn":"https://example@o1.ingest.sentry.io/1"}\n{"type":"event"}\n{"message":"hi"}\n';
  let forwarded;
  await withMockFetch(async (forwardedRequest) => { forwarded = forwardedRequest; return new Response(null, { status: 200 }); }, () =>
    worker.fetch(
      new Request(`https://${PRODUCTION_HOST}/api/sentry-tunnel`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-sentry-envelope' },
        body: envelope,
      }),
      baseEnv(),
    ));
  assert.equal(forwarded.url, 'https://api-origin.example.test/api/sentry-tunnel');
  assert.equal(forwarded.headers.get('content-type'), 'application/x-sentry-envelope');
  assert.equal(await forwarded.text(), envelope);
});

test('gone mode answers 410 JSON for API paths and still redirects pages', async () => {
  const env = baseEnv({ LEGACY_BETA_API_MODE: 'gone' });
  const apiResponse = await withMockFetch(failFetch, () =>
    worker.fetch(new Request(`https://${BETA_HOST}/api/capabilities/status`), env));
  assert.equal(apiResponse.status, 410);
  assert.deepEqual(await apiResponse.json(), { error: 'The API is no longer available on this hostname.' });
  assert.equal(apiResponse.headers.get('cache-control'), 'no-store');
  const pageResponse = await withMockFetch(failFetch, () =>
    worker.fetch(new Request(`https://${BETA_HOST}/forecast`), env));
  assert.equal(pageResponse.status, 308);
  assert.equal(pageResponse.headers.get('location'), 'https://beta.gfcweather.com/forecast');
});

test('forward is the default API mode, and unknown modes fail closed', async () => {
  let forwardedUrl;
  await withMockFetch(async (forwardedRequest) => { forwardedUrl = forwardedRequest.url; return new Response('ok'); }, () =>
    worker.fetch(new Request(`https://${PRODUCTION_HOST}/api` ), baseEnv({ LEGACY_PRODUCTION_API_MODE: undefined })));
  assert.equal(forwardedUrl, 'https://api-origin.example.test/api');
  const badMode = await withMockFetch(failFetch, () =>
    worker.fetch(new Request(`https://${PRODUCTION_HOST}/api/test`), baseEnv({ LEGACY_PRODUCTION_API_MODE: 'redirect' })));
  assert.equal(badMode.status, 503);
});

test('a missing or invalid API origin fails closed with 503', async () => {
  for (const origin of [undefined, '', 'not a URL', 'http://api-origin.example.test', 'https://user@api-origin.example.test', 'https://api-origin.example.test?x=1', 'https://api-origin.example.test#frag']) {
    const response = await withMockFetch(failFetch, () =>
      worker.fetch(new Request(`https://${PRODUCTION_HOST}/api/test`), baseEnv({ LEGACY_PRODUCTION_API_ORIGIN: origin })));
    assert.equal(response.status, 503, String(origin));
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
});

test('plain HTTP is accepted only for a loopback API origin, for local stubs', async () => {
  let forwardedUrl;
  await withMockFetch(async (forwardedRequest) => { forwardedUrl = forwardedRequest.url; return new Response('ok'); }, () =>
    worker.fetch(new Request(`https://${PRODUCTION_HOST}/api/test`), baseEnv({ LEGACY_PRODUCTION_API_ORIGIN: 'http://127.0.0.1:8799' })));
  assert.equal(forwardedUrl, 'http://127.0.0.1:8799/api/test');
});

test('forwarding never loops back into the request hostname or the other legacy hostname', async () => {
  for (const origin of [`https://${PRODUCTION_HOST}`, `https://${BETA_HOST}`, `https://${PRODUCTION_HOST}:8443/base`]) {
    const response = await withMockFetch(failFetch, () =>
      worker.fetch(new Request(`https://${PRODUCTION_HOST}/api/test`), baseEnv({ LEGACY_PRODUCTION_API_ORIGIN: origin })));
    assert.equal(response.status, 503, origin);
  }
  const crossHost = await withMockFetch(failFetch, () =>
    worker.fetch(new Request(`https://${BETA_HOST}/api/test`), baseEnv({ LEGACY_BETA_API_ORIGIN: `https://${PRODUCTION_HOST}` })));
  assert.equal(crossHost.status, 503);
});

test('the hop header breaks a forwarding loop and increments on each pass', async () => {
  const looped = await withMockFetch(failFetch, () =>
    worker.fetch(new Request(`https://${PRODUCTION_HOST}/api/test`, { headers: { 'x-gfc-legacy-hop': '3' } }), baseEnv()));
  assert.equal(looped.status, 508);
  let forwardedHop;
  await withMockFetch(async (forwardedRequest) => { forwardedHop = forwardedRequest.headers.get('x-gfc-legacy-hop'); return new Response('ok'); }, () =>
    worker.fetch(new Request(`https://${PRODUCTION_HOST}/api/test`, { headers: { 'x-gfc-legacy-hop': '1' } }), baseEnv()));
  assert.equal(forwardedHop, '2');
});

test('client IP headers are rebuilt from cf-connecting-ip and spoofed values are dropped', async () => {
  let forwarded;
  await withMockFetch(async (forwardedRequest) => { forwarded = forwardedRequest; return new Response('ok'); }, () =>
    worker.fetch(
      new Request(`https://${PRODUCTION_HOST}/api/test`, {
        headers: {
          'cf-connecting-ip': '203.0.113.8',
          'x-forwarded-for': '198.51.100.55, 192.0.2.1',
          'x-real-ip': '198.51.100.55',
          'x-forwarded-proto': 'http',
          'x-gfc-worker-client-ip': '198.51.100.55',
          'x-gfc-worker-secret': 'attacker-value',
        },
      }),
      baseEnv(),
    ));
  assert.equal(forwarded.headers.get('x-gfc-worker-client-ip'), '203.0.113.8');
  assert.equal(forwarded.headers.get('x-gfc-worker-secret'), 'production-secret');
  assert.equal(forwarded.headers.get('x-forwarded-for'), '203.0.113.8');
  assert.equal(forwarded.headers.get('x-real-ip'), '203.0.113.8');
  assert.equal(forwarded.headers.get('x-forwarded-proto'), 'https');
});

test('without a shared secret no trusted client IP is sent and spoofed forwarding headers are dropped', async () => {
  let forwarded;
  const env = baseEnv({ LEGACY_PRODUCTION_WORKER_SHARED_SECRET: undefined, PRODUCTION_WORKER_SHARED_SECRET: undefined });
  await withMockFetch(async (forwardedRequest) => { forwarded = forwardedRequest; return new Response('ok'); }, () =>
    worker.fetch(
      new Request(`https://${PRODUCTION_HOST}/api/test`, {
        headers: { 'cf-connecting-ip': '203.0.113.8', 'x-forwarded-for': '198.51.100.55', 'x-gfc-worker-secret': 'attacker-value' },
      }),
      env,
    ));
  assert.equal(forwarded.headers.has('x-gfc-worker-client-ip'), false);
  assert.equal(forwarded.headers.has('x-gfc-worker-secret'), false);
  assert.equal(forwarded.headers.has('x-forwarded-for'), false);
  assert.equal(forwarded.headers.get('x-forwarded-proto'), 'https');
});

test('an invalid cf-connecting-ip sends no trusted client IP', async () => {
  let forwarded;
  await withMockFetch(async (forwardedRequest) => { forwarded = forwardedRequest; return new Response('ok'); }, () =>
    worker.fetch(new Request(`https://${PRODUCTION_HOST}/api/test`, { headers: { 'cf-connecting-ip': '999.999.999.999' } }), baseEnv()));
  assert.equal(forwarded.headers.has('x-gfc-worker-client-ip'), false);
  assert.equal(forwarded.headers.has('x-forwarded-for'), false);
});

test('returns an uncached 502 when the API origin cannot be reached', async () => {
  const response = await withMockFetch(async () => { throw new Error('network down'); }, () =>
    worker.fetch(new Request(`https://${PRODUCTION_HOST}/api/test`), baseEnv()));
  assert.equal(response.status, 502);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('a missing environment fails closed instead of throwing', async () => {
  const response = await worker.fetch(new Request(`https://${PRODUCTION_HOST}/forecast`), undefined);
  assert.equal(response.status, 404);
  const apiResponse = await worker.fetch(new Request(`https://${PRODUCTION_HOST}/api/test`), {});
  assert.equal(apiResponse.status, 404);
});

test('the Wrangler config activates no routes and names both legacy hosts', () => {
  const source = readFileSync(new URL('./wrangler.legacy-redirect.jsonc', import.meta.url), 'utf8');
  const config = parseJsonc(source);
  assert.equal(config.main, './legacy-redirect-worker.mjs');
  assert.equal(config.routes, undefined);
  assert.equal(config.workers_dev, true);
  assert.equal(config.vars.LEGACY_PRODUCTION_HOST, PRODUCTION_HOST);
  assert.equal(config.vars.LEGACY_PRODUCTION_TARGET_HOST, 'app.gfcweather.com');
  assert.equal(config.vars.LEGACY_BETA_HOST, BETA_HOST);
  assert.equal(config.vars.LEGACY_BETA_TARGET_HOST, 'beta.gfcweather.com');
  assert.equal(config.vars.LEGACY_PRODUCTION_API_ORIGIN, undefined);
  assert.equal(config.vars.LEGACY_BETA_API_ORIGIN, undefined);
  assert.match(source, /"pattern": "gfc\.weatherboysuper\.com", "custom_domain": true/);
  assert.match(source, /"pattern": "beta-gfc\.weatherboysuper\.com", "custom_domain": true/);
});

test('no workflow deploys the legacy redirect Worker', () => {
  const workflowDir = new URL('../.github/workflows/', import.meta.url);
  for (const entry of readdirSync(workflowDir)) {
    if (!entry.endsWith('.yml') && !entry.endsWith('.yaml')) continue;
    const workflow = readFileSync(new URL(entry, workflowDir), 'utf8');
    assert.doesNotMatch(workflow, /legacy-redirect/, entry);
  }
});
