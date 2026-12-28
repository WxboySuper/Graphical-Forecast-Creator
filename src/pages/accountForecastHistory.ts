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
}

/** Forecasts and saves counted for the lifetime totals. */
export interface AccountLifetimeTotals {
  forecasts: number;
  cycles: number;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Identifies one forecast: its workspace and forecast cycle date. */
export const forecastKey = (workspaceId: string, date: string): string => `${workspaceId}|${date}`;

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

/**
 * A cloud save with no forecast days, outlooks or features is blank, like an
 * empty device save, so it is not forecast activity. Metadata missing a count
 * reads as zero, so only all-zero metadata counts as blank.
 */
const isBlankCloudSave = (cycle: Partial<CloudCycleMetadata>): boolean => (
  (cycle.forecastDays ?? 0) <= 0 && (cycle.totalOutlooks ?? 0) <= 0 && (cycle.totalFeatures ?? 0) <= 0
);

/** Cloud forecasts from metadata only, so listing them never downloads payloads. */
export const cloudForecasts = (cycles: readonly Partial<CloudCycleMetadata>[]): AccountForecast[] => latestPerKey(
  cycles.flatMap((cycle) => {
    if (typeof cycle.cycleDate !== 'string' || !DATE_PATTERN.test(cycle.cycleDate)) return [];
    if (isBlankCloudSave(cycle)) return [];
    return [{
      key: forecastKey(resolveForecastWorkspaceId(cycle.workspaceId), cycle.cycleDate),
      date: cycle.cycleDate,
      savedAt: toEpoch(cycle.updatedAt ?? cycle.createdAt ?? ''),
      forecastDays: Number.isFinite(cycle.forecastDays) ? Math.max(0, cycle.forecastDays as number) : 0,
      source: 'cloud' as const,
    }];
  }),
);

/** Combines device and cloud records for the activity grid. Pass an empty cloud list for accounts without premium. */
export const combineAccountForecasts = (
  device: AccountForecast[],
  cloud: AccountForecast[],
): AccountForecastHistory => {
  const forecasts = latestPerKey([...device, ...cloud]);
  const countsByDate = new Map<string, number>();
  forecasts.forEach(({ date }) => countsByDate.set(date, (countsByDate.get(date) ?? 0) + 1));
  return { forecasts, countsByDate };
};

export interface LifetimeTotalsInput {
  /** The device's own lifetime counters, or the saved cycles when they are missing. */
  base: AccountLifetimeTotals;
  /** The forecast open in the editor, with its outlook days (zero when blank). */
  openForecast: { key: string; forecastDays: number };
  /** Keys of the forecasts the device still holds, whose saves are already in `base`. */
  deviceKeys: ReadonlySet<string>;
  /** Cloud forecasts the account has been seen with, including ones since deleted. */
  sightings: readonly { key: string; forecastDays: number }[];
}

/**
 * Lifetime totals for the account page. Each forecast counts once:
 * - the open forecast adds its days, unless the device already holds a save of it;
 * - a cloud copy with no device copy adds its days and one cycle;
 * - a cloud copy of the open forecast adds only the days beyond the open copy.
 * Nothing here is recomputed from the live cloud list, so deleting a cloud save never lowers a total.
 */
export const combineLifetimeTotals = ({ base, openForecast, deviceKeys, sightings }: LifetimeTotalsInput): AccountLifetimeTotals => {
  const openDays = deviceKeys.has(openForecast.key) ? 0 : openForecast.forecastDays;
  return sightings.reduce<AccountLifetimeTotals>((totals, sighting) => {
    if (deviceKeys.has(sighting.key)) return totals;
    const extraDays = sighting.key === openForecast.key
      ? Math.max(0, sighting.forecastDays - openForecast.forecastDays)
      : sighting.forecastDays;
    return { forecasts: totals.forecasts + extraDays, cycles: totals.cycles + 1 };
  }, { forecasts: base.forecasts + openDays, cycles: base.cycles });
};
