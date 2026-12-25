/**
 * Retention window shared by the local history that feeds the Year in
 * Forecasting report: about 13 months, so a full calendar year is still on the
 * device when the report is built. The 2026 recap year is kept whole, so the
 * 2026 report does not lose its early months during 2027.
 */
export const HISTORY_RETENTION_DAYS = 396;

// Matches the fixed recap year. A later recap has to move or add its own year here.
const KEPT_HISTORY_YEAR = 2026;

/** True when an ISO timestamp is from the kept year or inside the retention window. Unreadable timestamps are not. */
export const isWithinHistoryRetention = (timestamp: string, now: number = Date.now()): boolean => {
  const time = Date.parse(timestamp);
  return new Date(time).getFullYear() === KEPT_HISTORY_YEAR || now - time <= HISTORY_RETENTION_DAYS * 86_400_000;
};
