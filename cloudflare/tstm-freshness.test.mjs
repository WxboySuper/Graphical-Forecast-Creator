import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DAY2_MAX_INGEST_AGE_MS,
  isDay1RunLate,
  isDay2IngestionLate,
  newestDueDay1CycleStartMs,
} from './tstm-freshness.mjs';

const ms = (iso) => Date.parse(iso);
const h = (hours) => hours * 60 * 60 * 1000;

test('Day 2 still uses a flat 25-hour ingestedAt limit', () => {
  const now = ms('2026-06-15T15:00:00Z');
  assert.equal(isDay2IngestionLate(ms('2026-06-14T14:00:00.001Z'), now), false);
  assert.equal(isDay2IngestionLate(ms('2026-06-14T13:59:59Z'), now), true);
  assert.equal(DAY2_MAX_INGEST_AGE_MS, 25 * h(1));
});

test('Day 1 is not late before the newest due cycle deadline passes', () => {
  const now = ms('2026-06-15T08:44:00Z');
  const due = newestDueDay1CycleStartMs(now);
  assert.equal(due, ms('2026-06-15T00:00:00Z'));
  assert.equal(isDay1RunLate(ms('2026-06-15T00:00:00Z'), now), false);
});

test('Day 1 is not late just before usual write plus 45-minute grace', () => {
  const now = ms('2026-06-15T08:54:59Z');
  assert.equal(newestDueDay1CycleStartMs(now), ms('2026-06-15T00:00:00Z'));
  assert.equal(isDay1RunLate(ms('2026-06-15T00:00:00Z'), now), false);
});

test('Day 1 is late about 75 minutes after the usual 06Z write', () => {
  const now = ms('2026-06-15T09:25:00Z');
  assert.equal(newestDueDay1CycleStartMs(now), ms('2026-06-15T06:00:00Z'));
  assert.equal(isDay1RunLate(ms('2026-06-15T00:00:00Z'), now), true);
  assert.equal(isDay1RunLate(ms('2026-06-15T06:00:00Z'), now), false);
});

// Temporary (#2240): 00Z and 12Z are due 3h45 after the run, which is 9:45 PM and 9:45 AM CST.
for (const [label, run, previousRun, deadline] of [
  ['00Z', '2026-12-22T00:00:00Z', '2026-12-21T18:00:00Z', '2026-12-22T03:45:00Z'],
  ['12Z', '2026-12-22T12:00:00Z', '2026-12-22T06:00:00Z', '2026-12-22T15:45:00Z'],
]) {
  test(`Day 1 ${label} cycle is late from 3h45 after the run`, () => {
    const before = ms(deadline) - 60 * 1000;
    assert.equal(newestDueDay1CycleStartMs(before), ms(previousRun));
    assert.equal(isDay1RunLate(ms(previousRun), before), false);
    assert.equal(newestDueDay1CycleStartMs(ms(deadline)), ms(run));
    assert.equal(isDay1RunLate(ms(previousRun), ms(deadline)), true);
    assert.equal(isDay1RunLate(ms(run), ms(deadline)), false);
  });
}

test('Day 1 06Z cycle deadline boundary uses 2h10 plus grace', () => {
  const before = ms('2026-06-15T08:54:59Z');
  assert.equal(newestDueDay1CycleStartMs(before), ms('2026-06-15T00:00:00Z'));
  const after = ms('2026-06-15T08:55:00Z');
  assert.equal(newestDueDay1CycleStartMs(after), ms('2026-06-15T06:00:00Z'));
});

test('Day 1 18Z cycle deadline boundary uses 2h40 plus grace', () => {
  const before = ms('2026-06-15T21:24:59Z');
  assert.equal(newestDueDay1CycleStartMs(before), ms('2026-06-15T12:00:00Z'));
  const after = ms('2026-06-15T21:25:00Z');
  assert.equal(newestDueDay1CycleStartMs(after), ms('2026-06-15T18:00:00Z'));
});

test('invalid Day 1 run timestamps count as late', () => {
  assert.equal(isDay1RunLate(Number.NaN, ms('2026-06-15T15:00:00Z')), true);
  assert.equal(isDay1RunLate(ms('2026-06-15T12:00:00Z'), Number.NaN), true);
});

test('Day 1 treats future run timestamps beyond clock skew as late', () => {
  const now = ms('2026-06-15T15:00:00Z');
  assert.equal(isDay1RunLate(now + 6 * 60 * 1000, now), true);
  assert.equal(isDay1RunLate(now + 4 * 60 * 1000, now), false);
});

test('invalid Day 2 ingestedAt timestamps count as late', () => {
  assert.equal(isDay2IngestionLate(Number.NaN, ms('2026-06-15T15:00:00Z')), true);
});

test('Day 1 due-cycle lookup crosses UTC midnight', () => {
  const now = ms('2026-06-16T01:00:00Z');
  assert.equal(newestDueDay1CycleStartMs(now), ms('2026-06-15T18:00:00Z'));
  assert.equal(isDay1RunLate(ms('2026-06-15T12:00:00Z'), now), true);
  assert.equal(isDay1RunLate(ms('2026-06-15T18:00:00Z'), now), false);
});