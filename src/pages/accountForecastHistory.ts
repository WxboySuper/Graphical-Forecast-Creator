/**
 * Forecasts the account still has: the device's saved cycles and forecast
 * ledger, plus the signed-in user's cloud cycles. One record per workspace and
 * forecast cycle date, so a forecast saved both ways counts once. Pure apart
 * from reading the device ledger; no network and no Year in Forecasting code.
 */
import type { CloudCycleMetadata } from '../types/cloudCycles';
import type { SavedCycle } from '../store/forecastSlice';
import { resolveForecastWorkspaceId } from '../config/forecastWorkspaces';
import { buildLedgerEntry, clearedForecastEntries, loadForecastLedger, type ForecastLedgerEntry } from '../utils/forecastLedger';
import { isWithinHistoryRetention } from '../utils/historyRetention';

export interface AccountForecast {
  /** `workspaceId|yyyy-mm-dd`, the same key the forecast ledger uses. */
  key: string;
  /** Forecast cycle date (yyyy-mm-dd). */
  date: string;
  /** Epoch milliseconds of the latest copy, used to pick one copy per key. */
  savedAt: number;
  /** Outlook days covered; zero when the source does not record it. */
  forecastDays: number;
  source: 'device' | 'cloud';
}

export interface AccountForecastHistory {
  /** One record per forecast the account still has, device and cloud combined. */
  forecasts: AccountForecast[];
  /** Forecast count per cycle date, each workspace's forecast counted once. */
  countsByDate: Map<string, number>;
  /** Cloud copies with no device copy. Device totals add these on top of their own numbers. */
  cloudOnly: AccountForecast[];
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const forecastKey = (workspaceId: string, date: string): string => `${workspaceId}|${date}`;

const toEpoch = (value: string): number => {
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : 0;
};

/**
 * Keeps the latest copy per forecast key. A later cleared save therefore beats
 * an earlier save of the same forecast, as it does in the ledger.
 */
const latestPerKey = <T extends AccountForecast>(records: T[]): T[] => {
  const byKey = new Map<string, T>();
  records.forEach((record) => {
    const current = byKey.get(record.key);
    if (!current || record.savedAt >= current.savedAt) byKey.set(record.key, record);
  });
  return Array.from(byKey.values());
};

/**
 * Device forecasts: the retained ledger, saved cycles that hold a forecast, and
 * cleared saves. The latest copy decides, so a cleared save removes the
 * forecast. A forecast deleted from the device drops out of the ledger and the
 * saved cycles, so it is not counted here.
 */
export const readDeviceForecasts = (userId: string, savedCycles: SavedCycle[]): AccountForecast[] => {
  const ledger = loadForecastLedger(userId).filter((entry) => isWithinHistoryRetention(entry.savedAt));
  const fromSaved = savedCycles.flatMap((cycle) => {
    const entry = buildLedgerEntry(cycle);
    return entry ? [entry] : [];
  });
  const entries: ForecastLedgerEntry[] = [...ledger, ...fromSaved, ...clearedForecastEntries(savedCycles)];
  return latestPerKey(entries.map((entry) => ({
    key: forecastKey(entry.workspaceId, entry.date),
    date: entry.date,
    savedAt: toEpoch(entry.savedAt),
    forecastDays: 0,
    source: 'device' as const,
    holdsForecast: Object.keys(entry.days).length > 0,
  }))).filter((record) => record.holdsForecast).map((record) => ({
    key: record.key,
    date: record.date,
    savedAt: record.savedAt,
    forecastDays: record.forecastDays,
    source: record.source,
  }));
};

/** Cloud forecasts from metadata only, so listing them never downloads payloads. */
export const cloudForecasts = (cycles: readonly Partial<CloudCycleMetadata>[]): AccountForecast[] => latestPerKey(
  cycles.flatMap((cycle) => {
    if (typeof cycle.cycleDate !== 'string' || !DATE_PATTERN.test(cycle.cycleDate)) return [];
    return [{
      key: forecastKey(resolveForecastWorkspaceId(cycle.workspaceId), cycle.cycleDate),
      date: cycle.cycleDate,
      savedAt: toEpoch(cycle.updatedAt ?? cycle.createdAt ?? ''),
      forecastDays: Number.isFinite(cycle.forecastDays) ? Math.max(0, cycle.forecastDays as number) : 0,
      source: 'cloud' as const,
    }];
  }),
);

/** Combines device and cloud records. Pass an empty cloud list for accounts without premium. */
export const combineAccountForecasts = (
  device: AccountForecast[],
  cloud: AccountForecast[],
): AccountForecastHistory => {
  const deviceKeys = new Set(device.map((record) => record.key));
  const forecasts = latestPerKey([...device, ...cloud]);
  const countsByDate = new Map<string, number>();
  forecasts.forEach(({ date }) => countsByDate.set(date, (countsByDate.get(date) ?? 0) + 1));
  return {
    forecasts,
    countsByDate,
    cloudOnly: latestPerKey(cloud).filter((record) => !deviceKeys.has(record.key)),
  };
};
