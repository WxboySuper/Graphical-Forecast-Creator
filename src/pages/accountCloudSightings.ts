/**
 * Cloud forecasts the account has been seen with, kept on this device for each
 * account. The lifetime totals read this record, so a cloud save that was
 * counted stays counted after it is deleted.
 *
 * This is kept apart from the forecast ledger on purpose. The ledger feeds Year
 * in Forecasting and needs the drawn days, which cloud metadata does not carry,
 * and the ledger expires after the retention window.
 */
import { getScopedStorageKey, getStorageScope } from '../utils/storageScope';
import type { AccountForecast } from './accountForecastHistory';

const SIGHTINGS_KEY = 'gfc-account-cloud-sightings-v1';

export interface CloudSighting {
  /** `workspaceId|yyyy-mm-dd`, the same key the forecast ledger uses. */
  key: string;
  /** Most outlook days this forecast has shown, so a later edit cannot lower the totals. */
  forecastDays: number;
}

const storageKey = (userId: string): string => getScopedStorageKey(SIGHTINGS_KEY, getStorageScope(userId));

const isSighting = (value: unknown): value is CloudSighting => {
  if (!value || typeof value !== 'object') return false;
  const { key, forecastDays } = value as Partial<CloudSighting>;
  return typeof key === 'string' && typeof forecastDays === 'number' && Number.isFinite(forecastDays);
};

/** Reads the stored record. Missing or unreadable data reads as empty. */
export const loadCloudSightings = (userId: string): CloudSighting[] => {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storageKey(userId)) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isSighting) : [];
  } catch {
    return [];
  }
};

/**
 * Merges the cloud forecasts seen now into the record and returns all of it.
 * Entries are never removed, so deleting a cloud save leaves its count in place.
 * Storage failures are ignored: the totals then fall back to what was read.
 */
export const recordCloudSightings = (userId: string, forecasts: readonly AccountForecast[]): CloudSighting[] => {
  const byKey = new Map(loadCloudSightings(userId).map((sighting) => [sighting.key, sighting]));
  let changed = false;
  forecasts.forEach(({ key, forecastDays }) => {
    const known = byKey.get(key);
    const days = Math.max(forecastDays, known?.forecastDays ?? 0);
    if (known && known.forecastDays === days) return;
    byKey.set(key, { key, forecastDays: days });
    changed = true;
  });
  const merged = Array.from(byKey.values());
  if (changed) {
    try {
      localStorage.setItem(storageKey(userId), JSON.stringify(merged));
    } catch {
      // Best-effort: the next visit records the same forecasts again.
    }
  }
  return merged;
};
