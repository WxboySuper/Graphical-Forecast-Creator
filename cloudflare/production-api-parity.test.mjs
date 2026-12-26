import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { handleHealthCheck, handleSentryTunnel } from './beta-worker-observability.mjs';
import { parseSentryDsn, parseSentryEnvelopeDsn } from './beta-sentry-utils.mjs';
import { parseJsonc } from './jsonc-test-helper.mjs';

// Parity between the Clerk+D1 Worker (the production target) and the VPS API it replaces.
// Behaviour is compared where both sides export a pure helper. Constants that only exist inside a module are
// pinned against their source. A gap is closed when its test passes on both sides; none are marked todo.

const require = createRequire(import.meta.url);
const vpsTunnel = require('../server/sentry-tunnel.js');

// Read with CRLF normalized so checks behave the same on Windows checkouts and on Linux CI.
const source = (relative) => readFileSync(new URL(relative, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const vps = {
  analytics: source('../server/analytics-app.js'),
  tunnel: source('../server/sentry-tunnel.js'),
  cloudCycles: source('../server/cloud-cycles.js'),
  billing: source('../server/billing.js'),
};
const worker = {
  api: source('./beta-clerk-d1-worker.mjs'),
  observability: source('./beta-worker-observability.mjs'),
};

// Boolean checks keep failure output short: assert.match would print the whole source file.
const has = (text, pattern) => pattern.test(text);

const encoder = new TextEncoder();
const envelopeFor = (dsn) => encoder.encode(`${JSON.stringify({ dsn })}\n{"type":"event"}\n{}`);

test('Sentry DSN parsing accepts and rejects the same hosted DSNs on the Worker and the VPS', () => {
  const cases = [
    { dsn: 'https://abc123@o12345.ingest.sentry.io/98765', accepted: true },
    { dsn: 'https://o12345.ingest.sentry.io/98765', accepted: true },
    { dsn: 'https://abc123@o12345.ingest.de.sentry.io/98765', accepted: true },
    { dsn: 'http://abc123@o12345.ingest.sentry.io/98765', accepted: false },
    { dsn: 'https://abc123@o12345.ingest.sentry.io/98765/extra', accepted: false },
    { dsn: 'https://abc123@evil.example.com/98765', accepted: false },
    { dsn: 'https://abc123@sentry.io/98765', accepted: false },
  ];
  for (const { dsn, accepted } of cases) {
    const workerTarget = parseSentryDsn(dsn);
    const vpsTarget = vpsTunnel.parseSentryDsnString(dsn);
    assert.equal(Boolean(workerTarget), accepted, `Worker parse of ${dsn}`);
    assert.equal(Boolean(vpsTarget), accepted, `VPS parse of ${dsn}`);
    if (accepted) {
      assert.equal(workerTarget.host, vpsTarget.host);
      assert.equal(workerTarget.projectId, vpsTarget.projectId);
    }
  }
});

test('Sentry envelope routing reads the same project from the envelope header on both sides', () => {
  const dsn = 'https://abc123@o12345.ingest.sentry.io/98765';
  const workerTarget = parseSentryEnvelopeDsn(envelopeFor(dsn));
  const vpsTarget = vpsTunnel.parseAllowedSentryEndpoint(Buffer.from(envelopeFor(dsn)));
  assert.equal(workerTarget.host, vpsTarget.host);
  assert.equal(workerTarget.projectId, vpsTarget.projectId);
  const foreign = 'https://evil.example.com/1';
  assert.equal(parseSentryEnvelopeDsn(envelopeFor(foreign)), null);
  assert.equal(vpsTunnel.parseAllowedSentryEndpoint(Buffer.from(envelopeFor(foreign))), null);
});

test('Sentry DSN region labels match the VPS two-letter rule', () => {
  for (const dsn of [
    'https://abc123@o12345.ingest.us-east.sentry.io/98765',
    'https://abc123@o12345.ingest.sentry-eu.io/98765',
    'https://abc123@o12345.ingest.abc.sentry.io/98765',
  ]) {
    assert.equal(parseSentryDsn(dsn), null, `Worker parse of ${dsn}`);
    assert.equal(vpsTunnel.parseSentryDsnString(dsn), null, `VPS parse of ${dsn}`);
  }
  assert.ok(parseSentryDsn('https://abc123@o12345.ingest.de.sentry.io/98765'), 'two-letter region stays accepted');
});

test('the Worker tunnel caps envelopes at the same 100kb limit as the VPS raw body parser', () => {
  const declared = worker.observability.match(/const MAX_SENTRY_ENVELOPE_BYTES = (\d+) \* 1024;/);
  assert.ok(declared, 'Worker envelope cap is declared');
  assert.equal(Number(declared[1]) * 1024, 100 * 1024);
  assert.ok(has(vps.tunnel, /express\.raw\(\{ type: \(\) => true, limit: '100kb' \}\)/), 'VPS raw body limit is 100kb');
});

test('the Worker and VPS tunnels both wait 5 seconds for Sentry before failing', () => {
  assert.ok(has(vps.tunnel, /const SENTRY_UPSTREAM_TIMEOUT_MS = 5000;/));
  assert.ok(has(worker.observability, /setTimeout\(\(\) => controller\.abort\(\), 5_000\)/));
});

// The health route probes D1 with one SELECT and one no-op DELETE.
const d1 = ({ fails = false } = {}) => ({
  prepare: () => {
    const run = async () => {
      if (fails) throw new Error('D1 is down');
      return {};
    };
    return { first: run, run };
  },
});
const health = (db) => handleHealthCheck(new Request('https://example.test/api/health'), { DB: db });

test('health answers 200 with the same body and a 60 second public cache on both sides', async () => {
  const response = await health(d1());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'public, max-age=60');
  assert.deepEqual(await response.json(), { ok: true });
  assert.ok(has(vps.analytics, /app\.get\('\/api\/health', \(_req, res\) => res\.set\('Cache-Control', 'public, max-age=60'\)\.status\(200\)\.json\(\{ ok: true \}\)\);/), 'VPS health route is pinned');
});

test('the Worker health route reports a D1 failure as a named 503, which the VPS health route never does', async () => {
  const response = await health(d1({ fails: true }));
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('Cache-Control'), 'public, max-age=5');
  assert.deepEqual(await response.json(), { ok: false, failing: ['beta.d1'] });
});

