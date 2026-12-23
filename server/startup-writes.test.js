'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { runStartupWrites } = require('./startup-writes');

const countingWriter = () => {
  const calls = { count: 0 };
  const ensureCapability = async () => {
    calls.count += 1;
    return { enabled: true, skipped: false };
  };
  return { calls, ensureCapability };
};

test('the boot capability write runs when the write freeze is off', async () => {
  const { calls, ensureCapability } = countingWriter();
  const result = await runStartupWrites({ env: {}, ensureCapability });
  assert.equal(calls.count, 1);
  assert.deepEqual(result, { enabled: true, skipped: false });
});

test('the boot capability write is skipped while the write freeze is on, so a restart cannot write during the window', async () => {
  const { calls, ensureCapability } = countingWriter();
  const result = await runStartupWrites({ env: { GFC_WRITE_FREEZE: 'true' }, ensureCapability });
  assert.equal(calls.count, 0);
  assert.deepEqual(result, { skipped: true, reason: 'write_freeze' });
});
