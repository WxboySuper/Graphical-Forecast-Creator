/**
 * Cloud sightings: the per-account record of cloud forecasts the account has
 * been seen with. Entries are never removed, and the most days are kept.
 */
import { loadCloudSightings, recordCloudSightings } from './accountCloudSightings';
import { getScopedStorageKey, getStorageScope } from '../utils/storageScope';

const USER_ID = 'user-1';
const forecast = (key: string, forecastDays: number) => ({ key, date: key.slice(-10), forecastDays, savedAt: 0, source: 'cloud' as const });

beforeEach(() => {
  localStorage.clear();
});

describe('cloud sightings', () => {
  test('keeps a forecast after it stops being listed in the cloud', () => {
    recordCloudSightings(USER_ID, [forecast('severe|2026-03-02', 3)]);
    const after = recordCloudSightings(USER_ID, []);

    expect(after).toEqual([{ key: 'severe|2026-03-02', forecastDays: 3 }]);
    expect(loadCloudSightings(USER_ID)).toEqual(after);
  });

  test('keeps the most days seen, so a later edit cannot lower the count', () => {
    recordCloudSightings(USER_ID, [forecast('severe|2026-03-02', 3)]);
    recordCloudSightings(USER_ID, [forecast('severe|2026-03-02', 1)]);

    expect(loadCloudSightings(USER_ID)).toEqual([{ key: 'severe|2026-03-02', forecastDays: 3 }]);
  });

  test('keeps one entry per workspace and date', () => {
    const merged = recordCloudSightings(USER_ID, [
      forecast('severe|2026-03-02', 2),
      forecast('winter|2026-03-02', 4),
      forecast('severe|2026-03-02', 2),
    ]);

    expect(merged.map((entry) => entry.key).sort()).toEqual(['severe|2026-03-02', 'winter|2026-03-02']);
  });

  test('is scoped to the account that saw the forecast', () => {
    recordCloudSightings(USER_ID, [forecast('severe|2026-03-02', 3)]);

    expect(loadCloudSightings('user-2')).toEqual([]);
  });

  test('reads unreadable storage as empty', () => {
    localStorage.setItem(getScopedStorageKey('gfc-account-cloud-sightings-v1', getStorageScope(USER_ID)), 'not json');
    expect(loadCloudSightings(USER_ID)).toEqual([]);
  });
});
