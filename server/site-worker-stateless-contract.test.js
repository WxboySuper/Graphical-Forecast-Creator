'use strict';

/**
 * Contract tests: the same HTTP requests run against the real Express app
 * (configureApp) and the production site Worker stateless handler, comparing
 * status, body and the headers clients can observe. Expected differences are
 * asserted explicitly where they exist (ETag, Cache-Control, DSN parsing).
 * Runs under `npm test --prefix server` so server dependencies are present.
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');

const ENV_KEYS = [
  'SERVER_TARGET', 'SENTRY_ENVIRONMENT', 'TSTM_GENERATION_ENABLED',
  'EMERGENCY_DISABLED_CAPABILITIES', 'STRIPE_SECRET_KEY', 'STRIPE_PRICE_MONTHLY',
  'STRIPE_PRICE_ANNUAL_STANDARD', 'STRIPE_PRICE_ANNUAL_PROMO', 'STRIPE_PROMO_START',
  'STRIPE_PROMO_END', 'APP_BASE_URL', 'FIREBASE_ADMIN_PROJECT_ID',
  'FIREBASE_ADMIN_CLIENT_EMAIL', 'FIREBASE_ADMIN_PRIVATE_KEY',
  'SENTRY_BROWSER_DSN', 'SENTRY_DSN',
];
const DSN = 'https://key@o123.ingest.us.sentry.io/456';
const validEnvelope = `${JSON.stringify({ dsn: DSN })}\n{"type":"event"}\n{}`;
const BILLING_FULL_ENV = {
  STRIPE_SECRET_KEY: 'sk_test_example',
  STRIPE_PRICE_MONTHLY: 'price_monthly_example',
  STRIPE_PRICE_ANNUAL_STANDARD: 'price_annual_example',
  APP_BASE_URL: 'https://app.example.test',
  FIREBASE_ADMIN_PROJECT_ID: 'project-example',
  FIREBASE_ADMIN_CLIENT_EMAIL: 'svc@example.test',
  FIREBASE_ADMIN_PRIVATE_KEY: 'key-example',
};

const realFetch = global.fetch;
const savedEnv = {};
let upstreamCalls = [];
let upstreamStatus = 200;
let upstreamFailure = null; // null | 'throw' | 'abort'
let proxyAttempts = [];
let expressAppFactory = null;
let expressCapabilitiesLimiter = null;
let handleStatelessApiRoute = null;
let resetStatelessRateLimits = null;
let siteWorker = null;
let sharedServer = null;
let sharedPort = null;

global.fetch = async (url, options) => {
  const target = typeof url === 'string' ? url : url.url;
  if (target.includes('.sentry.io')) {
    const body = options?.body;
    upstreamCalls.push({
      url: target,
      method: options?.method,
      contentType: options?.headers?.['Content-Type'],
      bodyText: body ? new TextDecoder().decode(body) : '',
    });
    if (upstreamFailure === 'throw') throw new Error('upstream down');
    if (upstreamFailure === 'abort') {
      const error = new Error('aborted');
      error.name = 'AbortError';
      throw error;
    }
    return new Response(null, { status: upstreamStatus });
  }
  if (target.includes('origin.example.test')) {
    proxyAttempts.push(target);
    return new Response('proxied-bytes', { status: 299, headers: { 'x-proxy-marker': 'yes' } });
  }
  return realFetch(url, options);
};

function setEnv(overrides) {
  for (const key of ENV_KEYS) delete process.env[key];
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) process.env[key] = value;
  }
}

function workerEnv(overrides) {
  return { STATELESS_API_ROUTES_ENABLED: 'true', ...overrides };
}

async function startServer() {
  const app = expressAppFactory();
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
    server.on('error', reject);
  });
}

async function closeServer(server) {
  if (!server) return;
  await new Promise((resolve) => server.close(resolve));
}

async function expressRequest(port, method, path, init = {}) {
  const response = await realFetch(`http://127.0.0.1:${port}${path}`, { method, redirect: 'manual', ...init });
  return { status: response.status, headers: response.headers, text: await response.text() };
}

async function workerRequest(method, path, env, init = {}) {
  resetStatelessRateLimits();
  const request = new Request(`https://app.gfcweather.com${path}`, { method, ...init });
  const response = await handleStatelessApiRoute(request, new URL(request.url), env);
  assert.ok(response, `Worker handler returned null for ${method} ${path}`);
  return { status: response.status, headers: response.headers, text: await response.text() };
}

function resetExpressCapabilitiesLimiter() {
  if (typeof expressCapabilitiesLimiter?.resetKey === 'function') {
    expressCapabilitiesLimiter.resetKey('127.0.0.1');
    expressCapabilitiesLimiter.resetKey('::ffff:127.0.0.1');
  }
}

function headerValue(headers, name) {
  return typeof headers.get === 'function' ? headers.get(name) : headers[name.toLowerCase()] ?? null;
}

/**
 * Asserts the observable contract matches. Documented differences asserted here:
 * Worker JSON has no ETag and always sends Cache-Control no-store (the proxy forced
 * no-store on VPS responses, while bare Express sends no Cache-Control).
 */
