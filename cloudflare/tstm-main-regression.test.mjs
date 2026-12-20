import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyTstmHealth, healthHttpStatus } from './tstm-health-logic.mjs';

/** Flat age limits from origin/main before schedule-aware Day 1 lateness. */
const LEGACY_MAX_INGEST_AGE_MS = { 1: 7 * 60 * 60 * 1000, 2: 25 * 60 * 60 * 1000 };

/** Replicates origin/main `freshnessFailure` in cloudflare/tstm-worker.mjs (flat age limits). */
const legacyFreshnessFailure = (day, entry, now) => {
  const ingestedAt = Date.parse(entry.ingestedAt);
  if (!Number.isFinite(ingestedAt)) return `tstm.day${day}.ingestion_stale`;
  if (ingestedAt > now + 5 * 60_000) return `tstm.day${day}.ingestion_stale`;
  if (now - ingestedAt > LEGACY_MAX_INGEST_AGE_MS[day]) return `tstm.day${day}.ingestion_stale`;
  return null;
};

const legacyHealthStatus = (entries, now) => {
  const failing = entries.map(([day, entry]) => {
    if (!entry.available || entry.stale !== false) return `tstm.day${day}.${entry.reason ?? 'unavailable'}`;
    return legacyFreshnessFailure(day, entry, now);
  }).filter(Boolean);
  return failing.length === 0 ? 200 : 503;
};

test('legacy main marked late-only ingestion as 503 but the new health contract is 200', () => {
  const entries = [
    [1, { available: true, stale: false, run: '2026-06-15T12:00:00Z', ingestedAt: '2026-06-15T14:40:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-14T12:00:00Z' }],
  ];
  const now = Date.parse('2026-06-15T15:00:00Z');
  assert.equal(legacyHealthStatus(entries, now), 503);
  assert.equal(healthHttpStatus(classifyTstmHealth(entries, now)), 200);
});

test('legacy main missed schedule-based Day 1 lateness that the new run-time check catches', () => {
  const entries = [
    [1, { available: true, stale: false, run: '2026-06-15T00:00:00Z', ingestedAt: '2026-06-15T08:30:00Z' }],
    [2, { available: true, stale: false, run: '2026-06-15T06:00:00Z', ingestedAt: '2026-06-15T08:30:00Z' }],
  ];
  const now = Date.parse('2026-06-15T09:25:00Z');
  assert.equal(legacyFreshnessFailure(1, entries[0][1], now), null);
  assert.deepEqual(classifyTstmHealth(entries, now).lateFailures, ['tstm.day1.ingestion_stale']);
});