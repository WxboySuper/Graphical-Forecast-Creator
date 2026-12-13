import test from 'node:test';
import assert from 'node:assert/strict';
import { assignFilesToWindows, splitAuditWindows } from './opencode-changelog-audit-windows.mjs';

/** Newest-first log lines for commits c<count> down to c1. */
const log = (count) => Array.from({ length: count }, (_, index) => `c${count - index}\tsubject ${count - index}`);

test('keeps a range within one group as a single window', () => {
  const windows = splitAuditWindows(log(3), 'base', { size: 3 });
  assert.deepEqual(windows, [{ base: 'base', head: 'c3', commits: log(3) }]);
});

test('splits a longer range into consecutive oldest-first windows that cover every commit', () => {
  const windows = splitAuditWindows(log(7), 'base', { size: 3 });
  assert.deepEqual(windows.map(({ base, head }) => [base, head]), [['base', 'c3'], ['c3', 'c6'], ['c6', 'c7']]);
  assert.deepEqual([...windows].reverse().flatMap(({ commits }) => commits), log(7));
});

test('returns null when the range needs more windows than allowed', () => {
  assert.equal(splitAuditWindows(log(7), 'base', { size: 3, maxWindows: 2 }), null);
});

test('assigns each net change to the last group that touched it', () => {
  const touched = [['kept.ts', 'edited-twice.ts', 'restored.ts'], ['edited-twice.ts', 'restored.ts']];
  assert.deepEqual(assignFilesToWindows(['edited-twice.ts', 'kept.ts'], touched), [['kept.ts'], ['edited-twice.ts']]);
});
