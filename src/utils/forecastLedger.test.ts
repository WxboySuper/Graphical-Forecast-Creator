/**
 * Forecast ledger tests. Verify that saved forecasts are recorded once, outlive
 * the saved-cycle limit, follow deletion, and never disrupt saving.
 */
import { configureStore } from '@reduxjs/toolkit';
import forecastReducer, { deleteSavedCycle, saveCurrentCycle, type SavedCycle } from '../store/forecastSlice';
import { createTimestampMiddleware } from '../store/timestampMiddleware';
import {
  backfillForecastLedger,
  buildLedgerEntry,
  claimAnonymousForecastLedger,
  getForecastLedgerStorageKey,
  loadForecastLedger,
  recordForecastLedgerChange,
} from './forecastLedger';
import {
  getCycleHistoryStorageKey,
  migrateLegacyCycleHistory,
  saveCycleHistoryToStorage,
  setupCycleHistoryListener,
} from './cycleHistoryPersistence';

const DAY_MS = 86_400_000;
const recently = (daysAgo = 0): string => new Date(Date.now() - daysAgo * DAY_MS).toISOString();

const square = (lon: number, lat: number) => ({
  type: 'Feature' as const,
  properties: {},
  geometry: {
    type: 'Polygon' as const,
    coordinates: [[[lon - 1, lat - 1], [lon + 1, lat - 1], [lon + 1, lat + 1], [lon - 1, lat + 1], [lon - 1, lat - 1]]],
  },
});

const makeCycle = (
  id: string,
  { cycleDate = '2026-05-01', timestamp = recently(), day = 1 as 1 | 2, hazard = 'tornado', lon = -97 } = {},
): SavedCycle => ({
  id,
  timestamp,
  cycleDate,
  workspaceId: 'severe',
  stats: { forecastDays: 1, totalOutlooks: 1, totalFeatures: 1 },
  forecastCycle: {
    cycleDate,
    currentDay: day,
    days: {
      [day]: {
        day,
        data: { [hazard]: new Map([['10%', [square(lon, 35)]]]) },
        metadata: { issueDate: timestamp, validDate: timestamp, issuanceTime: '0600', createdAt: timestamp, lastModified: timestamp },
      },
    },
  },
});

beforeEach(() => {
  localStorage.clear();
});

describe('ledger entries', () => {
  test('keep the date, days, hazards and a coarse position, without geometry', () => {
    const entry = buildLedgerEntry(makeCycle('a', { lon: -97.04 }));
    expect(entry).toMatchObject({
      date: '2026-05-01',
      workspaceId: 'severe',
      days: { 1: { outlooks: 1, hazards: { tornado: [-97, 35] } } },
    });
    expect(JSON.stringify(entry)).not.toContain('coordinates');
  });

  test('skip cycles with nothing forecast', () => {
    const empty = makeCycle('a');
    empty.forecastCycle.days[1]!.data = { tornado: new Map() };
    expect(buildLedgerEntry(empty)).toBeNull();
  });

  test('use the save date when the editor never assigned a forecast date', () => {
    const entry = buildLedgerEntry(makeCycle('a', { cycleDate: '2026-01-01', timestamp: '2026-07-04T18:00:00.000Z' }));
    expect(entry?.date).toBe('2026-07-04');
  });
});