function assertParity(label, expressResult, workerResult) {
  assert.equal(workerResult.status, expressResult.status, `${label} status`);
  assert.equal(workerResult.text, expressResult.text, `${label} body`);
  assert.equal(headerValue(workerResult.headers, 'content-type'), headerValue(expressResult.headers, 'content-type'), `${label} content-type`);
  // Main disables X-Powered-By in Express; stable/2.x does not yet. The Worker never sends it.
  assert.ok([null, 'Express'].includes(headerValue(expressResult.headers, 'x-powered-by')), `${label} express x-powered-by`);
  assert.equal(headerValue(workerResult.headers, 'x-powered-by'), null, `${label} worker x-powered-by`);
  assert.equal(headerValue(workerResult.headers, 'cache-control'), 'no-store', `${label} worker cache-control`);
  assert.equal(headerValue(expressResult.headers, 'cache-control'), null, `${label} express cache-control`);
  assert.equal(headerValue(workerResult.headers, 'etag'), null, `${label} worker etag`);
  for (const name of ['ratelimit-limit', 'ratelimit-policy']) {
    assert.equal(headerValue(workerResult.headers, name), headerValue(expressResult.headers, name), `${label} ${name}`);
  }
  const expressRemaining = headerValue(expressResult.headers, 'ratelimit-remaining');
  if (expressRemaining !== null) {
    assert.equal(headerValue(workerResult.headers, 'ratelimit-remaining'), expressRemaining, `${label} ratelimit-remaining`);
    for (const side of [expressResult, workerResult]) {
      const reset = Number(headerValue(side.headers, 'ratelimit-reset'));
      assert.ok(reset >= 58 && reset <= 60, `${label} ratelimit-reset ${reset}`);
    }
  } else {
    assert.equal(headerValue(workerResult.headers, 'ratelimit-remaining'), null, `${label} worker ratelimit-remaining`);
  }
}

