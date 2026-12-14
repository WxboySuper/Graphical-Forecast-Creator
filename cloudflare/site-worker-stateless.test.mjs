import assert from 'node:assert/strict';
import test from 'node:test';
import worker from './site-worker.mjs';
import {
  getPublicBillingConfig,
  getPublicCapabilityStatus,
  handleStatelessApiRoute,
  isStatelessRoutesEnabled,
  resetStatelessRateLimits,
  takeRateLimitToken,
} from './site-worker-stateless.mjs';

const BASE = 'https://app.gfcweather.com';
const DSN = 'https://key@o123.ingest.us.sentry.io/456';
const validEnvelope = `${JSON.stringify({ dsn: DSN })}\n{"type":"event"}\n{}`;

const enabledEnv = (extra = {}) => ({ STATELESS_API_ROUTES_ENABLED: 'true', ...extra });

const callStateless = (method, path, env, init = {}) => {
  const request = new Request(`${BASE}${path}`, { method, ...init });
  return handleStatelessApiRoute(request, new URL(request.url), env);
};

const withUpstreamStub = async (handler, behave) => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    return behave(url, options);
  };
  try {
    return await handler(calls);
  } finally {
    globalThis.fetch = originalFetch;
  }
};

test('the opt-in var enables routes only for the exact value true', async () => {
  for (const value of [undefined, '', 'false', 'TRUE', 'True', '1', 'yes', 0, null]) {
    assert.equal(isStatelessRoutesEnabled({ STATELESS_API_ROUTES_ENABLED: value }), false, String(value));
  }
  assert.equal(isStatelessRoutesEnabled({ STATELESS_API_ROUTES_ENABLED: 'true' }), true);
  assert.equal(isStatelessRoutesEnabled({ STATELESS_API_ROUTES_ENABLED: true }), true);
  assert.equal(isStatelessRoutesEnabled(undefined), false);
  for (const value of [undefined, 'false']) {
    resetStatelessRateLimits();
    const response = await callStateless('GET', '/api/billing/config', { STATELESS_API_ROUTES_ENABLED: value });
    assert.equal(response, null, String(value));
  }
});