describe('backfill and re-saves', () => {
  test('counts one forecast per workspace and date however often it is saved or loaded', () => {
    const cycles = [
      makeCycle('a', { timestamp: recently(2), lon: -90 }),
      makeCycle('b', { timestamp: recently(1), lon: -100 }),
      makeCycle('c', { cycleDate: '2026-05-02' }),
    ];
    backfillForecastLedger('u1', cycles);
    const first = localStorage.getItem(getForecastLedgerStorageKey('u1'));
    backfillForecastLedger('u1', cycles);

    expect(localStorage.getItem(getForecastLedgerStorageKey('u1'))).toBe(first);
    expect(loadForecastLedger('u1')).toHaveLength(2);
    expect(loadForecastLedger('u1')[0].days[1]?.hazards.tornado).toEqual([-100, 35]);
    expect(loadForecastLedger('u2')).toEqual([]);
    expect(loadForecastLedger()).toEqual([]);
  });

  test('lets a re-save replace the entry so removed days do not linger', () => {
    backfillForecastLedger('u1', [
      makeCycle('first-day', { timestamp: recently(3), day: 1 }),
      makeCycle('second-day', { timestamp: recently(3), day: 2 }),
    ]);
    backfillForecastLedger('u1', [makeCycle('new', { timestamp: recently(1), day: 2 })]);

    const [entry] = loadForecastLedger('u1');
    expect(Object.keys(entry.days)).toEqual(['2']);
    expect(Date.parse(entry.savedAt)).toBeGreaterThan(Date.now() - 2 * DAY_MS);
  });

  test('does not let an older save overwrite a newer entry', () => {
    backfillForecastLedger('u1', [makeCycle('new', { timestamp: recently(1), day: 2 })]);
    backfillForecastLedger('u1', [makeCycle('old', { timestamp: recently(3), day: 1 })]);

    const [entry] = loadForecastLedger('u1');
    expect(Object.keys(entry.days)).toEqual(['2']);
    expect(Date.parse(entry.savedAt)).toBeGreaterThan(Date.now() - 2 * DAY_MS);
  });

  test('drops entries saved before the retention window', () => {
    // Pinned so 500 days ago never lands in the kept year, 2026.
    jest.useFakeTimers().setSystemTime(new Date('2029-06-01T12:00:00.000Z'));
    backfillForecastLedger('u1', [makeCycle('a', { timestamp: recently(500) })]);
    expect(loadForecastLedger('u1')).toEqual([]);
    jest.useRealTimers();
  });

  test('removes the entry when the latest save clears every outlook, on record and on backfill', () => {
    const saved = makeCycle('saved', { timestamp: recently(2) });
    const cleared = makeCycle('cleared', { timestamp: recently(1) });
    cleared.forecastCycle.days[1]!.data = { tornado: new Map() };

    backfillForecastLedger('u1', [saved]);
    expect(loadForecastLedger('u1')).toHaveLength(1);

    recordForecastLedgerChange('u1', [saved], [cleared]);
    expect(loadForecastLedger('u1')).toEqual([]);

    // A reload backfills from the saved cycles together. The older save still
    // in the list must not bring the cleared entry back.
    backfillForecastLedger('u1', [saved]);
    recordForecastLedgerChange('u1', [saved], [cleared]);
    backfillForecastLedger('u1', [saved, cleared]);
    expect(loadForecastLedger('u1')).toEqual([]);
  });

  test('keeps a newer entry when an older empty save is backfilled', () => {
    const empty = makeCycle('empty', { timestamp: recently(3) });
    empty.forecastCycle.days[1]!.data = { tornado: new Map() };
    const newer = makeCycle('newer', { timestamp: recently(1), lon: -100 });

    backfillForecastLedger('u1', [newer]);
    backfillForecastLedger('u1', [empty]);

    expect(loadForecastLedger('u1')).toHaveLength(1);
    expect(loadForecastLedger('u1')[0]?.days[1]?.hazards.tornado).toEqual([-100, 35]);
  });

  test('restores the older entry when the cleared save is deleted', () => {
    const saved = makeCycle('saved', { timestamp: recently(2), lon: -90 });
    const cleared = makeCycle('cleared', { timestamp: recently(1) });
    cleared.forecastCycle.days[1]!.data = { tornado: new Map() };

    backfillForecastLedger('u1', [saved, cleared]);
    expect(loadForecastLedger('u1')).toEqual([]);

    recordForecastLedgerChange('u1', [saved, cleared], [saved]);
    expect(loadForecastLedger('u1')[0]?.days[1]?.hazards.tornado).toEqual([-90, 35]);
  });
});

