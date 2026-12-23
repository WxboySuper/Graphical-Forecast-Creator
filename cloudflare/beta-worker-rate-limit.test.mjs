import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  IP_RATE_LIMITED_ROUTES, RATE_LIMIT_BINDINGS, RATE_LIMIT_PERIOD_SECONDS, isRateLimited, rateLimitedResponse, routeRateLimitResponse,
} from './beta-worker-rate-limit.mjs';
import { parseJsonc } from './jsonc-test-helper.mjs';

const recordingLimiter = (keys, success) => ({
  limit: async ({ key }) => {
    keys.push(key);
    return { success };
  },
});

const ipRequest = (method, path, ip = '203.0.113.7') => new Request(`https://beta.gfcweather.com${path}`, {
  method, headers: { 'cf-connecting-ip': ip },
});

test('every VPS-limited route maps to its per-IP binding, TSTM reads sharing one', () => {
  assert.deepEqual(Object.keys(IP_RATE_LIMITED_ROUTES).sort(), [
    'GET /api/admin/metrics',
    'GET /api/capabilities/status',
    'GET /api/tstm/latest',
    'GET /api/tstm/status',
    'HEAD /api/tstm/latest',
    'HEAD /api/tstm/status',
    'POST /api/billing/portal',
    'POST /api/billing/webhook',
    'POST /api/metrics/event',
  ]);
  assert.equal(IP_RATE_LIMITED_ROUTES['POST /api/billing/portal'].binding, RATE_LIMIT_BINDINGS.billingPortal);
  assert.equal(IP_RATE_LIMITED_ROUTES['GET /api/admin/metrics'].binding, RATE_LIMIT_BINDINGS.adminMetrics);
  assert.equal(IP_RATE_LIMITED_ROUTES['POST /api/metrics/event'].binding, RATE_LIMIT_BINDINGS.metricsEvent);
  assert.equal(IP_RATE_LIMITED_ROUTES['GET /api/capabilities/status'].binding, RATE_LIMIT_BINDINGS.capabilitiesStatus);
  assert.equal(IP_RATE_LIMITED_ROUTES['POST /api/billing/webhook'].binding, RATE_LIMIT_BINDINGS.billingWebhook);
  assert.equal(IP_RATE_LIMITED_ROUTES['GET /api/tstm/latest'].binding, RATE_LIMIT_BINDINGS.tstmRead);
  assert.equal(IP_RATE_LIMITED_ROUTES['GET /api/tstm/status'].binding, RATE_LIMIT_BINDINGS.tstmRead);
  assert.equal(IP_RATE_LIMITED_ROUTES['HEAD /api/tstm/latest'].binding, RATE_LIMIT_BINDINGS.tstmRead);
  assert.equal(IP_RATE_LIMITED_ROUTES['HEAD /api/tstm/status'].binding, RATE_LIMIT_BINDINGS.tstmRead);
});

test('a refused VPS-limited route answers 429 with Retry-After and is keyed by the client IP', async () => {
  const keys = [];
  const env = { [RATE_LIMIT_BINDINGS.metricsEvent]: recordingLimiter(keys, false) };
  const response = await routeRateLimitResponse(ipRequest('POST', '/api/metrics/event'), env, '/api/metrics/event');
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('Retry-After'), '60');
  assert.deepEqual(keys, ['203.0.113.7']);
});

test('an allowed VPS-limited route returns no response so the handler runs', async () => {
  const keys = [];
  const env = { [RATE_LIMIT_BINDINGS.tstmRead]: recordingLimiter(keys, true) };
  assert.equal(await routeRateLimitResponse(ipRequest('GET', '/api/tstm/latest'), env, '/api/tstm/latest'), null);
  assert.deepEqual(keys, ['203.0.113.7']);
});