test('with the var off a stateless path still proxies to the VPS origin', async () => {
  const originalFetch = globalThis.fetch;
  let proxiedUrl;
  globalThis.fetch = async (forwardedRequest) => {
    proxiedUrl = forwardedRequest.url;
    return Response.json({ billingEnabled: false });
  };
  try {
    const response = await worker.fetch(new Request(`${BASE}/api/billing/config`), {
      API_ORIGIN: 'https://origin.example.test',
      ASSETS: { fetch: () => assert.fail('API paths must not fall through to assets') },
    });
    assert.equal(proxiedUrl, 'https://origin.example.test/api/billing/config');
    assert.equal(response.status, 200);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('with the var on the three routes answer locally and other API paths still proxy', async () => {
  resetStatelessRateLimits();
  const originalFetch = globalThis.fetch;
  let proxiedPaths = [];
  globalThis.fetch = async (forwardedRequest) => {
    proxiedPaths.push(new URL(forwardedRequest.url).pathname);
    return new Response('proxied', { status: 418 });
  };
  try {
    const env = enabledEnv({ SERVER_TARGET: 'production', API_ORIGIN: 'https://origin.example.test' });
    const billing = await worker.fetch(new Request(`${BASE}/api/billing/config`), env);
    assert.equal(billing.status, 200);
    assert.deepEqual(await billing.json(), {
      billingEnabled: false, checkoutEnabled: false, annualPromoActive: false,
      monthlyDisplayPrice: '$3/month', annualDisplayPrice: '$30/year',
    });
    const other = await worker.fetch(new Request(`${BASE}/api/metrics/event`), env);
    assert.equal(other.status, 418);
    assert.deepEqual(proxiedPaths, ['/api/metrics/event']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('the alias redirect still runs before stateless handling', async () => {
  const response = await worker.fetch(new Request('https://www.gfcweather.com/api/billing/config'), {
    ...enabledEnv(),
    CANONICAL_HOST: 'gfcweather.com',
    WWW_HOST: 'www.gfcweather.com',
    ASSETS: { fetch: () => assert.fail('Alias requests must redirect first') },
  });
  assert.equal(response.status, 308);
  assert.equal(response.headers.get('location'), 'https://gfcweather.com/api/billing/config');
});

test('capability status mirrors registry, deployment and emergency switches', async () => {
  const cases = [
    [{ SERVER_TARGET: 'production' }, { available: false, reason: 'deployment_disabled' }],
    [{ SERVER_TARGET: 'production', TSTM_GENERATION_ENABLED: 'true' }, { available: true, reason: 'available' }],
    [{ SERVER_TARGET: 'production', TSTM_GENERATION_ENABLED: 'true', EMERGENCY_DISABLED_CAPABILITIES: 'TSTM_GENERATION_ENABLED' }, { available: false, reason: 'emergency_disabled' }],
    [{ SERVER_TARGET: 'production', EMERGENCY_DISABLED_CAPABILITIES: 'TSTM_GENERATION_ENABLED' }, { available: false, reason: 'emergency_disabled' }],
    [{ SERVER_TARGET: 'beta', TSTM_GENERATION_ENABLED: 'true' }, { available: true, reason: 'available' }],
    [{ SERVER_TARGET: 'staging', TSTM_GENERATION_ENABLED: 'true' }, { available: true, reason: 'available' }],
    [{}, { available: false, reason: 'deployment_disabled' }],
    [{ TSTM_GENERATION_ENABLED: 'true' }, { available: true, reason: 'available' }],
  ];
  for (const [env, expected] of cases) {
    assert.deepEqual(getPublicCapabilityStatus(env), { capabilities: { TSTM_GENERATION_ENABLED: expected } }, JSON.stringify(env));
  }
});

test('capability status fails closed on malformed emergency values but ignores unknown keys', () => {
  const enabled = { SERVER_TARGET: 'production', TSTM_GENERATION_ENABLED: 'true' };
  for (const malformed of ['true', 'TRUE', 'false', 'TSTM\nGENERATION_ENABLED', 'TSTM\x7fGENERATION_ENABLED']) {
    const status = getPublicCapabilityStatus({ ...enabled, EMERGENCY_DISABLED_CAPABILITIES: malformed });
    assert.deepEqual(status.capabilities.TSTM_GENERATION_ENABLED, { available: true, reason: 'available' }, JSON.stringify(malformed));
  }
  // Leading and trailing whitespace (including newlines) is trimmed before parsing.
  const trailingNewline = getPublicCapabilityStatus({ ...enabled, EMERGENCY_DISABLED_CAPABILITIES: 'TSTM_GENERATION_ENABLED\n' });
  assert.deepEqual(trailingNewline.capabilities.TSTM_GENERATION_ENABLED, { available: false, reason: 'emergency_disabled' });
  const mixed = getPublicCapabilityStatus({ ...enabled, EMERGENCY_DISABLED_CAPABILITIES: ' UNKNOWN_KEY , TSTM_GENERATION_ENABLED ' });
  assert.deepEqual(mixed.capabilities.TSTM_GENERATION_ENABLED, { available: false, reason: 'emergency_disabled' });
  for (const empty of ['', '   ', ',,']) {
    const status = getPublicCapabilityStatus({ ...enabled, EMERGENCY_DISABLED_CAPABILITIES: empty });
    assert.deepEqual(status.capabilities.TSTM_GENERATION_ENABLED, { available: true, reason: 'available' }, JSON.stringify(empty));
  }
});

test('capability status resolves targets like the server, including the Sentry fallback', async () => {
  assert.deepEqual(
    getPublicCapabilityStatus({ SENTRY_ENVIRONMENT: 'production', TSTM_GENERATION_ENABLED: 'true' }).capabilities.TSTM_GENERATION_ENABLED,
    { available: true, reason: 'available' },
  );
  // An unknown SENTRY_ENVIRONMENT is ignored and falls back to local instead of throwing.
  assert.deepEqual(
    getPublicCapabilityStatus({ SENTRY_ENVIRONMENT: 'bogus', TSTM_GENERATION_ENABLED: 'true' }).capabilities.TSTM_GENERATION_ENABLED,
    { available: true, reason: 'available' },
  );
  assert.throws(() => getPublicCapabilityStatus({ SERVER_TARGET: 'bogus' }), /Invalid SERVER_TARGET/);

  resetStatelessRateLimits();
  const response = await callStateless('GET', '/api/capabilities/status', enabledEnv({ SERVER_TARGET: 'bogus' }));
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: 'Internal server error.' });
  assert.equal(response.headers.get('ratelimit-limit'), '120');
});

test('capability status response shape and headers match the public contract', async () => {
  resetStatelessRateLimits();
  const response = await callStateless('GET', '/api/capabilities/status', enabledEnv({ SERVER_TARGET: 'production', TSTM_GENERATION_ENABLED: 'true' }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('ratelimit-limit'), '120');
  assert.equal(response.headers.get('ratelimit-policy'), '120;w=60');
  assert.match(response.headers.get('ratelimit-remaining'), /^\d+$/);
  assert.match(response.headers.get('ratelimit-reset'), /^\d+$/);
  const body = await response.json();
  assert.deepEqual(Object.keys(body), ['capabilities']);
  assert.deepEqual(Object.keys(body.capabilities.TSTM_GENERATION_ENABLED).sort(), ['available', 'reason']);
});

test('capability and billing routes accept a trailing slash, any case and a query string', async () => {
  resetStatelessRateLimits();
  for (const path of ['/api/billing/config/', '/API/BILLING/CONFIG', '/api/billing/config?detail=full']) {
    const response = await callStateless('GET', path, enabledEnv());
    assert.equal(response.status, 200, path);
  }
  const caps = await callStateless('GET', '/api/capabilities/status/', enabledEnv());
  assert.equal(caps.status, 200);
  // Double slashes do not match, so the request falls through to the proxy like the VPS 404.
  assert.equal(await callStateless('GET', '/api/billing/config//', enabledEnv()), null);
  assert.equal(await callStateless('GET', '/api//billing/config', enabledEnv()), null);
});

test('HEAD answers like GET with no body for both GET routes', async () => {
  resetStatelessRateLimits();
  for (const path of ['/api/billing/config', '/api/capabilities/status']) {
    const getResponse = await callStateless('GET', path, enabledEnv());
    const getText = await getResponse.text();
    resetStatelessRateLimits();
    const headResponse = await callStateless('HEAD', path, enabledEnv());
    assert.equal(headResponse.status, 200, path);
    assert.equal(await headResponse.text(), '', path);
    assert.equal(headResponse.headers.get('content-length'), String(new TextEncoder().encode(getText).byteLength), path);
  }
});

test('non-matching methods on stateless paths fall through to the proxy', async () => {
  resetStatelessRateLimits();
  assert.equal(await callStateless('POST', '/api/billing/config', enabledEnv()), null);
  assert.equal(await callStateless('POST', '/api/capabilities/status', enabledEnv()), null);
  assert.equal(await callStateless('GET', '/api/sentry-tunnel', enabledEnv()), null);
  assert.equal(await callStateless('PUT', '/api/billing/config', enabledEnv()), null);
  assert.equal(await callStateless('GET', '/api/billing/config/extra', enabledEnv()), null);
});

const stripeEnv = {
  STRIPE_SECRET_KEY: 'sk_test_example',
  STRIPE_PRICE_MONTHLY: 'price_monthly_example',
  STRIPE_PRICE_ANNUAL_STANDARD: 'price_annual_example',
  APP_BASE_URL: 'https://app.example.test',
  FIREBASE_ADMIN_PROJECT_ID: 'project-example',
  FIREBASE_ADMIN_CLIENT_EMAIL: 'svc@example.test',
  FIREBASE_ADMIN_PRIVATE_KEY: 'key-example',
};

test('billing config mirrors the server public config matrix', () => {
  assert.deepEqual(getPublicBillingConfig({}), {
    billingEnabled: false, checkoutEnabled: false, annualPromoActive: false,
    monthlyDisplayPrice: '$3/month', annualDisplayPrice: '$30/year',
  });
  assert.deepEqual(getPublicBillingConfig(stripeEnv), {
    billingEnabled: true, checkoutEnabled: true, annualPromoActive: false,
    monthlyDisplayPrice: '$3/month', annualDisplayPrice: '$30/year',
  });
  const without = (key) => {
    const env = { ...stripeEnv };
    delete env[key];
    return env;
  };
  assert.equal(getPublicBillingConfig(without('APP_BASE_URL')).checkoutEnabled, false);
  assert.equal(getPublicBillingConfig(without('APP_BASE_URL')).billingEnabled, true);
  assert.equal(getPublicBillingConfig(without('FIREBASE_ADMIN_PRIVATE_KEY')).checkoutEnabled, false);
  assert.equal(getPublicBillingConfig(without('STRIPE_SECRET_KEY')).billingEnabled, false);
  assert.equal(getPublicBillingConfig(without('STRIPE_SECRET_KEY')).checkoutEnabled, false);
  assert.equal(getPublicBillingConfig(without('STRIPE_PRICE_MONTHLY')).billingEnabled, false);
  assert.equal(getPublicBillingConfig(without('STRIPE_PRICE_ANNUAL_STANDARD')).billingEnabled, false);
  assert.equal(getPublicBillingConfig({ ...stripeEnv, STRIPE_SECRET_KEY: '' }).billingEnabled, false);
});

test('billing config promo window mirrors the server date handling', () => {
  const promoEnv = {
    ...stripeEnv,
    STRIPE_PRICE_ANNUAL_PROMO: 'price_promo_example',
    STRIPE_PROMO_START: '2020-01-01T00:00:00Z',
    STRIPE_PROMO_END: '2099-01-01T00:00:00Z',
  };
  const active = getPublicBillingConfig(promoEnv, new Date('2026-06-01T00:00:00Z'));
  assert.equal(active.annualPromoActive, true);
  assert.equal(active.annualDisplayPrice, '$25/year');
  assert.equal(active.billingEnabled, true);

  const expired = getPublicBillingConfig(promoEnv, new Date('2100-06-01T00:00:00Z'));
  assert.equal(expired.annualPromoActive, false);
  assert.equal(expired.annualDisplayPrice, '$30/year');

  const future = getPublicBillingConfig({ ...promoEnv, STRIPE_PROMO_START: '2099-01-01T00:00:00Z' }, new Date('2026-06-01T00:00:00Z'));
  assert.equal(future.annualPromoActive, false);

  const invalidDates = getPublicBillingConfig({ ...promoEnv, STRIPE_PROMO_END: 'not-a-date' }, new Date('2026-06-01T00:00:00Z'));
  assert.equal(invalidDates.annualPromoActive, false);

  // The promo price alone satisfies the annual price requirement while the window is active.
  const promoOnly = { ...promoEnv };
  delete promoOnly.STRIPE_PRICE_ANNUAL_STANDARD;
  assert.equal(getPublicBillingConfig(promoOnly, new Date('2026-06-01T00:00:00Z')).billingEnabled, true);
  assert.equal(getPublicBillingConfig(promoOnly, new Date('2100-06-01T00:00:00Z')).billingEnabled, false);
});

test('billing config response has no rate-limit headers and the exact public keys', async () => {
  resetStatelessRateLimits();
  const response = await callStateless('GET', '/api/billing/config', enabledEnv(stripeEnv));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('ratelimit-limit'), null);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.deepEqual(Object.keys(body), ['billingEnabled', 'checkoutEnabled', 'annualPromoActive', 'monthlyDisplayPrice', 'annualDisplayPrice']);
  const serialized = JSON.stringify(body);
  assert.equal(serialized.includes('price_'), false);
  assert.equal(serialized.includes('sk_test'), false);
});

test('sentry tunnel forwards a valid envelope and passes through the upstream status', async () => {
  resetStatelessRateLimits();
  await withUpstreamStub(async (calls) => {
    const response = await callStateless('POST', '/api/sentry-tunnel', enabledEnv({ SENTRY_BROWSER_DSN: DSN }), {
      headers: { 'content-type': 'application/x-sentry-envelope' },
      body: validEnvelope,
    });
    assert.equal(response.status, 202);
    assert.equal(await response.text(), '');
    assert.equal(response.headers.get('ratelimit-limit'), '120');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://o123.ingest.us.sentry.io/api/456/envelope/');
    assert.equal(calls[0].options.method, 'POST');
    assert.equal(calls[0].options.headers['Content-Type'], 'application/x-sentry-envelope');
    assert.equal(new TextDecoder().decode(calls[0].options.body), validEnvelope);
  }, async () => new Response(null, { status: 202 }));
});

test('sentry tunnel passes through upstream error statuses without a body', async () => {
  resetStatelessRateLimits();
  for (const upstreamStatus of [400, 429, 500]) {
    await withUpstreamStub(async () => {
      const response = await callStateless('POST', '/api/sentry-tunnel', enabledEnv({ SENTRY_BROWSER_DSN: DSN }), { body: validEnvelope });
      assert.equal(response.status, upstreamStatus);
      assert.equal(await response.text(), '');
    }, async () => new Response(null, { status: upstreamStatus }));
  }
});

test('sentry tunnel rejects empty, malformed and mismatched envelopes with an empty 400', async () => {
  resetStatelessRateLimits();
  const bodies = [
    '',
    'not-json\n{}',
    '{"foo":1}\n{}',
    `${JSON.stringify({ dsn: 'https://key@o123.ingest.us.sentry.io/999' })}\n{}`,
    `${JSON.stringify({ dsn: 'https://key@evil.example/456' })}\n{}`,
    `${JSON.stringify({ dsn: 'http://key@o123.ingest.us.sentry.io/456' })}\n{}`,
  ];
  await withUpstreamStub(async (calls) => {
    for (const body of bodies) {
      const response = await callStateless('POST', '/api/sentry-tunnel', enabledEnv({ SENTRY_BROWSER_DSN: DSN }), { body });
      assert.equal(response.status, 400, JSON.stringify(body.slice(0, 40)));
      assert.equal(await response.text(), '');
    }
    assert.equal(calls.length, 0);
  }, async () => new Response(null, { status: 200 }));
});

test('sentry tunnel answers 404 without rate-limit headers when no DSN is configured', async () => {
  resetStatelessRateLimits();
  await withUpstreamStub(async (calls) => {
    const response = await callStateless('POST', '/api/sentry-tunnel', enabledEnv(), { body: validEnvelope });
    assert.equal(response.status, 404);
    assert.equal(await response.text(), '');
    assert.equal(response.headers.get('ratelimit-limit'), null);
    assert.equal(calls.length, 0);
    // SENTRY_DSN is the fallback when the browser DSN is unset.
    const fallback = await callStateless('POST', '/api/sentry-tunnel', enabledEnv({ SENTRY_DSN: DSN }), { body: validEnvelope });
    assert.equal(fallback.status, 200);
    assert.equal(calls.length, 1);
  }, async () => new Response(null, { status: 200 }));
});

test('sentry tunnel enforces the 100 KiB limit with the server 413 body', async () => {
  resetStatelessRateLimits();
  await withUpstreamStub(async (calls) => {
    const oversized = await callStateless('POST', '/api/sentry-tunnel', enabledEnv({ SENTRY_BROWSER_DSN: DSN }), {
      headers: { 'content-type': 'application/x-sentry-envelope' },
      body: validEnvelope + 'x'.repeat(101 * 1024),
    });
    assert.equal(oversized.status, 413);
    assert.deepEqual(await oversized.json(), { error: 'Request body too large.' });
    assert.equal(oversized.headers.get('ratelimit-limit'), '120');
    assert.equal(calls.length, 0);

    // Exactly at the limit still forwards.
    const header = `${JSON.stringify({ dsn: DSN })}\n`;
    const exactBody = header + 'x'.repeat(100 * 1024 - header.length);
    assert.equal(new TextEncoder().encode(exactBody).byteLength, 100 * 1024);
    const exact = await callStateless('POST', '/api/sentry-tunnel', enabledEnv({ SENTRY_BROWSER_DSN: DSN }), { body: exactBody });
    assert.equal(exact.status, 200);
    assert.equal(calls.length, 1);
  }, async () => new Response(null, { status: 200 }));
});

test('sentry tunnel rejects a declared oversized length and a streamed oversized body', async () => {
  resetStatelessRateLimits();
  const env = enabledEnv({ SENTRY_BROWSER_DSN: DSN });
  const declaredRequest = new Request(`${BASE}/api/sentry-tunnel`, {
    method: 'POST',
    headers: { 'Content-Length': String(100 * 1024 + 1) },
    body: validEnvelope,
  });
  const declared = await handleStatelessApiRoute(declaredRequest, new URL(declaredRequest.url), env);
  assert.equal(declared.status, 413);

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(validEnvelope));
      controller.enqueue(new Uint8Array(100 * 1024));
      controller.close();
    },
  });
  const streamedRequest = {
    method: 'POST',
    headers: new Headers({ 'cf-connecting-ip': '203.0.113.9' }),
    body: stream,
  };
  const streamed = await handleStatelessApiRoute(streamedRequest, new URL(`${BASE}/api/sentry-tunnel`), env);
  assert.equal(streamed.status, 413);
});

test('sentry tunnel maps upstream failures to empty 500 and 504 responses', async () => {
  resetStatelessRateLimits();
  await withUpstreamStub(async () => {
    const failed = await callStateless('POST', '/api/sentry-tunnel', enabledEnv({ SENTRY_BROWSER_DSN: DSN }), { body: validEnvelope });
    assert.equal(failed.status, 500);
    assert.equal(await failed.text(), '');
  }, async () => { throw new Error('upstream down'); });

  resetStatelessRateLimits();
  await withUpstreamStub(async () => {
    const aborted = await callStateless('POST', '/api/sentry-tunnel', enabledEnv({ SENTRY_BROWSER_DSN: DSN }), { body: validEnvelope });
    assert.equal(aborted.status, 504);
    assert.equal(await aborted.text(), '');
  }, async () => {
    const error = new Error('aborted');
    error.name = 'AbortError';
    throw error;
  });
});

test('sentry tunnel accepts a trailing slash like the Express route', async () => {
  resetStatelessRateLimits();
  await withUpstreamStub(async (calls) => {
    const response = await callStateless('POST', '/api/sentry-tunnel/', enabledEnv({ SENTRY_BROWSER_DSN: DSN }), { body: validEnvelope });
    assert.equal(response.status, 200);
    assert.equal(calls.length, 1);
  }, async () => new Response(null, { status: 200 }));
});

test('rate limiter allows 120 requests per window per client and then answers 429', async () => {
  resetStatelessRateLimits();
  const start = 1_700_000_000_000;
  for (let index = 0; index < 120; index += 1) {
    assert.equal(takeRateLimitToken('capabilities-status', '203.0.113.1', start + index * 10).allowed, true, `request ${index + 1}`);
  }
  const denied = takeRateLimitToken('capabilities-status', '203.0.113.1', start + 1190);
  assert.equal(denied.allowed, false);
  assert.equal(denied.remaining, 0);
  assert.ok(denied.resetSeconds >= 58 && denied.resetSeconds <= 60, String(denied.resetSeconds));
  // A different client and a different route keep separate buckets.
  assert.equal(takeRateLimitToken('capabilities-status', '203.0.113.2', start + 1190).allowed, true);
  assert.equal(takeRateLimitToken('sentry-tunnel', '203.0.113.1', start + 1190).allowed, true);
  // The next window allows requests again.
  assert.equal(takeRateLimitToken('capabilities-status', '203.0.113.1', start + 60_000).allowed, true);
});

test('capability route answers the express-rate-limit shaped 429 after 120 requests', async () => {
  resetStatelessRateLimits();
  const env = enabledEnv({ SERVER_TARGET: 'production' });
  let last;
  for (let index = 0; index < 121; index += 1) {
    last = await callStateless('GET', '/api/capabilities/status', env);
    await last.text();
  }
  assert.equal(last.status, 429);
  assert.equal(last.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(last.headers.get('ratelimit-limit'), '120');
  assert.equal(last.headers.get('ratelimit-policy'), '120;w=60');
  assert.equal(last.headers.get('ratelimit-remaining'), '0');
  assert.match(last.headers.get('retry-after'), /^\d+$/);

  resetStatelessRateLimits();
  const fresh = await callStateless('GET', '/api/capabilities/status', env);
  assert.equal(await fresh.text(), JSON.stringify({ capabilities: { TSTM_GENERATION_ENABLED: { available: false, reason: 'deployment_disabled' } } }));
});

test('billing config is not rate limited', async () => {
  resetStatelessRateLimits();
  for (let index = 0; index < 130; index += 1) {
    const response = await callStateless('GET', '/api/billing/config', enabledEnv());
    assert.equal(response.status, 200);
    await response.text();
  }
});
