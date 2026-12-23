import test from 'node:test';
import assert from 'node:assert/strict';
import { BODY_LIMITS, readLimitedBody } from './beta-worker-utils.mjs';

// The VPS express.json limits are 8kb, 2kb and 800kb, and express counts a kilobyte as 1024 bytes.
test('body caps match the VPS express.json limits for billing, metrics events and cloud-cycle saves', () => {
  assert.deepEqual(BODY_LIMITS, {
    billing: 8 * 1024,
    metricsEvent: 2 * 1024,
    cloudCycleSave: 800 * 1024,
  });
  assert.equal(BODY_LIMITS.billing, 8192);
  assert.equal(BODY_LIMITS.metricsEvent, 2048);
  assert.equal(BODY_LIMITS.cloudCycleSave, 819200);
});

for (const [name, limit] of Object.entries({ billing: 8192, metricsEvent: 2048 })) {
  test(`a ${name} body exactly at its cap is read, and one byte over is refused`, async () => {
    const atLimit = new Request('https://beta.gfcweather.com/api/x', { method: 'POST', body: new Uint8Array(limit) });
    assert.equal((await readLimitedBody(atLimit, limit)).byteLength, limit);
    const overLimit = new Request('https://beta.gfcweather.com/api/x', { method: 'POST', body: new Uint8Array(limit + 1) });
    assert.equal(await readLimitedBody(overLimit, limit), null);
  });
}
