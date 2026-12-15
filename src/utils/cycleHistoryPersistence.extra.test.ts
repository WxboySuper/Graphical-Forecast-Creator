/**
 * Cycle-history persistence test boundary: this suite covers additional edge
 * cases for saved-cycle serialization, restoration, migration, and cleanup.
 * It complements the primary persistence tests without rendering UI.
 */
type SavedCycle = {
  id: string;
  timestamp: string;
  cycleDate: string;
  label?: string;
  forecastCycle?: unknown;
  forecastData?: unknown;
  stats: unknown;
  workspaceId?: string;
};

type StoreLike = {
  subscribe: (cb: () => void) => () => void;
  getState: () => { forecast: { savedCycles: SavedCycle[]; lifetimeCycleStats?: { totalCyclesMade: number; totalForecastsMade: number; forecastStreak?: number; lastSavedCycleDate?: string } } };
};

describe('cycleHistoryPersistence', () => {
  beforeEach(() => {
    jest.resetModules();
    localStorage.clear();
  });

  test('saveCycleHistoryToStorage and loadCycleHistoryFromStorage roundtrip persisted shape', async () => {
    jest.doMock('./fileUtils', () => ({
      serializeForecast: jest.fn(() => ({ serialized: true })),
      deserializeForecast: jest.fn(() => ({ restored: true })),
    }));

    jest.doMock('./forecastMetrics', () => ({
      countForecastMetrics: jest.fn(() => ({ total: 1 })),
    }));

    const mod = await import('./cycleHistoryPersistence');
    const savedCycle: SavedCycle = {
      id: '1',
      timestamp: 'ts',
      cycleDate: '2026-04-22',
      label: 'L',
      forecastCycle: { some: 'fc' },
      stats: { total: 1 },
      workspaceId: 'custom',
    };

    expect(() => mod.saveCycleHistoryToStorage([savedCycle as never])).not.toThrow();

    const loaded = mod.loadCycleHistoryFromStorage();
    expect(loaded.length).toBe(1);
    expect(loaded[0].workspaceId).toBe('custom');
    expect(loaded[0].id).toBe('1');
    expect(loaded[0].forecastCycle).toEqual({ restored: true });

    const fileUtils = await import('./fileUtils');
    expect(fileUtils.serializeForecast).toHaveBeenCalled();
    expect(fileUtils.deserializeForecast).toHaveBeenCalled();
  });

  test('keeps a persisted entry with an unregistered workspace visible instead of hiding it', async () => {
    jest.doMock('./fileUtils', () => ({
      serializeForecast: jest.fn(() => ({ serialized: true })),
      deserializeForecast: jest.fn(() => ({ restored: true })),
    }));
    jest.doMock('./forecastMetrics', () => ({
      countForecastMetrics: jest.fn(() => ({ total: 1 })),
    }));

    localStorage.setItem('gfc-cycle-history', JSON.stringify([
      {
        id: 'owned-custom',
        timestamp: 'ts',
        cycleDate: '2026-04-22',
        forecastData: { serialized: true },
        workspaceId: 'custom',
        stats: { total: 1 },
      },
      {
        id: 'malformed-workspace',
        timestamp: 'ts',
        cycleDate: '2026-04-22',
        forecastData: { serialized: true },
        workspaceId: 'not-a-workspace',
        stats: { total: 1 },
      },
    ]));

    const mod = await import('./cycleHistoryPersistence');
    const loaded = mod.loadCycleHistoryFromStorage();

    // Nothing disappears from the user's history. The registered owner keeps its
    // identity; the unattributable one stays readable under the legacy fallback
    // instead of being silently dropped from storage.
    expect(loaded.map((cycle) => cycle.id)).toEqual(['owned-custom', 'malformed-workspace']);
    expect(loaded[0]?.workspaceId).toBe('custom');
    expect(loaded[1]?.workspaceId).toBe('severe');
  });

  test('drops a persisted cycle whose forecast payload is a corrupt envelope', async () => {
    // The real reader is required here: the failure is inside deserializeForecast,
    // which the other cases in this file mock away.
    jest.doMock('./fileUtils', () => jest.requireActual('./fileUtils'));

    const forecastData = {
      version: '1.0.0',
      type: 'forecast-cycle',
      timestamp: '2026-04-22T00:00:00.000Z',
      forecastCycle: { days: {}, currentDay: 1, cycleDate: '2026-04-22' },
    };
    localStorage.setItem('gfc-cycle-history', JSON.stringify([
      {
        id: 'corrupt-envelope',
        timestamp: 'ts',
        cycleDate: '2026-04-22',
        forecastData: { schemaVersion: 1, workspaceId: 'bogus', forecast: forecastData },
        stats: { total: 1 },
      },
      {
        id: 'owned-envelope',
        timestamp: 'ts',
        cycleDate: '2026-04-22',
        forecastData: { schemaVersion: 1, workspaceId: 'custom', forecast: forecastData },
        stats: { total: 1 },
      },
    ]));

    const mod = await import('./cycleHistoryPersistence');
    const loaded = mod.loadCycleHistoryFromStorage();

    // The corrupt envelope is dropped rather than kept as a blank entry, and the
    // valid one still restores its real forecast data instead of an empty cycle.
    expect(loaded.map((cycle) => cycle.id)).toEqual(['owned-envelope']);
    expect((loaded[0]?.forecastCycle as { cycleDate?: string } | undefined)?.cycleDate).toBe('2026-04-22');
  });

  test('defaults legacy persisted records without workspace metadata to Severe', async () => {
    jest.doMock('./fileUtils', () => ({
      serializeForecast: jest.fn(() => ({ serialized: true })),
      deserializeForecast: jest.fn(() => ({ restored: true })),
    }));
    jest.doMock('./forecastMetrics', () => ({
      countForecastMetrics: jest.fn(() => ({ total: 1 })),
    }));

    localStorage.setItem('gfc-cycle-history', JSON.stringify([{
      id: 'legacy-no-workspace',
      timestamp: 'ts',
      cycleDate: '2026-04-22',
      forecastData: { serialized: true },
      stats: { total: 1 },
    }]));

    const mod = await import('./cycleHistoryPersistence');
    const loaded = mod.loadCycleHistoryFromStorage();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]?.workspaceId).toBe('severe');
  });

  test('normalizes malformed workspace ownership on persistence write to Severe', async () => {
    jest.doMock('./fileUtils', () => ({
      serializeForecast: jest.fn(() => ({ serialized: true })),
      deserializeForecast: jest.fn(() => ({ restored: true })),
    }));
    jest.doMock('./forecastMetrics', () => ({
      countForecastMetrics: jest.fn(() => ({ total: 1 })),
    }));

    const mod = await import('./cycleHistoryPersistence');
    mod.saveCycleHistoryToStorage([{
      id: 'write-malformed',
      timestamp: 'ts',
      cycleDate: '2026-04-22',
      forecastCycle: { some: 'fc' },
      stats: { total: 1 },
      workspaceId: 'not-a-workspace',
    } as never]);

    const raw = JSON.parse(localStorage.getItem('gfc-cycle-history') as string);
    expect(raw.cycles[0].workspaceId).toBe('severe');
    expect(mod.loadCycleHistoryFromStorage()[0]?.workspaceId).toBe('severe');
  });

  test('persists lifetime stats separately from the capped retained cycles', async () => {
    jest.doMock('./fileUtils', () => ({
      serializeForecast: jest.fn(() => ({ serialized: true })),
      deserializeForecast: jest.fn(() => ({ restored: true })),
    }));
    const mod = await import('./cycleHistoryPersistence');
    const savedCycle: SavedCycle = {
      id: '1', timestamp: 'ts', cycleDate: '2026-04-22', forecastCycle: {},
      stats: { forecastDays: 1 },
    };

    mod.saveCycleHistoryToStorage([savedCycle as never], 'user-1', { totalCyclesMade: 61, totalForecastsMade: 123 });

    expect(mod.loadCycleHistorySnapshotFromStorage('user-1').lifetimeCycleStats).toEqual({
      totalCyclesMade: 61,
      totalForecastsMade: 123,
      forecastStreak: 1,
      lastSavedCycleDate: '2026-04-22',
    });
  });

  test('preserves persisted streak continuity across snapshot hydration', async () => {
    const mod = await import('./cycleHistoryPersistence');
    const savedCycle: SavedCycle = {
      id: 'streak-1', timestamp: 'ts', cycleDate: '2026-04-22', forecastCycle: {},
      stats: { forecastDays: 1 },
    };

    mod.saveCycleHistoryToStorage([savedCycle as never], 'user-1', {
      totalCyclesMade: 60,
      totalForecastsMade: 60,
      forecastStreak: 60,
      lastSavedCycleDate: '2026-04-22',
    });

    expect(mod.loadCycleHistorySnapshotFromStorage('user-1').lifetimeCycleStats).toEqual({
      totalCyclesMade: 60,
      totalForecastsMade: 60,
      forecastStreak: 60,
      lastSavedCycleDate: '2026-04-22',
    });
  });

  test('GFC-WEB-7: legacy saved cycles with plain-object outlook maps normalize on load', async () => {
    const legacy = [{
      id: 'legacy-plain-maps',
      timestamp: '2026-03-01T00:00:00.000Z',
      cycleDate: '2026-03-01',
      label: 'Legacy',
      forecastCycle: {
        currentDay: 1,
        cycleDate: '2026-03-01',
        days: {
          1: {
            day: 1,
            metadata: {
              issueDate: '2026-03-01',
              validDate: '2026-03-01',
              issuanceTime: '0600',
              lowProbabilityOutlooks: [],
            },
            data: {
              tornado: {},
              wind: {
                '30%': [{
                  type: 'Feature',
                  id: 'legacy-wind',
                  properties: {},
                  geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
                }],
              },
              hail: {},
              categorical: {},
            },
          },
        },
      },
      stats: {},
    }];

    localStorage.setItem('gfc-cycle-history', JSON.stringify(legacy));

    const mod = await import('./cycleHistoryPersistence');
    const loaded = mod.loadCycleHistoryFromStorage();

    expect(loaded).toHaveLength(1);
    expect(loaded[0].forecastCycle.days[1]?.data.tornado).toBeUndefined();
    expect(loaded[0].forecastCycle.days[1]?.data.wind).toBeInstanceOf(Map);
    expect(loaded[0].forecastCycle.days[1]?.data.wind?.get('30%')).toHaveLength(1);
  });

  test('preserves top-level workflowMetadata on legacy hydration and ignores embedded cycleMetadata', async () => {
    const workflowMetadata = {
      id: 'WF-test-2026-04-22',
      workflowId: 'test',
      cycleDate: '2026-04-22',
      status: 'in-progress',
      outlookVersions: [],
      createdAt: 'ts',
      updatedAt: 'ts',
    };

    localStorage.setItem('gfc-cycle-history', JSON.stringify([{
      id: 'legacy-workflow',
      timestamp: 'ts',
      cycleDate: '2026-04-22',
      forecastCycle: {},
      stats: { forecastDays: 0, totalOutlooks: 0, totalFeatures: 0 },
      workflowMetadata,
    }]));

    const mod = await import('./cycleHistoryPersistence');
    const loaded = mod.loadCycleHistoryFromStorage();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]?.workflowMetadata).toEqual(workflowMetadata);

    localStorage.setItem('gfc-cycle-history', JSON.stringify([{
      id: 'legacy-plain',
      timestamp: 'ts',
      cycleDate: '2026-04-22',
      forecastCycle: {},
      stats: { forecastDays: 0, totalOutlooks: 0, totalFeatures: 0 },
    }]));
    expect(mod.loadCycleHistoryFromStorage()[0]?.workflowMetadata).toBeUndefined();
  });

  test('loadCycleHistoryFromStorage handles legacy format and computes stats when missing', async () => {
    jest.doMock('./forecastMetrics', () => ({
      countForecastMetrics: jest.fn(() => ({ computed: 42 })),
    }));

    const legacy: SavedCycle[] = [{
      id: 'legacy',
      timestamp: 't2',
      cycleDate: 'd2',
      label: 'L2',
      forecastCycle: { foo: 'bar' },
      stats: {}
    }];

    localStorage.setItem('gfc-cycle-history', JSON.stringify(legacy));

    const mod = await import('./cycleHistoryPersistence');
    const loaded = mod.loadCycleHistoryFromStorage();
    expect(loaded.length).toBe(1);
    expect(loaded[0].id).toBe('legacy');
    expect(loaded[0].forecastCycle).toEqual({ foo: 'bar' });
    expect(loaded[0].stats).toEqual({});
    expect(loaded[0].workspaceId).toBe('severe');
  });

  test('migrates legacy cycle history into a signed-in scope without overwriting account history', async () => {
    const mod = await import('./cycleHistoryPersistence');
    localStorage.setItem('gfc-cycle-history', JSON.stringify([{ id: 'legacy' }]));

    mod.migrateLegacyCycleHistory('user-1');

    expect(localStorage.getItem('gfc-cycle-history')).toBe(JSON.stringify([{ id: 'legacy' }]));
    expect(localStorage.getItem('gfc-cycle-history:user-user-1')).toBe(JSON.stringify([{ id: 'legacy' }]));

    localStorage.setItem('gfc-cycle-history', JSON.stringify([{ id: 'new-legacy' }]));
    mod.migrateLegacyCycleHistory('user-1');
    expect(localStorage.getItem('gfc-cycle-history')).toBe(JSON.stringify([{ id: 'new-legacy' }]));
    expect(localStorage.getItem('gfc-cycle-history:user-user-1')).toBe(JSON.stringify([{ id: 'legacy' }]));
  });

  test('keeps signed-in snapshot history on reload instead of re-importing the signed-out snapshot', async () => {
    const mod = await import('./cycleHistoryPersistence');
    const signedOutCycle: import('../store/forecastSlice').SavedCycle = {
      id: 'signed-out',
      timestamp: 't1',
      cycleDate: 'd1',
      forecastCycle: { days: {}, currentDay: 1, cycleDate: '2026-04-20' },
      stats: { forecastDays: 1, totalOutlooks: 1, totalFeatures: 1 },
    };
    const signedInCycle: import('../store/forecastSlice').SavedCycle = {
      ...signedOutCycle,
      id: 'signed-in',
      timestamp: 't2',
      cycleDate: '2026-04-21',
    };
    mod.saveCycleHistoryToStorage([signedOutCycle]);

    mod.migrateLegacyCycleHistory('user-1');
    mod.saveCycleHistoryToStorage([signedInCycle], 'user-1');

    mod.migrateLegacyCycleHistory('user-1');
    const loaded = mod.loadCycleHistorySnapshotFromStorage('user-1');

    expect(loaded.cycles.map((cycle) => cycle.id)).toEqual(['signed-in']);
    expect(JSON.parse(localStorage.getItem('gfc-cycle-history:user-user-1') ?? '{}').cycles.map((cycle: { id: string }) => cycle.id))
      .toEqual(['signed-in']);
  });

  test('does not resurrect a deleted signed-in history on reload', async () => {
    const mod = await import('./cycleHistoryPersistence');
    const signedOutCycle: import('../store/forecastSlice').SavedCycle = {
      id: 'signed-out',
      timestamp: 't1',
      cycleDate: 'd1',
      forecastCycle: { days: {}, currentDay: 1, cycleDate: '2026-04-20' },
      stats: { forecastDays: 1, totalOutlooks: 1, totalFeatures: 1 },
    };
    mod.saveCycleHistoryToStorage([signedOutCycle]);

    mod.migrateLegacyCycleHistory('user-1');
    mod.saveCycleHistoryToStorage([], 'user-1');

    mod.migrateLegacyCycleHistory('user-1');
    const loaded = mod.loadCycleHistorySnapshotFromStorage('user-1');

    expect(loaded.cycles).toEqual([]);
    expect(JSON.parse(localStorage.getItem('gfc-cycle-history:user-user-1') ?? '[]').cycles).toEqual([]);
  });

  test('does not import legacy cycle history into a different signed-in account', async () => {
    const mod = await import('./cycleHistoryPersistence');
    localStorage.setItem('gfc-cycle-history', JSON.stringify([{ id: 'legacy' }]));

    mod.migrateLegacyCycleHistory('user-1');
    expect(localStorage.getItem('gfc-cycle-history:user-user-1')).toBe(JSON.stringify([{ id: 'legacy' }]));
    expect(localStorage.getItem('gfc-cycle-history-claim')).toBe('user-1');

    localStorage.removeItem('gfc-cycle-history:user-user-2');
    mod.migrateLegacyCycleHistory('user-2');
    expect(localStorage.getItem('gfc-cycle-history:user-user-2')).toBeNull();
    expect(mod.loadCycleHistoryFromStorage('user-2')).toEqual([]);
    expect(localStorage.getItem('gfc-cycle-history')).toBe(JSON.stringify([{ id: 'legacy' }]));
  });

  test('falls back to usable legacy history when signed-in scope is empty or unusable', async () => {
    jest.doMock('./outlookMapCoercion', () => ({ normalizeForecastCycle: (cycle: unknown) => cycle }));
    const mod = await import('./cycleHistoryPersistence');
    const legacy = [{ id: 'legacy', timestamp: 't1', cycleDate: 'd1', forecastCycle: {} }];
    localStorage.setItem('gfc-cycle-history:user-user-1', JSON.stringify({ invalid: true }));
    localStorage.setItem('gfc-cycle-history', JSON.stringify(legacy));

    mod.migrateLegacyCycleHistory('user-1');
    const loaded = mod.loadCycleHistoryFromStorage('user-1');

    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe('legacy');
    expect(localStorage.getItem('gfc-cycle-history:user-user-1')).toBe(JSON.stringify(legacy));
    expect(localStorage.getItem('gfc-cycle-history')).toBe(JSON.stringify(legacy));
  });

  test('loadCycleHistoryFromStorage returns empty on invalid stored data', async () => {
    localStorage.setItem('gfc-cycle-history', JSON.stringify({ not: 'an array' }));
    const mod = await import('./cycleHistoryPersistence');
    expect(mod.loadCycleHistoryFromStorage()).toEqual([]);

    localStorage.setItem('gfc-cycle-history', JSON.stringify([null, 5, {}]));
    expect(mod.loadCycleHistoryFromStorage()).toEqual([]);
  });

  test('saveCycleHistoryToStorage swallows localStorage errors', async () => {
    jest.doMock('./fileUtils', () => ({
      serializeForecast: jest.fn(() => ({ serialized: true })),
    }));

    const mod = await import('./cycleHistoryPersistence');

    const originalStorage = globalThis.localStorage;
    const throwingStorage = {
      ...originalStorage,
      setItem: jest.fn(() => {
        throw new Error('boom');
      }),
    } as Storage;
    Object.defineProperty(globalThis, 'localStorage', { value: throwingStorage, configurable: true });

    expect(() => mod.saveCycleHistoryToStorage([{
      id: 'x', timestamp: 't', cycleDate: 'd', forecastCycle: {}, stats: {}
    }])).not.toThrow();

    Object.defineProperty(globalThis, 'localStorage', { value: originalStorage, configurable: true });
  });

  test('setupCycleHistoryListener persists on store updates', async () => {
    const mod = await import('./cycleHistoryPersistence');
    const spy = jest.spyOn(Storage.prototype, 'setItem');

    const listeners: Array<() => void> = [];
    let state = { forecast: { savedCycles: [] as SavedCycle[] } };
    const store: StoreLike = {
      subscribe: (cb: () => void) => {
        listeners.push(cb);
        return () => {
          const index = listeners.indexOf(cb);
          if (index >= 0) listeners.splice(index, 1);
        };
      },
      getState: () => state,
    };

    const unsubscribe = mod.setupCycleHistoryListener(store as never);
    expect(listeners).toHaveLength(1);
    unsubscribe();
    expect(listeners).toHaveLength(0);

    mod.setupCycleHistoryListener(store as never);

    state = { forecast: { savedCycles: [{ id: 'a', timestamp: 't', cycleDate: 'd', forecastCycle: {}, stats: {} }] } };
    listeners.forEach((cb) => cb());
    expect(spy).toHaveBeenCalledWith(
      'gfc-cycle-history',
      expect.any(String),
    );
    const stored = JSON.parse(spy.mock.calls[0][1] as string);
    expect(stored.cycles).toHaveLength(1);
    expect(stored.cycles[0]).toMatchObject({ id: 'a', timestamp: 't', cycleDate: 'd', stats: {} });
    expect(stored.cycles[0]).toHaveProperty('forecastData');

    spy.mockClear();
    listeners.forEach((cb) => cb());
    expect(spy).not.toHaveBeenCalled();

    spy.mockRestore();
  });

  test('account rollover cleanup prevents the old listener from persisting the hydration clear', async () => {
    const mod = await import('./cycleHistoryPersistence');
    const oldCycle: SavedCycle = { id: 'old', timestamp: 't', cycleDate: 'd', forecastCycle: {}, stats: {} };
    const listeners: Array<() => void> = [];
    let state = { forecast: { savedCycles: [oldCycle] } };
    const store: StoreLike = {
      subscribe: (cb: () => void) => {
        listeners.push(cb);
        return () => {
          const index = listeners.indexOf(cb);
          if (index >= 0) listeners.splice(index, 1);
        };
      },
      getState: () => state,
    };

    const oldScopeKey = mod.getCycleHistoryStorageKey('old-user');
    const existingHistory = JSON.stringify([{ id: 'persisted-old-history' }]);
    localStorage.setItem(oldScopeKey, existingHistory);
    const oldScopeCleanup = mod.setupCycleHistoryListener(store as never, 'old-user');
    state = { forecast: { savedCycles: [] } };
    oldScopeCleanup();
    listeners.forEach((listener) => listener());

    expect(localStorage.getItem(oldScopeKey)).toBe(existingHistory);
  });

  test('account switch preserves non-empty target history when listener starts after hydration', async () => {
    const mod = await import('./cycleHistoryPersistence');
    const oldCycle: SavedCycle = { id: 'old', timestamp: 't', cycleDate: 'd', forecastCycle: {}, stats: {} };
    const targetCycle: SavedCycle = { id: 'target', timestamp: 't2', cycleDate: 'd2', forecastCycle: {}, stats: {} };
    const listeners: Array<() => void> = [];
    let state = { forecast: { savedCycles: [oldCycle] } };
    const store: StoreLike = {
      subscribe: (cb: () => void) => {
        listeners.push(cb);
        return () => {
          const index = listeners.indexOf(cb);
          if (index >= 0) listeners.splice(index, 1);
        };
      },
      getState: () => state,
    };

    const targetKey = mod.getCycleHistoryStorageKey('target-user');
    const targetHistory = JSON.stringify([{
      id: targetCycle.id,
      timestamp: targetCycle.timestamp,
      cycleDate: targetCycle.cycleDate,
      forecastCycle: targetCycle.forecastCycle,
      stats: targetCycle.stats,
    }]);
    localStorage.setItem(targetKey, targetHistory);

    const oldCleanup = mod.setupCycleHistoryListener(store as never, 'old-user');
    oldCleanup();
    state = { forecast: { savedCycles: [] } };
    listeners.forEach((listener) => listener());

    // The new listener is attached only after account-scoped history is hydrated.
    state = { forecast: { savedCycles: [targetCycle] } };
    mod.setupCycleHistoryListener(store as never, 'target-user');
    expect(localStorage.getItem(targetKey)).toBe(targetHistory);
  });

  test('loadCycleHistoryFromStorage returns empty on JSON parse error', async () => {
    localStorage.setItem('gfc-cycle-history', 'not-json');
    const mod = await import('./cycleHistoryPersistence');
    expect(mod.loadCycleHistoryFromStorage()).toEqual([]);
  });

  test('loadCycleHistoryFromStorage handles deserializeForecast throwing', async () => {
    jest.doMock('./fileUtils', () => ({
      deserializeForecast: jest.fn(() => {
        throw new Error('boom');
      }),
    }));

    const bad: SavedCycle[] = [{ id: 'b', timestamp: 't', cycleDate: 'd', forecastData: { foo: 'bar' }, stats: {} }];
    localStorage.setItem('gfc-cycle-history', JSON.stringify(bad));

    const mod = await import('./cycleHistoryPersistence');
    const loaded = mod.loadCycleHistoryFromStorage();
    expect(loaded).toEqual([]);
  });

  test('useCycleHistoryPersistence dispatches when saved cycles exist', async () => {
    const dispatchSpy = jest.fn();

    jest.doMock('react', () => ({ useEffect: (fn: () => void) => fn() }));
    jest.doMock('react-redux', () => ({ useDispatch: () => dispatchSpy }));

    const legacy: SavedCycle[] = [{ id: 'l', timestamp: 't', cycleDate: 'd', forecastCycle: {}, stats: {} }];
    localStorage.setItem('gfc-cycle-history', JSON.stringify(legacy));

    const mod = await import('./cycleHistoryPersistence');
    mod.useCycleHistoryPersistence();

    expect(dispatchSpy).toHaveBeenCalled();
  });
});
