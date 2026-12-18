import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DAY1_GRACE_MS,
  DAY2_MAX_INGEST_AGE_MS,
  isDay1RunLate,
  isDay2IngestionLate,
  newestDueDay1CycleStartMs,
} from './tstm-freshness.mjs';

const ms = (iso) => Date.parse(iso);
const h = (hours) => hours * 60 * 60 * 1000;
const m = (minutes) => minutes * 60 * 1000;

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

test('Day 1 uses longer offsets for 00Z and 18Z cycles', () => {
  const before = ms('2026-06-15T03:24:59Z');
  assert.equal(newestDueDay1CycleStartMs(before), ms('2026-06-14T18:00:00Z'));
  const after = ms('2026-06-15T03:25:00Z');
  assert.equal(newestDueDay1CycleStartMs(after), ms('2026-06-15T00:00:00Z'));
  const offset00 = m(160) + DAY1_GRACE_MS;
  assert.equal(offset00, m(205));
});

test('Day 1 uses shorter offsets for 06Z and 12Z cycles', () => {
  const before = ms('2026-06-15T08:54:59Z');
  assert.equal(newestDueDay1CycleStartMs(before), ms('2026-06-15T00:00:00Z'));
  const after = ms('2026-06-15T08:55:00Z');
  assert.equal(newestDueDay1CycleStartMs(after), ms('2026-06-15T06:00:00Z'));
  const offset06 = m(130) + DAY1_GRACE_MS;
  assert.equal(offset06, m(175));
});

test('Day 1 12Z cycle deadline boundary uses 2h10 plus grace', () => {
  const before = ms('2026-06-15T14:54:59Z');
  assert.equal(newestDueDay1CycleStartMs(before), ms('2026-06-15T06:00:00Z'));
  const after = ms('2026-06-15T14:55:00Z');
  assert.equal(newestDueDay1CycleStartMs(after), ms('2026-06-15T12:00:00Z'));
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