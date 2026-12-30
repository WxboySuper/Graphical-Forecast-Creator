/**
 * Forecast ledger: a tiny record of each saved forecast that outlives the
 * saved-cycle limit, kept for the Year in Forecasting report (#1858). There is
 * one entry per workspace and forecast date, so saving a forecast again updates
 * its entry instead of counting it twice. It holds no geometry, only which days
 * and hazards were drawn and a coarse position for each.
 */
import type { Feature } from 'geojson';
import type { SavedCycle } from '../store/forecastSlice';
import { INITIAL_CYCLE_DATE } from '../store/forecastStateFactory';
import { resolveForecastWorkspaceId, type ForecastWorkspaceId } from '../config/forecastWorkspaces';
import type { DayType, OutlookDay, OutlookType } from '../types/outlooks';
import { isWithinHistoryRetention } from './historyRetention';
import { getLocalCalendarDate } from './localDate';
import { getScopedStorageKey, getStorageScope } from './storageScope';

const LEDGER_KEY = 'gfc-forecast-ledger-v1';

export type LedgerHazard = OutlookType | 'custom';
/** Longitude and latitude, rounded to one decimal place. */
export type LedgerPoint = [number, number];

export interface LedgerDay {
  outlooks: number;
  hazards: Partial<Record<LedgerHazard, LedgerPoint | null>>;
}

export interface ForecastLedgerEntry {
  /** Forecast date (yyyy-mm-dd). */
  date: string;
  workspaceId: ForecastWorkspaceId;
  /** Timestamp of the latest save. */
  savedAt: string;
  days: Partial<Record<DayType, LedgerDay>>;
}

/** Widens a [west, south, east, north] box to cover every position in a GeoJSON coordinate tree. */
const extendBounds = (coordinates: unknown, bounds: number[]): void => {
  if (!Array.isArray(coordinates)) return;
  const [lon, lat] = coordinates;
  if (typeof lon === 'number' && typeof lat === 'number') {
    bounds[0] = Math.min(bounds[0], lon);
    bounds[1] = Math.min(bounds[1], lat);
    bounds[2] = Math.max(bounds[2], lon);
    bounds[3] = Math.max(bounds[3], lat);
    return;
  }
  coordinates.forEach((child) => extendBounds(child, bounds));
};

