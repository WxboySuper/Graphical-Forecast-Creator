/**
 * Retention window shared by the local history that feeds the Year in
 * Forecasting report: about 13 months, so a full calendar year is still on the
 * device when the report is built.
 */
export const HISTORY_RETENTION_DAYS = 396;

/** True when an ISO timestamp is inside the retention window. Unreadable timestamps are not. */
export const isWithinHistoryRetention = (timestamp: string, now: number = Date.now()): boolean =>
  now - Date.parse(timestamp) <= HISTORY_RETENTION_DAYS * 86_400_000;