describe('deletion and eviction', () => {
  const older = makeCycle('older', { timestamp: recently(2), lon: -90 });
  const newer = makeCycle('newer', { timestamp: recently(1), lon: -100 });

  test('rebuilds from the remaining save, then removes the entry with the last one', () => {
    backfillForecastLedger('u1', [older, newer]);

    recordForecastLedgerChange('u1', [older, newer], [older]);
    expect(loadForecastLedger('u1')[0].days[1]?.hazards.tornado).toEqual([-90, 35]);

    recordForecastLedgerChange('u1', [older], []);
    expect(loadForecastLedger('u1')).toEqual([]);
  });

  test('keeps an entry whose cycle was pushed out by a new save', () => {
    const next = makeCycle('next', { cycleDate: '2026-05-02' });
    backfillForecastLedger('u1', [older]);

    recordForecastLedgerChange('u1', [older], [next]);

    expect(loadForecastLedger('u1').map((entry) => entry.date)).toEqual(['2026-05-01', '2026-05-02']);
  });
});

describe('store wiring', () => {
  const buildStore = () => configureStore({
    reducer: { forecast: forecastReducer },
    middleware: (getDefault) =>
      getDefault({ serializableCheck: false, immutableCheck: false }).concat(createTimestampMiddleware()),
  });

  test('records past the 50-cycle limit and honours a delete', () => {
    const store = buildStore();
    const unsubscribe = setupCycleHistoryListener(store as unknown as Parameters<typeof setupCycleHistoryListener>[0], 'u1');
    for (let index = 0; index < 52; index += 1) {
      store.dispatch({
        type: 'forecast/setCycleDate',
        payload: new Date(Date.UTC(2026, 4, 1 + index)).toISOString().slice(0, 10),
      });
      store.dispatch({
        type: 'forecast/addFeature',
        payload: { feature: { ...square(-97, 35), id: `f${index}`, properties: { outlookType: 'tornado', probability: '10%' } } },
      });
      store.dispatch(saveCurrentCycle({}));
    }
    expect(store.getState().forecast.savedCycles).toHaveLength(50);
    expect(loadForecastLedger('u1')).toHaveLength(52);

    store.dispatch(deleteSavedCycle(store.getState().forecast.savedCycles[49].id));
    expect(loadForecastLedger('u1')).toHaveLength(51);
    unsubscribe();
  });

  test('still records the forecast when the full history no longer fits', () => {
    const realSetItem = Storage.prototype.setItem;
    const setItemSpy = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key: string, value: string) {
        if (key === getCycleHistoryStorageKey('u1')) throw new Error('Quota exceeded');
        realSetItem.call(this, key, value);
      });

    try {
      recordForecastLedgerChange('u1', [], [makeCycle('a')]);
      expect(loadForecastLedger('u1')).toHaveLength(1);
    } finally {
      setItemSpy.mockRestore();
    }
  });
});

describe('failure and accounts', () => {
  test('swallows quota errors', () => {
    const setItemSpy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Quota exceeded');
    });
    try {
      expect(() => backfillForecastLedger('u1', [makeCycle('a')])).not.toThrow();
    } finally {
      setItemSpy.mockRestore();
    }
  });

  test('reads unreadable storage as empty', () => {
    localStorage.setItem(getForecastLedgerStorageKey('u1'), '{not json');
    expect(loadForecastLedger('u1')).toEqual([]);
  });

  test('follows the first account that imports anonymous history, and no other', () => {
    const cycle = makeCycle('a');
    saveCycleHistoryToStorage([cycle]);
    backfillForecastLedger(undefined, [cycle, makeCycle('evicted', { cycleDate: '2026-04-01' })]);

    migrateLegacyCycleHistory('u1');
    migrateLegacyCycleHistory('u2');

    expect(loadForecastLedger('u1')).toHaveLength(2);
    expect(loadForecastLedger('u2')).toEqual([]);
  });

  test('does not bring back deleted forecasts on a later claim', () => {
    const cycle = makeCycle('a');
    saveCycleHistoryToStorage([cycle]);
    backfillForecastLedger(undefined, [cycle]);
    migrateLegacyCycleHistory('u1');
    recordForecastLedgerChange('u1', [cycle], []);
    saveCycleHistoryToStorage([], 'u1');

    claimAnonymousForecastLedger('u2');
    migrateLegacyCycleHistory('u1');

    expect(loadForecastLedger('u1')).toEqual([]);
  });
});
