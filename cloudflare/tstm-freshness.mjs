/**
 * Auto-TSTM ingestion lateness rules shared by the health endpoint and status sync job.
 *
 * Day 1 uses REFS cycle deadlines: 06Z writes ~2h10 and 18Z ~2h40 after the cycle, plus grace.
 * Temporarily (#2240), 00Z and 12Z are late from 3h45 after the run.
 * Day 2 keeps a flat 25-hour limit on ingestedAt.
 */

export const DAY2_MAX_INGEST_AGE_MS = 25 * 60 * 60 * 1000;
export const DAY1_GRACE_MS = 45 * 60 * 1000;
const CLOCK_SKEW_MS = 5 * 60 * 1000;

/** UTC cycle hours for REFS Day 1 publishes. */
export const REFS_DAY1_CYCLE_HOURS = [0, 6, 12, 18];

const LONG_WRITE_OFFSET_MS = (2 * 60 + 40) * 60 * 1000;
const SHORT_WRITE_OFFSET_MS = (2 * 60 + 10) * 60 * 1000;
// Temporary (#2240): 3h45 after the run, while saved REFS SPC finish times are compared.
const TEMPORARY_LATE_OFFSET_MS = (3 * 60 + 45) * 60 * 1000;
const LATE_OFFSET_MS_BY_HOUR = {
  0: TEMPORARY_LATE_OFFSET_MS,
  6: SHORT_WRITE_OFFSET_MS + DAY1_GRACE_MS,
  12: TEMPORARY_LATE_OFFSET_MS,
  18: LONG_WRITE_OFFSET_MS + DAY1_GRACE_MS,
};

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * @param {number} hourUtc
 * @returns {number}
 */
const lateOffsetMs = (hourUtc) => {
  const offset = LATE_OFFSET_MS_BY_HOUR[hourUtc];
  if (offset === undefined) throw new RangeError(`No REFS late offset configured for ${hourUtc}Z`);
  return offset;
};

/**
 * UTC midnight for the calendar day containing `ms`.
 *
 * @param {number} ms
 * @returns {number}
 */
const utcMidnightMs = (ms) => {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
};

/**
 * Start time of one REFS cycle on the UTC day that contains `dayMidnightMs`.
 *
 * @param {number} dayMidnightMs
 * @param {number} hourUtc
 * @returns {number}
 */
const cycleStartOnDay = (dayMidnightMs, hourUtc) => dayMidnightMs + hourUtc * HOUR_MS;

/**
 * The newest REFS cycle whose late deadline has passed by `nowMs`,
 * or null when no cycle deadline has passed yet.
 *
 * @param {number} nowMs
 * @returns {number|null} Cycle start time in milliseconds.
 */
export const newestDueDay1CycleStartMs = (nowMs) => {
  if (!Number.isFinite(nowMs)) return null;
  const todayMidnight = utcMidnightMs(nowMs);
  let newest = null;
  for (let dayOffset = -2; dayOffset <= 0; dayOffset += 1) {
    const dayMidnight = todayMidnight + dayOffset * DAY_MS;
    for (const hour of REFS_DAY1_CYCLE_HOURS) {
      const cycleStart = cycleStartOnDay(dayMidnight, hour);
      const deadline = cycleStart + lateOffsetMs(hour);
      if (deadline <= nowMs && (newest === null || cycleStart > newest)) newest = cycleStart;
    }
  }
  return newest;
};

/**
 * @param {number} runMs Stored model run time.
 * @param {number} nowMs Current time.
 * @returns {boolean}
 */
export const isDay1RunLate = (runMs, nowMs) => {
  if (!Number.isFinite(runMs) || !Number.isFinite(nowMs)) return true;
  if (runMs > nowMs + CLOCK_SKEW_MS) return true;
  const dueCycle = newestDueDay1CycleStartMs(nowMs);
  if (dueCycle === null) return false;
  return runMs < dueCycle;
};

/**
 * @param {number} ingestedAtMs
 * @param {number} nowMs
 * @returns {boolean}
 */
export const isDay2IngestionLate = (ingestedAtMs, nowMs) => {
  if (!Number.isFinite(ingestedAtMs) || !Number.isFinite(nowMs)) return true;
  if (ingestedAtMs > nowMs + CLOCK_SKEW_MS) return true;
  return nowMs - ingestedAtMs > DAY2_MAX_INGEST_AGE_MS;
};