import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { STRIPE_CLEANUP_CRON } from './beta-clerk-d1-worker.mjs';

/** A D1 binding that fails the test if a frozen Worker touches it. */
const untouchable = () => ({
  calls: 0,
  prepare() { this.calls += 1; throw new Error('D1 touched during a write freeze'); },
  batch() { this.calls += 1; throw new Error('D1 touched during a write freeze'); },
});
const frozenEnv = () => ({ GFC_WRITE_FREEZE: 'true', DB: untouchable() });
const call = (env, method, path) => worker.fetch(new Request(`https://app.example${path}`, { method }), env, { waitUntil() {} });

test('a frozen Worker refuses writes, webhooks and account reads with a retryable 503', async () => {
  for (const [method, path] of [
    ['POST', '/api/cloud-cycles'], ['PATCH', '/api/cloud-cycles/a'], ['DELETE', '/api/cloud-cycles/a'],
    ['POST', '/api/billing/webhook'], ['POST', '/api/webhooks/clerk'], ['POST', '/api/internal/tstm-status-sync'],
    // Signing in can create or migrate rows, so account reads wait too.
    ['GET', '/api/me/bootstrap'], ['GET', '/api/cloud-cycles'],
  ]) {
    const env = frozenEnv();
    const response = await call(env, method, path);
    assert.equal(response.status, 503, `${method} ${path}`);
    assert.equal(response.headers.get('Retry-After'), '300');
    assert.equal((await response.json()).code, 'write_freeze');
    assert.equal(env.DB.calls, 0);
  }
});

test('a frozen Worker still answers public reads and keeps error reporting open', async () => {
  assert.equal((await call(frozenEnv(), 'GET', '/api/billing/config')).status, 200);
  const tunnel = await call(frozenEnv(), 'POST', '/api/sentry-tunnel');
  assert.notEqual((await tunnel.clone().json().catch(() => ({}))).code, 'write_freeze');
});

test('a frozen Worker skips scheduled jobs', async () => {
  const env = frozenEnv();
  await worker.scheduled({ cron: STRIPE_CLEANUP_CRON }, env, { waitUntil() {} });
  assert.equal(env.DB.calls, 0);
});

test('the freeze is off unless switched on explicitly', async () => {
  for (const value of [undefined, '', 'false', '0']) {
    const response = await call({ GFC_WRITE_FREEZE: value }, 'POST', '/api/cloud-cycles');
    assert.equal(response.status, 401, String(value));
  }
});
