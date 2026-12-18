/**
 * Classifies Auto-TSTM cache health into availability outages vs late-ingestion degradation.
 */

import { isDay1RunLate, isDay2IngestionLate } from './tstm-freshness.mjs';

/**
 * @param {object} entry
 * @returns {string}
 */
const entryReason = (entry) => (entry.reason ? entry.reason : 'unavailable');

/**
 * @param {number} day
 * @param {object} entry
 * @returns {string|null}
 */
export const availabilityFailure = (day, entry) => {
  if (!entry.available) return `tstm.day${day}.${entryReason(entry)}`;
  if (entry.stale !== false) return `tstm.day${day}.${entryReason(entry)}`;
  return null;
};

/**
 * @param {number} day
 * @param {object} entry
 * @param {number} now
 * @returns {string|null}
 */
export const ingestionLateFailure = (day, entry, now) => {
  if (!entry.available || entry.stale !== false) return null;
  if (day === 1) {
    const runMs = Date.parse(entry.run);
    if (!isDay1RunLate(runMs, now)) return null;
    return `tstm.day1.ingestion_stale`;
  }
  if (day === 2) {
    const ingestedAt = Date.parse(entry.ingestedAt);
    if (!isDay2IngestionLate(ingestedAt, now)) return null;
    return `tstm.day2.ingestion_stale`;
  }
  return null;
};

/**
 * @param {Array<[number, object]>} entries
 * @param {number} now
 */
export const classifyTstmHealth = (entries, now) => {
  const outageFailures = [];
  const lateFailures = [];
  for (const [day, entry] of entries) {
    const availability = availabilityFailure(day, entry);
    if (availability) {
      outageFailures.push(availability);
      continue;
    }
    const late = ingestionLateFailure(day, entry, now);
    if (late) lateFailures.push(late);
  }
  return {
    outageFailures,
    lateFailures,
    allFailures: [...outageFailures, ...lateFailures],
    lateOnly: outageFailures.length === 0 && lateFailures.length > 0,
    healthy: outageFailures.length === 0 && lateFailures.length === 0,
  };
};

/**
 * @param {object} classification
 * @returns {object}
 */
export const healthJsonBody = (classification) => {
  if (classification.healthy) return { ok: true };
  if (classification.lateOnly) return { ok: true, stale: true, late: classification.lateFailures };
  return { ok: false, failing: classification.allFailures };
};

/**
 * @param {object} classification
 * @returns {number}
 */
export const healthHttpStatus = (classification) => {
  if (classification.healthy || classification.lateOnly) return 200;
  return 503;
};

/**
 * @param {object} classification
 * @returns {number}
 */
export const healthCacheTtlSeconds = (classification) => (classification.healthy ? 60 : 5);