describe('site Worker stateless routes contract', { concurrency: false }, () => {
  before(async () => {
    for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
    const express = require('express');
    const { configureApp } = require('./analytics-app');
    ({ CAPABILITY_STATUS_RATE_LIMIT: expressCapabilitiesLimiter } = require('./capabilities'));
    expressAppFactory = () => {
      const app = express();
      configureApp(app, express);
      return app;
    };
    const stateless = await import('../cloudflare/site-worker-stateless.mjs');
    handleStatelessApiRoute = stateless.handleStatelessApiRoute;
    resetStatelessRateLimits = stateless.resetStatelessRateLimits;
    siteWorker = (await import('../cloudflare/site-worker.mjs')).default;
    setEnv({});
    sharedServer = await startServer();
    sharedPort = sharedServer.address().port;
  });

  after(async () => {
    await closeServer(sharedServer);
    sharedServer = null;
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
    global.fetch = realFetch;
  });

  it('capabilities status matches the Express app across the env matrix', async () => {
    const enabled = { TSTM_GENERATION_ENABLED: 'true' };
    const cases = [
      ['production enabled', { SERVER_TARGET: 'production', ...enabled }],
      ['production deployment unset', { SERVER_TARGET: 'production' }],
      ['production emergency', { SERVER_TARGET: 'production', ...enabled, EMERGENCY_DISABLED_CAPABILITIES: 'TSTM_GENERATION_ENABLED' }],
      ['production emergency without deployment switch', { SERVER_TARGET: 'production', EMERGENCY_DISABLED_CAPABILITIES: 'TSTM_GENERATION_ENABLED' }],
      ['beta enabled', { SERVER_TARGET: 'beta', ...enabled }],
      ['staging enabled', { SERVER_TARGET: 'staging', ...enabled }],
      ['local default', {}],
      ['local enabled', { ...enabled }],
      ['malformed emergency sentinel', { SERVER_TARGET: 'production', ...enabled, EMERGENCY_DISABLED_CAPABILITIES: 'true' }],
      ['emergency unknown and known keys', { SERVER_TARGET: 'production', ...enabled, EMERGENCY_DISABLED_CAPABILITIES: ' UNKNOWN_KEY , TSTM_GENERATION_ENABLED ' }],
      ['emergency interior control character', { SERVER_TARGET: 'production', ...enabled, EMERGENCY_DISABLED_CAPABILITIES: 'TSTM\nGENERATION_ENABLED' }],
      ['emergency trailing newline trims', { SERVER_TARGET: 'production', ...enabled, EMERGENCY_DISABLED_CAPABILITIES: 'TSTM_GENERATION_ENABLED\n' }],
      ['sentry environment fallback', { SENTRY_ENVIRONMENT: 'production', ...enabled }],
      ['invalid sentry environment ignored', { SENTRY_ENVIRONMENT: 'bogus', ...enabled }],
      ['empty server target uses sentry fallback', { SERVER_TARGET: '', SENTRY_ENVIRONMENT: 'beta', ...enabled }],
    ];
    for (const [label, env] of cases) {
      setEnv(env);
      resetExpressCapabilitiesLimiter();
      const expressResult = await expressRequest(sharedPort, 'GET', '/api/capabilities/status');
      const workerResult = await workerRequest('GET', '/api/capabilities/status', workerEnv(env));
      assertParity(`capabilities ${label}`, expressResult, workerResult);
    }
  });

  it('capabilities status with an invalid server target answers 500 on both sides', async () => {
    // Main sanitizes thrown route errors to JSON; stable/2.x still serves the Express
    // default HTML error page. Status and rate-limit headers match on both branches.
    setEnv({ SERVER_TARGET: 'bogus' });
    resetExpressCapabilitiesLimiter();
    const expressResult = await expressRequest(sharedPort, 'GET', '/api/capabilities/status');
    assert.equal(expressResult.status, 500);
    assert.ok(
      expressResult.text === '{"error":"Internal server error."}' || expressResult.text.startsWith('<!DOCTYPE html>'),
      `unexpected express invalid-target body: ${expressResult.text.slice(0, 60)}`,
    );
    const workerResult = await workerRequest('GET', '/api/capabilities/status', workerEnv({ SERVER_TARGET: 'bogus' }));
    assert.equal(workerResult.status, 500);
    assert.equal(workerResult.text, '{"error":"Internal server error."}');
    assert.equal(headerValue(workerResult.headers, 'ratelimit-limit'), headerValue(expressResult.headers, 'ratelimit-limit'));
    assert.equal(headerValue(workerResult.headers, 'ratelimit-remaining'), headerValue(expressResult.headers, 'ratelimit-remaining'));
  });

  it('capabilities status routing variants match', async () => {
    setEnv({ SERVER_TARGET: 'production', TSTM_GENERATION_ENABLED: 'true' });
    const variants = [
      ['GET', '/api/capabilities/status/'],
      ['GET', '/API/CAPABILITIES/STATUS'],
      ['GET', '/api/capabilities/status?detail=full'],
    ];
    for (const [method, path] of variants) {
      resetExpressCapabilitiesLimiter();
      const expressResult = await expressRequest(sharedPort, method, path);
      const workerResult = await workerRequest(method, path, workerEnv({ SERVER_TARGET: 'production', TSTM_GENERATION_ENABLED: 'true' }));
      assertParity(`capabilities ${method} ${path}`, expressResult, workerResult);
    }
    resetExpressCapabilitiesLimiter();
    const expressHead = await expressRequest(sharedPort, 'HEAD', '/api/capabilities/status');
    const workerHead = await workerRequest('HEAD', '/api/capabilities/status', workerEnv({ SERVER_TARGET: 'production', TSTM_GENERATION_ENABLED: 'true' }));
    assert.equal(workerHead.status, expressHead.status);
    assert.equal(workerHead.text, '');
    assert.equal(headerValue(workerHead.headers, 'content-length'), headerValue(expressHead.headers, 'content-length'));
    assert.equal(headerValue(workerHead.headers, 'ratelimit-limit'), headerValue(expressHead.headers, 'ratelimit-limit'));
  });

  it('capabilities status 429 matches after 120 requests', async () => {
    setEnv({ SERVER_TARGET: 'production' });
    resetExpressCapabilitiesLimiter();
    let expressLast;
    for (let index = 0; index < 121; index += 1) {
      expressLast = await expressRequest(sharedPort, 'GET', '/api/capabilities/status');
    }
    assert.equal(expressLast.status, 429);

    const env = workerEnv({ SERVER_TARGET: 'production' });
    resetStatelessRateLimits();
    let workerLast;
    let workerLastText = '';
    for (let index = 0; index < 121; index += 1) {
      const request = new Request('https://app.gfcweather.com/api/capabilities/status');
      workerLast = await handleStatelessApiRoute(request, new URL(request.url), env);
      workerLastText = await workerLast.text();
    }
    assert.equal(workerLast.status, 429);
    assert.equal(workerLastText, expressLast.text);
    assert.equal(headerValue(workerLast.headers, 'content-type'), headerValue(expressLast.headers, 'content-type'));
    assert.equal(headerValue(workerLast.headers, 'ratelimit-limit'), '120');
    assert.equal(headerValue(workerLast.headers, 'retry-after') !== null, true);
    const retryAfter = Number(headerValue(workerLast.headers, 'retry-after'));
    assert.ok(retryAfter >= 55 && retryAfter <= 60, `retry-after ${retryAfter}`);
  });

  it('billing config matches the Express app across the env matrix', async () => {
    const without = (key) => {
      const env = { ...BILLING_FULL_ENV };
      delete env[key];
      return env;
    };
    const promo = {
      ...BILLING_FULL_ENV,
      STRIPE_PRICE_ANNUAL_PROMO: 'price_promo_example',
      STRIPE_PROMO_START: '2020-01-01T00:00:00Z',
      STRIPE_PROMO_END: '2099-01-01T00:00:00Z',
    };
    const promoOnly = { ...promo };
    delete promoOnly.STRIPE_PRICE_ANNUAL_STANDARD;
    const cases = [
      ['empty env', {}],
      ['full env', BILLING_FULL_ENV],
      ['no app base url', without('APP_BASE_URL')],
      ['no firebase private key', without('FIREBASE_ADMIN_PRIVATE_KEY')],
      ['no stripe secret', without('STRIPE_SECRET_KEY')],
      ['no monthly price', without('STRIPE_PRICE_MONTHLY')],
      ['no annual standard price', without('STRIPE_PRICE_ANNUAL_STANDARD')],
      ['promo active', promo],
      ['promo price satisfies annual requirement', promoOnly],
      ['promo expired without standard price', { ...promoOnly, STRIPE_PROMO_END: '2020-06-01T00:00:00Z' }],
      ['promo invalid dates', { ...promo, STRIPE_PROMO_END: 'not-a-date' }],
      ['promo starts in the future', { ...promo, STRIPE_PROMO_START: '2099-01-01T00:00:00Z' }],
    ];
    for (const [label, env] of cases) {
      setEnv(env);
      const expressResult = await expressRequest(sharedPort, 'GET', '/api/billing/config');
      const workerResult = await workerRequest('GET', '/api/billing/config', workerEnv(env));
      assertParity(`billing ${label}`, expressResult, workerResult);
      assert.equal(headerValue(expressResult.headers, 'ratelimit-limit'), null, `billing ${label} express ratelimit`);
      assert.equal(headerValue(workerResult.headers, 'ratelimit-limit'), null, `billing ${label} worker ratelimit`);
    }
  });

  it('billing config routing variants and HEAD match', async () => {
    setEnv(BILLING_FULL_ENV);
    for (const path of ['/api/billing/config/', '/API/BILLING/CONFIG', '/api/billing/config?detail=full']) {
      const expressResult = await expressRequest(sharedPort, 'GET', path);
      const workerResult = await workerRequest('GET', path, workerEnv(BILLING_FULL_ENV));
      assertParity(`billing GET ${path}`, expressResult, workerResult);
    }
    const expressHead = await expressRequest(sharedPort, 'HEAD', '/api/billing/config');
    const workerHead = await workerRequest('HEAD', '/api/billing/config', workerEnv(BILLING_FULL_ENV));
    assert.equal(workerHead.status, expressHead.status);
    assert.equal(workerHead.text, '');
    assert.equal(headerValue(workerHead.headers, 'content-length'), headerValue(expressHead.headers, 'content-length'));
    assert.equal(headerValue(workerHead.headers, 'content-type'), headerValue(expressHead.headers, 'content-type'));
  });

  const sentryCase = async (label, { serverEnv, workerExtras, body, init = {}, stubStatus = 202, failure = null, path = '/api/sentry-tunnel' }) => {
    setEnv(serverEnv);
    const server = await startServer();
    const port = server.address().port;
    try {
      upstreamStatus = stubStatus;
      upstreamFailure = failure;
      upstreamCalls = [];
      const expressResult = await expressRequest(port, 'POST', path, {
        headers: { 'content-type': 'application/x-sentry-envelope' },
        body,
        ...init,
      });
      const expressUpstream = [...upstreamCalls];
      upstreamCalls = [];
      const workerResult = await workerRequest('POST', path, workerEnv(workerExtras), {
        headers: { 'content-type': 'application/x-sentry-envelope' },
        body,
        ...init,
      });
      assertParity(`sentry ${label}`, expressResult, workerResult);
      assert.deepEqual(upstreamCalls, expressUpstream, `sentry ${label} upstream capture`);
    } finally {
      await closeServer(server);
    }
  };

  it('sentry tunnel matches the Express app', async () => {
    const configured = { SENTRY_BROWSER_DSN: DSN };
    await sentryCase('valid forwards with upstream 202', { serverEnv: configured, workerExtras: configured, body: validEnvelope });
    await sentryCase('upstream 500 passes through', { serverEnv: configured, workerExtras: configured, body: validEnvelope, stubStatus: 500 });
    await sentryCase('upstream 429 passes through', { serverEnv: configured, workerExtras: configured, body: validEnvelope, stubStatus: 429 });
    await sentryCase('empty body', { serverEnv: configured, workerExtras: configured, body: '' });
    await sentryCase('wrong project', { serverEnv: configured, workerExtras: configured, body: `${JSON.stringify({ dsn: 'https://key@o123.ingest.us.sentry.io/999' })}\n{}` });
    await sentryCase('untrusted host', { serverEnv: configured, workerExtras: configured, body: `${JSON.stringify({ dsn: 'https://key@evil.example/456' })}\n{}` });
    await sentryCase('garbage body', { serverEnv: configured, workerExtras: configured, body: 'not-json\n{}' });
    await sentryCase('missing dsn field', { serverEnv: configured, workerExtras: configured, body: '{"foo":1}\n{}' });
    await sentryCase('upstream throws', { serverEnv: configured, workerExtras: configured, body: validEnvelope, failure: 'throw' });
    await sentryCase('upstream aborts', { serverEnv: configured, workerExtras: configured, body: validEnvelope, failure: 'abort' });
    await sentryCase('trailing slash', { serverEnv: configured, workerExtras: configured, body: validEnvelope, path: '/api/sentry-tunnel/', stubStatus: 200 });
    await sentryCase('uppercase path', { serverEnv: configured, workerExtras: configured, body: validEnvelope, path: '/API/SENTRY-TUNNEL', stubStatus: 200 });
    await sentryCase('blank lines before header', { serverEnv: configured, workerExtras: configured, body: `\n\n${validEnvelope}`, stubStatus: 200 });
    await sentryCase('sentry dsn fallback', { serverEnv: { SENTRY_DSN: DSN }, workerExtras: { SENTRY_DSN: DSN }, body: validEnvelope, stubStatus: 200 });
  });

  it('sentry tunnel oversized body answers 413 on both sides', async () => {
    // Main sanitizes body-parser errors to JSON; stable/2.x still serves the Express
    // default HTML error page. The Worker always sends the sanitized JSON shape.
    const configured = { SENTRY_BROWSER_DSN: DSN };
    setEnv(configured);
    const server = await startServer();
    try {
      const oversized = validEnvelope + 'x'.repeat(101 * 1024);
      upstreamFailure = null;
      upstreamCalls = [];
      const expressResult = await expressRequest(server.address().port, 'POST', '/api/sentry-tunnel', {
        headers: { 'content-type': 'application/x-sentry-envelope' },
        body: oversized,
      });
      assert.equal(expressResult.status, 413);
      assert.ok(
        expressResult.text === '{"error":"Request body too large."}' || expressResult.text.startsWith('<!DOCTYPE html>'),
        `unexpected express oversized body: ${expressResult.text.slice(0, 60)}`,
      );
      const workerResult = await workerRequest('POST', '/api/sentry-tunnel', workerEnv(configured), {
        headers: { 'content-type': 'application/x-sentry-envelope' },
        body: oversized,
      });
      assert.equal(workerResult.status, 413);
      assert.equal(workerResult.text, '{"error":"Request body too large."}');
      assert.equal(headerValue(workerResult.headers, 'content-type'), 'application/json; charset=utf-8');
      assert.equal(headerValue(workerResult.headers, 'ratelimit-limit'), headerValue(expressResult.headers, 'ratelimit-limit'));
      assert.equal(headerValue(workerResult.headers, 'ratelimit-remaining'), headerValue(expressResult.headers, 'ratelimit-remaining'));
      assert.deepEqual(upstreamCalls, []);
    } finally {
      await closeServer(server);
    }
  });

  it('sentry tunnel without a configured DSN answers 404 on both sides', async () => {
    setEnv({});
    const server = await startServer();
    try {
      upstreamCalls = [];
      upstreamFailure = null;
      const expressResult = await expressRequest(server.address().port, 'POST', '/api/sentry-tunnel', { body: validEnvelope });
      assert.equal(expressResult.status, 404);
      assert.equal(headerValue(expressResult.headers, 'ratelimit-limit'), null);
      const workerResult = await workerRequest('POST', '/api/sentry-tunnel', workerEnv(), { body: validEnvelope });
      assert.equal(workerResult.status, 404);
      assert.equal(workerResult.text, expressResult.text);
      assert.equal(headerValue(workerResult.headers, 'ratelimit-limit'), null);
      assert.deepEqual(upstreamCalls, []);
    } finally {
      await closeServer(server);
    }
  });

  it('sentry tunnel 429 matches after 120 requests', async () => {
    setEnv({ SENTRY_BROWSER_DSN: DSN });
    const server = await startServer();
    try {
      upstreamFailure = null;
      upstreamStatus = 200;
      let expressLast;
      for (let index = 0; index < 121; index += 1) {
        expressLast = await expressRequest(server.address().port, 'POST', '/api/sentry-tunnel', {
          headers: { 'content-type': 'application/x-sentry-envelope' },
          body: validEnvelope,
        });
      }
      assert.equal(expressLast.status, 429);

      const env = workerEnv({ SENTRY_BROWSER_DSN: DSN });
      resetStatelessRateLimits();
      let workerLast;
      let workerLastText = '';
      for (let index = 0; index < 121; index += 1) {
        const request = new Request('https://app.gfcweather.com/api/sentry-tunnel', { method: 'POST', body: validEnvelope });
        workerLast = await handleStatelessApiRoute(request, new URL(request.url), env);
        workerLastText = await workerLast.text();
      }
      assert.equal(workerLast.status, 429);
      assert.equal(workerLastText, expressLast.text);
      assert.equal(headerValue(workerLast.headers, 'content-type'), headerValue(expressLast.headers, 'content-type'));
      assert.equal(headerValue(workerLast.headers, 'ratelimit-limit'), '120');
    } finally {
      await closeServer(server);
    }
  });

  it('known difference: beta DSN parsing accepts host case the VPS rejects', async () => {
    // Host letter case: the VPS compares captured hosts case-sensitively; the reused beta
    // parser lowercases both sides, so the Worker forwards where the VPS answers 400.
    const caseEnvelope = `${JSON.stringify({ dsn: 'https://key@O123.INGEST.US.SENTRY.IO/456' })}\n{}`;
    setEnv({ SENTRY_BROWSER_DSN: DSN });
    const server = await startServer();
    try {
      upstreamFailure = null;
      upstreamStatus = 200;
      upstreamCalls = [];
      const expressResult = await expressRequest(server.address().port, 'POST', '/api/sentry-tunnel', {
        headers: { 'content-type': 'application/x-sentry-envelope' },
        body: caseEnvelope,
      });
      assert.equal(expressResult.status, 400);
      assert.deepEqual(upstreamCalls, []);

      const workerResult = await workerRequest('POST', '/api/sentry-tunnel', workerEnv({ SENTRY_BROWSER_DSN: DSN }), { body: caseEnvelope });
      assert.equal(workerResult.status, 200);
      assert.equal(upstreamCalls.length, 1);
      assert.equal(upstreamCalls[0].url, 'https://o123.ingest.us.sentry.io/api/456/envelope/');
    } finally {
      await closeServer(server);
    }
  });

  it('known difference: beta DSN parsing accepts hyphenated regions the VPS rejects', async () => {
    // The VPS region pattern allows two letters only, so this DSN never registers the
    // route there (404). The reused beta parser accepts hyphenated regions and forwards.
    const regionalDsn = 'https://key@o123.ingest.eu-west.sentry.io/456';
    const regionalEnvelope = `${JSON.stringify({ dsn: regionalDsn })}\n{}`;
    setEnv({ SENTRY_BROWSER_DSN: regionalDsn });
    const server = await startServer();
    try {
      upstreamFailure = null;
      upstreamStatus = 200;
      upstreamCalls = [];
      const expressResult = await expressRequest(server.address().port, 'POST', '/api/sentry-tunnel', {
        headers: { 'content-type': 'application/x-sentry-envelope' },
        body: regionalEnvelope,
      });
      assert.equal(expressResult.status, 404);
      assert.deepEqual(upstreamCalls, []);

      const workerResult = await workerRequest('POST', '/api/sentry-tunnel', workerEnv({ SENTRY_BROWSER_DSN: regionalDsn }), { body: regionalEnvelope });
      assert.equal(workerResult.status, 200);
      assert.equal(upstreamCalls.length, 1);
      assert.equal(upstreamCalls[0].url, 'https://o123.ingest.eu-west.sentry.io/api/456/envelope/');
    } finally {
      await closeServer(server);
    }
  });

  it('full site Worker wires the flag: on answers locally, off and other routes proxy', async () => {
    const envOn = { STATELESS_API_ROUTES_ENABLED: 'true', API_ORIGIN: 'https://origin.example.test' };
    const envOff = { API_ORIGIN: 'https://origin.example.test' };

    proxyAttempts = [];
    let response = await siteWorker.fetch(new Request('https://app.gfcweather.com/api/billing/config'), envOn);
    assert.equal(response.status, 200);
    assert.deepEqual(proxyAttempts, []);

    proxyAttempts = [];
    response = await siteWorker.fetch(new Request('https://app.gfcweather.com/api/billing/config'), envOff);
    assert.equal(response.status, 299);
    assert.deepEqual(proxyAttempts, ['https://origin.example.test/api/billing/config']);

    proxyAttempts = [];
    resetStatelessRateLimits();
    response = await siteWorker.fetch(new Request('https://app.gfcweather.com/api/billing/config', { method: 'POST' }), envOn);
    assert.equal(response.status, 299);
    assert.deepEqual(proxyAttempts, ['https://origin.example.test/api/billing/config']);
  });
});