// Auto-TSTM routes are excluded: tstm-worker.mjs answers allowed origins with CORS headers, and
// production launches with Auto-TSTM off.
test('outside Auto-TSTM the API is same-origin on both sides, so neither sets CORS headers', () => {
  assert.ok(!has(vps.analytics, /require\('cors'\)|app\.use\(cors/), 'VPS app mounts no CORS middleware');
  assert.ok(!has(worker.api, /Access-Control-Allow-Origin/), 'Worker entry sets no Access-Control-Allow-Origin');
  assert.ok(!has(worker.api, /CORS_ALLOWED_ORIGINS/), 'Worker entry does not read the CORS allowlist');
});

test('the VPS rate limits that the Worker must match are pinned in source', () => {
  assert.ok(has(vps.tunnel, /windowMs: 60 \* 1000,\s*max: 120,/), 'Sentry tunnel 120 per minute');
  assert.ok(has(vps.cloudCycles, /rateLimit\(\{ windowMs: 60 \* 1000, max: 30,/), 'cloud-cycle save 30 per minute');
  assert.ok(has(vps.billing, /createBillingRateLimitMiddleware\(5\)/), 'checkout 5 per window');
});

// Workers Rate Limiting bindings take their limit from wrangler config, so the numbers are pinned there.
// Both Clerk+D1 configs must carry the VPS numbers, and beta and production must not share counters.
test('the Clerk+D1 wrangler configs declare the VPS rate limits on separate namespaces', () => {
  const expected = {
    SENTRY_TUNNEL_RATE_LIMIT: 120, CLOUD_CYCLE_SAVE_RATE_LIMIT: 30, BILLING_CHECKOUT_RATE_LIMIT: 5,
    BILLING_PORTAL_RATE_LIMIT: 10, ADMIN_METRICS_RATE_LIMIT: 30, METRICS_EVENT_RATE_LIMIT: 120,
    CAPABILITIES_STATUS_RATE_LIMIT: 120, TSTM_READ_RATE_LIMIT: 120, BILLING_WEBHOOK_RATE_LIMIT: 100,
    DESKTOP_SIGN_IN_TICKET_RATE_LIMIT: 10,
    // Worker-only (#2038): the VPS has no share link API.
    SHARE_LINK_CREATE_RATE_LIMIT: 10, SHARE_LINK_READ_RATE_LIMIT: 120, SHARE_LINK_REPORT_RATE_LIMIT: 5,
  };
  const namespaces = [];
  for (const file of ['./wrangler.beta.clerk-d1.jsonc', './wrangler.production.clerk-d1.jsonc']) {
    const limiters = parseJsonc(source(file)).ratelimits ?? [];
    assert.deepEqual(Object.fromEntries(limiters.map((entry) => [entry.name, entry.simple?.limit])), expected, file);
    for (const entry of limiters) {
      assert.equal(entry.simple.period, 60, `${file} ${entry.name} period`);
      namespaces.push(entry.namespace_id);
    }
  }
  assert.equal(new Set(namespaces).size, namespaces.length, 'every limiter binding has its own namespace');
});

test('production Clerk+D1 config exposes sampled Worker logs and traces like beta', () => {
  const beta = parseJsonc(source('./wrangler.beta.clerk-d1.jsonc')).observability;
  const production = parseJsonc(source('./wrangler.production.clerk-d1.jsonc')).observability;
  assert.deepEqual(production, beta);
  assert.equal(production.enabled, true);
  assert.equal(production.logs.invocation_logs, true);
  assert.equal(production.traces.enabled, true);
});

/** Every method and path the Worker source registers. */
const collectWorkerRoutes = () => {
  const routes = new Set([...worker.api.matchAll(/'((?:GET|POST|PUT|PATCH|DELETE) \/api\/[^']+)'\s*:/g)].map((m) => m[1]));
  const addIfRoute = (path, method) => routes.add(`${method} ${path}`);
  for (const [, path, method] of worker.api.matchAll(/(?:path|url\.pathname) === '(\/api\/[^']+)' && request\.method === '(GET|POST|PUT|PATCH|DELETE)'/g)) addIfRoute(path, method);
  if (worker.api.includes("url.pathname === '/api/internal/tstm-status-sync'")) addIfRoute('/api/internal/tstm-status-sync', 'POST');
  for (const [, path] of worker.api.matchAll(/const TSTM_ROUTES = new Set\(\[([^\]]+)\]\)/g).flatMap((m) => [...m[1].matchAll(/'([^']+)'/g)].map((x) => [null, x[1]]))) addIfRoute(path, 'GET');
  for (const method of ['GET', 'PATCH', 'DELETE']) addIfRoute('/api/cloud-cycles/:id', method);
  for (const method of ['PATCH', 'DELETE']) addIfRoute('/api/custom-products/:id', method);
  for (const method of ['GET', 'PUT']) addIfRoute('/api/user-records/:type', method);
  for (const method of ['GET', 'DELETE']) addIfRoute('/api/user-records/:type/:id', method);
  return routes;
};

/** Every method and path the VPS modules register. */
const collectVpsRoutes = () => {
  const vpsFiles = ['../server/analytics-app.js', '../server/sentry-tunnel.js', '../server/billingRoutes.js', '../server/capabilities.js', '../server/cloud-cycles.js', '../server/metricsRoutes.js', '../server/tstm.js', '../server/account-lifecycle.js'];
  const routes = new Set();
  for (const file of vpsFiles) {
    const text = source(file);
    for (const [, method, path] of text.matchAll(/(?:app\.)?(get|post|put|patch|delete)\(\s*'(\/api\/[^']+)'/gi)) routes.add(`${method.toUpperCase()} ${path}`);
  }
  return routes;
};

test('the route inventory matches every registered method and path on both backends', () => {
  const shared = [
    'GET /api/health', 'POST /api/sentry-tunnel', 'GET /api/billing/config',
    'POST /api/billing/webhook', 'POST /api/billing/checkout', 'POST /api/billing/portal',
    'GET /api/capabilities/status', 'POST /api/cloud-cycles', 'GET /api/tstm/latest',
    'GET /api/tstm/status', 'GET /api/admin/metrics', 'POST /api/metrics/event',
  ];
  const vpsOnly = ['POST /api/account/delete'];
  const workerOnly = [
    'GET /api/me/bootstrap', 'GET /api/user/settings', 'PUT /api/user/settings',
    'GET /api/user/entitlement', 'GET /api/user/metrics', 'POST /api/beta/claim',
    'GET /api/workflow-awareness', 'PUT /api/workflow-awareness', 'DELETE /api/workflow-awareness',
    'GET /api/custom-products', 'POST /api/custom-products', 'PATCH /api/custom-products/:id',
    'DELETE /api/custom-products/:id', 'POST /api/webhooks/clerk', 'POST /api/internal/tstm-status-sync',
    'GET /api/app-health', 'GET /api/tstm/health', 'POST /api/desktop/sign-in-ticket',
    'GET /api/cloud-cycles', 'GET /api/cloud-cycles/:id', 'PATCH /api/cloud-cycles/:id',
    'DELETE /api/cloud-cycles/:id', 'GET /api/user-records/:type', 'PUT /api/user-records/:type',
    'GET /api/user-records/:type/:id', 'DELETE /api/user-records/:type/:id',
  ];
  const workerRoutes = collectWorkerRoutes();
  const vpsRoutes = collectVpsRoutes();
  const expectedVps = new Set([...shared, ...vpsOnly]);
  const expectedWorker = new Set([...shared, ...workerOnly]);
  assert.deepEqual([...vpsRoutes].sort(), [...expectedVps].sort(), 'VPS registered route inventory');
  assert.deepEqual([...workerRoutes].sort(), [...expectedWorker].sort(), 'Worker registered route inventory');
});

test('custom product slot capacity is 20 on the Worker and in Firestore rules', () => {
  const firestoreRules = source('../firestore.rules');
  const workerLimit = worker.api.match(/const MAX_CUSTOM_PRODUCTS = (\d+);/);
  const firestoreLimit = firestoreRules.match(/'product-20'/);
  assert.ok(workerLimit, 'Worker declares a custom product slot cap');
  assert.equal(Number(workerLimit[1]), 20);
  assert.ok(firestoreLimit, 'Firestore rules include slot 20');
  assert.doesNotMatch(firestoreRules, /'product-21'/);
});
// A fake binding with the same contract as Workers Rate Limiting: one counter per key, refusing past `max`.
const countingLimiter = (max, keys) => {
  const counts = new Map();
  return {
    limit: async ({ key }) => {
      keys.push(key);
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      return { success: count <= max };
    },
  };
};

test('the Worker sentry tunnel refuses envelopes past 120 a minute per client and forwards none of them', async () => {
  const dsn = 'https://abc123@o12345.ingest.sentry.io/98765';
  const keys = [];
  const forwarded = [];
  const env = { SENTRY_BROWSER_DSN: dsn, SENTRY_TUNNEL_RATE_LIMIT: countingLimiter(120, keys) };
  const send = (ip) => handleSentryTunnel(new Request('https://beta.gfcweather.com/api/sentry-tunnel', {
    method: 'POST', headers: { 'cf-connecting-ip': ip }, body: envelopeFor(dsn),
  }), env);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    forwarded.push(String(input));
    return new Response(null, { status: 200 });
  };
  try {
    for (let i = 0; i < 120; i += 1) assert.equal((await send('198.51.100.9')).status, 200, `request ${i + 1}`);
    const refused = await send('198.51.100.9');
    assert.equal(refused.status, 429);
    assert.equal(refused.headers.get('Retry-After'), '60');
    assert.equal(forwarded.length, 120, 'the refused envelope is not forwarded to Sentry');
    assert.equal((await send('203.0.113.20')).status, 200, 'another client has its own budget');
    assert.deepEqual([...new Set(keys)], ['198.51.100.9', '203.0.113.20']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
