'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { runStartupWrites } = require('./startup-writes');

const countingCapability = () => {
  const calls = { count: 0 };
  return { calls, ensureCapability: async () => { calls.count += 1; return 'written'; } };
};

test('the boot write is skipped while the freeze is on', async () => {
  const { calls, ensureCapability } = countingCapability();
  const result = await runStartupWrites({ env: { GFC_WRITE_FREEZE: 'true' }, ensureCapability });
  assert.deepEqual(result, { skipped: true, reason: 'write_freeze' });
  assert.equal(calls.count, 0);
});

test('the boot write runs when the switch is absent', async () => {
  const { calls, ensureCapability } = countingCapability();
  assert.equal(await runStartupWrites({ env: {}, ensureCapability }), 'written');
  assert.equal(calls.count, 1);
});
