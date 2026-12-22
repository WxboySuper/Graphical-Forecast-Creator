import test from 'node:test';
import assert from 'node:assert/strict';
import { isRateLimited } from './beta-worker-rate-limit.mjs';

test('a missing rate limit binding allows the request and says so in the logs', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  assert.equal(await isRateLimited({}, 'SENTRY_TUNNEL_RATE_LIMIT', 'key'), false);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], /SENTRY_TUNNEL_RATE_LIMIT/);
});