/** Returns the average of the features' bounding-box centres. */
const coarseCenter = (features: Feature[]): LedgerPoint | null => {
  const centers = features.flatMap((feature) => {
    const bounds = [Infinity, Infinity, -Infinity, -Infinity];
    extendBounds((feature?.geometry as { coordinates?: unknown } | undefined)?.coordinates, bounds);
    return Number.isFinite(bounds[0]) ? [[(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]] : [];
  });
  if (centers.length === 0) return null;
  /** Averages one axis of the feature centers, rounded to one decimal place. */
  const average = (axis: number): number =>
    Math.round((centers.reduce((total, center) => total + center[axis], 0) / centers.length) * 10) / 10;
  return [average(0), average(1)];
};

/** Counts outlooks and finds a coarse center per hazard type for one day's stored maps. */
const summarizeOutlooks = (data: OutlookDay['data']): { outlooks: number; hazards: LedgerDay['hazards'] } => {
  const hazards: LedgerDay['hazards'] = {};
  let outlooks = 0;
  Object.entries(data).forEach(([type, map]) => {
    if (!(map instanceof Map) || map.size === 0) return;
    outlooks += map.size;
    hazards[type as OutlookType] = coarseCenter(Array.from(map.values()).flat() as Feature[]);
  });
  return { outlooks, hazards };
};

/** Summarizes one forecast day, or returns null when nothing was forecast on it. */
const buildLedgerDay = (day: OutlookDay): LedgerDay | null => {
  const { outlooks, hazards } = summarizeOutlooks(day.data);
  const customFeatures = day.customLayers?.layers.flatMap((layer) => layer.features) ?? [];
  if (customFeatures.length > 0) hazards.custom = coarseCenter(customFeatures);
  const hasData = Object.keys(hazards).length > 0 || Boolean(day.metadata?.lowProbabilityOutlooks?.length);
  return hasData ? { outlooks, hazards } : null;
};

/** Returns the forecast date, falling back to the save date when the editor never assigned a real one. */
const resolveEntryDate = (cycleDate: string, savedAt: string): string =>
  /^\d{4}-\d{2}-\d{2}$/.test(cycleDate) && cycleDate !== INITIAL_CYCLE_DATE
    ? cycleDate
    : getLocalCalendarDate(new Date(savedAt));

/** Builds the ledger entry for a saved cycle, or null when it holds no forecast. */
export const buildLedgerEntry = (cycle: SavedCycle): ForecastLedgerEntry | null => {
  if (Number.isNaN(Date.parse(cycle.timestamp))) return null;
  const days: ForecastLedgerEntry['days'] = {};
  Object.values(cycle.forecastCycle.days).forEach((day) => {
    const summary = day && buildLedgerDay(day);
    if (summary) days[day.day] = summary;
  });
  if (Object.keys(days).length === 0) return null;
  return {
    date: resolveEntryDate(cycle.cycleDate, cycle.timestamp),
    workspaceId: resolveForecastWorkspaceId(cycle.workspaceId),
    savedAt: cycle.timestamp,
    days,
  };
};

/** Returns the key that identifies one forecast: workspace and forecast date. */
const entryKey = (entry: ForecastLedgerEntry): string => `${entry.workspaceId}|${entry.date}`;

/** Returns the key for a saved cycle's forecast, or null when its timestamp is unreadable. */
const cycleKey = (cycle: SavedCycle): string | null => {
  if (Number.isNaN(Date.parse(cycle.timestamp))) return null;
  const date = resolveEntryDate(cycle.cycleDate, cycle.timestamp);
  return `${resolveForecastWorkspaceId(cycle.workspaceId)}|${date}`;
};

/** Maps each forecast key to its latest cycle by save time. */
const latestCycleByKey = (cycles: SavedCycle[]): Map<string, SavedCycle> => {
  const byKey = new Map<string, SavedCycle>();
  cycles.forEach((cycle) => {
    const key = cycleKey(cycle);
    if (!key) return;
    const current = byKey.get(key);
    if (!current || Date.parse(cycle.timestamp) >= Date.parse(current.timestamp)) {
      byKey.set(key, cycle);
    }
  });
  return byKey;
};

/**
 * Drops entries whose latest known save holds no forecast, because the user
 * cleared it. An entry newer than that empty save stays, since its save may
 * simply be missing from the stored cycles after a failed history write.
 */
const removeClearedEntries = (ledger: ForecastLedgerEntry[], cycles: SavedCycle[]): ForecastLedgerEntry[] => {
  const latestByKey = latestCycleByKey(cycles);
  return ledger.filter((entry) => {
    const latest = latestByKey.get(entryKey(entry));
    if (!latest || buildLedgerEntry(latest) !== null) return true;
    return Date.parse(latest.timestamp) < Date.parse(entry.savedAt);
  });
};

/** Dated empty entries for forecasts whose latest save was cleared, so older copies elsewhere lose. */
export const clearedForecastEntries = (cycles: SavedCycle[]): ForecastLedgerEntry[] =>
  Array.from(latestCycleByKey(cycles).values())
    .filter((cycle) => buildLedgerEntry(cycle) === null)
    .map((cycle) => ({
      date: resolveEntryDate(cycle.cycleDate, cycle.timestamp),
      workspaceId: resolveForecastWorkspaceId(cycle.workspaceId),
      savedAt: cycle.timestamp,
      days: {},
    }));

/** Builds the entry for the latest of the given cycles under one key, if it holds a forecast. */
const latestEntryForKey = (cycles: SavedCycle[], key: string): ForecastLedgerEntry | null => {
  const latest = latestCycleByKey(cycles).get(key);
  return latest ? buildLedgerEntry(latest) : null;
};

/** Builds ledger entries for saved cycles, dropping cycles that hold no forecast. */
const buildLedgerEntries = (cycles: SavedCycle[]): ForecastLedgerEntry[] =>
  cycles.map(buildLedgerEntry).filter((entry): entry is ForecastLedgerEntry => entry !== null);

/**
 * Combines entries for the same forecast. The latest save replaces the entry, so
 * a day or hazard removed before re-saving does not linger in the ledger.
 */
const mergeEntries = (
  ledger: ForecastLedgerEntry[],
  incoming: ForecastLedgerEntry[],
): ForecastLedgerEntry[] => {
  const byKey = new Map(ledger.map((entry) => [entryKey(entry), entry]));
  incoming.forEach((entry) => {
    const current = byKey.get(entryKey(entry));
    if (!current || Date.parse(entry.savedAt) >= Date.parse(current.savedAt)) {
      byKey.set(entryKey(entry), entry);
    }
  });
  return Array.from(byKey.values());
};

/** Returns the storage key for the anonymous or account-scoped ledger. */
export const getForecastLedgerStorageKey = (userId?: string | null): string =>
  userId ? getScopedStorageKey(LEDGER_KEY, getStorageScope(userId)) : LEDGER_KEY;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const hasTextStamps = (entry: Record<string, unknown>): boolean =>
  typeof entry.date === 'string' && typeof entry.savedAt === 'string';

const isValidLedgerEntry = (entry: unknown): boolean =>
  isPlainObject(entry) && hasTextStamps(entry) && isPlainObject(entry.days);

const isUsableLedgerEntry = (entry: ForecastLedgerEntry): boolean =>
  Boolean(entry?.date && entry.savedAt && entry.days);

const assertValidLedger = (parsed: unknown): void => {
  if (!Array.isArray(parsed) || !parsed.every(isValidLedgerEntry)) throw new Error('Invalid forecast history');
};

const parseStoredLedger = (raw: string, strict: boolean): ForecastLedgerEntry[] => {
  const parsed: unknown = JSON.parse(raw);
  if (strict) assertValidLedger(parsed);
  return Array.isArray(parsed) ? (parsed as ForecastLedgerEntry[]).filter(isUsableLedgerEntry) : [];
};

/** Reads the stored ledger. Missing or unreadable data reads as empty. */
export const loadForecastLedger = (userId?: string | null, strict = false): ForecastLedgerEntry[] => {
  try {
    return parseStoredLedger(localStorage.getItem(getForecastLedgerStorageKey(userId)) ?? '[]', strict);
  } catch (error) {
    if (strict) throw error;
    return [];
  }
};

/**
 * Applies a change to the stored ledger and drops entries past the retention
 * window. Failures (quota, blocked storage) are swallowed: the ledger must never
 * disrupt saving, and the next load backfills from the saved cycles.
 */
const updateLedger = (
  userId: string | null | undefined,
  update: (ledger: ForecastLedgerEntry[]) => ForecastLedgerEntry[],
): void => {
  try {
    const key = getForecastLedgerStorageKey(userId);
    const stored = localStorage.getItem(key);
    const next = update(loadForecastLedger(userId)).filter((entry) => isWithinHistoryRetention(entry.savedAt));
    const serialized = JSON.stringify(next);
    if (stored === null) {
      if (next.length === 0) return;
    } else if (serialized === stored) {
      return;
    }
    localStorage.setItem(key, serialized);
  } catch {
    // Best-effort.
  }
};

/**
 * Adds any saved cycles the ledger does not already reflect. Safe to run on every
 * load. Only the latest save per forecast counts, so an older save still in the
 * list cannot resurrect a forecast the latest save cleared.
 */
export const backfillForecastLedger = (userId: string | null | undefined, cycles: SavedCycle[]): void =>
  updateLedger(userId, (ledger) => mergeEntries(
    removeClearedEntries(ledger, cycles),
    buildLedgerEntries(Array.from(latestCycleByKey(cycles).values())),
  ));

/**
 * Follows one change to the saved-cycle list. A save adds a cycle (and may push
 * the oldest one past the limit, which the ledger keeps). A single removal with
 * nothing added is the user deleting a forecast, so its entry is rebuilt from
 * whatever saves of it remain.
 */
export const recordForecastLedgerChange = (
  userId: string | null | undefined,
  previous: SavedCycle[],
  current: SavedCycle[],
): void => {
  const previousIds = new Set(previous.map((cycle) => cycle.id));
  const currentIds = new Set(current.map((cycle) => cycle.id));
  const added = current.filter((cycle) => !previousIds.has(cycle.id));
  if (added.length > 0) {
    backfillForecastLedger(userId, added);
    return;
  }

  const removed = previous.filter((cycle) => !currentIds.has(cycle.id));
  if (removed.length !== 1) return;
  updateLedger(userId, (ledger) => {
    const key = cycleKey(removed[0]);
    if (!key) return ledger;
    const rebuilt = latestEntryForKey(current, key);
    return mergeEntries(
      ledger.filter((entry) => entryKey(entry) !== key),
      rebuilt ? [rebuilt] : [],
    );
  });
};

/** Copies the anonymous ledger into an account, alongside the account's import of anonymous history. */
export const claimAnonymousForecastLedger = (userId: string): void =>
  updateLedger(userId, (ledger) => mergeEntries(ledger, loadForecastLedger()));