test('routes the VPS does not limit, and other HTTP methods on limited paths, never reach a limiter', async () => {
  const keys = [];
  const env = Object.fromEntries(Object.values(RATE_LIMIT_BINDINGS).map((name) => [name, recordingLimiter(keys, false)]));
  assert.equal(await routeRateLimitResponse(ipRequest('GET', '/api/billing/portal'), env, '/api/billing/portal'), null);
  assert.equal(await routeRateLimitResponse(ipRequest('POST', '/api/me/bootstrap'), env, '/api/me/bootstrap'), null);
  assert.equal(await routeRateLimitResponse(ipRequest('GET', '/api/metrics/event'), env, '/api/metrics/event'), null);
  assert.deepEqual(keys, []);
});

test('a missing per-IP binding on a limited route allows the request', async (t) => {
  t.mock.method(console, 'warn', () => {});
  assert.equal(await routeRateLimitResponse(ipRequest('POST', '/api/billing/webhook'), {}, '/api/billing/webhook'), null);
});

test('a missing rate limit binding allows the request and says so in the logs', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  assert.equal(await isRateLimited({}, 'SENTRY_TUNNEL_RATE_LIMIT', 'key'), false);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], /SENTRY_TUNNEL_RATE_LIMIT/);
});

test('isRateLimited reports true only when the binding refuses the key, and passes that key to it', async () => {
  const keys = [];
  const env = { SENTRY_TUNNEL_RATE_LIMIT: recordingLimiter(keys, false) };
  assert.equal(await isRateLimited(env, 'SENTRY_TUNNEL_RATE_LIMIT', '203.0.113.7'), true);
  assert.deepEqual(keys, ['203.0.113.7']);
});

test('isRateLimited reports false and logs nothing when the binding allows the key', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const keys = [];
  const env = { SENTRY_TUNNEL_RATE_LIMIT: recordingLimiter(keys, true) };
  assert.equal(await isRateLimited(env, 'SENTRY_TUNNEL_RATE_LIMIT', 'key-a'), false);
  assert.deepEqual(keys, ['key-a']);
  assert.equal(warn.mock.callCount(), 0);
});

test('isRateLimited reports false and logs the error name when the binding throws, so an outage allows the request', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const env = { SENTRY_TUNNEL_RATE_LIMIT: { limit: async () => { throw new RangeError('offline'); } } };
  assert.equal(await isRateLimited(env, 'SENTRY_TUNNEL_RATE_LIMIT', 'key'), false);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], /SENTRY_TUNNEL_RATE_LIMIT unavailable/);
  assert.equal(warn.mock.calls[0].arguments[1], 'RangeError');
});

test('the 429 Retry-After comes from RATE_LIMIT_PERIOD_SECONDS', () => {
  assert.equal(rateLimitedResponse('slow down').headers.get('Retry-After'), String(RATE_LIMIT_PERIOD_SECONDS));
});

test('RATE_LIMIT_PERIOD_SECONDS matches the period of every Clerk+D1 rate limit binding in wrangler config', async () => {
  for (const file of ['./wrangler.beta.clerk-d1.jsonc', './wrangler.production.clerk-d1.jsonc']) {
    const config = parseJsonc(await readFile(new URL(file, import.meta.url), 'utf8'));
    assert.ok(config.ratelimits.length > 0, `${file} declares rate limits`);
    for (const entry of config.ratelimits) {
      assert.equal(entry.simple.period, RATE_LIMIT_PERIOD_SECONDS, `${file} ${entry.name} period must match Retry-After`);
    }
  }
});

test('HEAD on a TSTM read route draws on the same read budget as GET', async () => {
  const keys = [];
  const env = { [RATE_LIMIT_BINDINGS.tstmRead]: recordingLimiter(keys, false) };
  for (const path of ['/api/tstm/latest', '/api/tstm/status']) {
    const response = await routeRateLimitResponse(ipRequest('HEAD', path), env, path);
    assert.equal(response?.status, 429, `HEAD ${path} must be refused once the read budget is spent`);
  }
  assert.deepEqual(keys, ['203.0.113.7', '203.0.113.7']);
});
