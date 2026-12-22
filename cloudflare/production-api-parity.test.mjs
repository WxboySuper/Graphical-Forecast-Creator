import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { handleHealthCheck } from './beta-worker-observability.mjs';
import { parseSentryDsn, parseSentryEnvelopeDsn } from './beta-sentry-utils.mjs';

// Parity between the Clerk+D1 Worker (the production target) and the VPS API it replaces.
// Behaviour is compared where both sides export a pure helper. Constants that only exist inside a module are
// pinned against their source. Gaps that #1910 must close are `todo`: they report as todo, not as failures.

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

test('Sentry DSN region labels match the VPS two-letter rule', { todo: 'Worker regex accepts any region label, VPS accepts two letters only. Track in #1910.' }, () => {
  const dsn = 'https://abc123@o12345.ingest.us-east.sentry.io/98765';
  assert.equal(parseSentryDsn(dsn), null);
  assert.equal(vpsTunnel.parseSentryDsnString(dsn), null);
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
test('outside Auto-TSTM the API is same-origin on both sides, so neither answers with CORS headers', async () => {
  assert.equal((await health(d1())).headers.get('Access-Control-Allow-Origin'), null);
  assert.ok(!has(vps.analytics, /require\('cors'\)|app\.use\(cors/), 'VPS app mounts no CORS middleware');
  assert.ok(!has(worker.api, /Access-Control-Allow-Origin/), 'Worker entry sets no Access-Control-Allow-Origin');
  assert.ok(!has(worker.api, /CORS_ALLOWED_ORIGINS/), 'Worker entry does not read the CORS allowlist');
});

test('the VPS rate limits that the Worker must match are pinned in source', () => {
  assert.ok(has(vps.tunnel, /windowMs: 60 \* 1000,\n\s+max: 120,/), 'Sentry tunnel 120 per minute');
  assert.ok(has(vps.cloudCycles, /rateLimit\(\{ windowMs: 60 \* 1000, max: 30,/), 'cloud-cycle save 30 per minute');
  assert.ok(has(vps.billing, /createBillingRateLimitMiddleware\(5\)/), 'checkout 5 per window');
});

test('the Worker enforces the VPS rate limits', { todo: 'The Worker has no rate limiting yet. Sentry tunnel 120/min, cloud-cycle save 30/min and checkout 5/min need a Worker-side limit. Track in #1910.' }, () => {
  assert.ok(has(worker.api, /RATE_LIMIT|rateLimit/));
  assert.ok(has(worker.observability, /RATE_LIMIT|rateLimit/));
});
