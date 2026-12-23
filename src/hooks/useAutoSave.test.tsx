/**
 * Auto-save hook test boundary: this suite verifies snapshot selection, legacy
 * migration, cycle-date/map-view persistence, debounced writes, and restore
 * behavior at the editor auto-save boundary.
 */
import { Provider } from 'react-redux';
import { act, render, waitFor } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import forecastReducer, { setMapView, setCycleDate, setForecastWorkspace, updateDiscussionDraft } from '../store/forecastSlice';
import { clearAutoSave, isAutoSaveConflicted, markAutoSaveLoadedFromOtherTab, markAutoSaveRestored, getAutoSaveStorageKey, migrateLegacyAutoSave, migrateWorkspaceAutoSaves, pickNewestAutoSaveValue, selectPreferredAutoSaveValue, useAutoSave } from './useAutoSave';
import * as forecastWorkspacePersistenceAdapter from '../utils/forecastWorkspacePersistenceAdapter';
import { serializeForecast } from '../utils/fileUtils';
import { rememberAutoSaveVersion, resetAutoSaveVersionGuard } from './autoSaveVersionGuard';

jest.mock('../utils/fileUtils', () => ({
  serializeForecast: jest.fn(() => ({ serialized: true })),
}));

const Harness = ({ workspaceId = 'severe', userId, enabled = true }: { workspaceId?: 'severe' | 'custom' | 'winter'; userId?: string; enabled?: boolean }) => {
  useAutoSave(userId, workspaceId, enabled);
  return null;
};

const createStore = () =>
  configureStore({
    reducer: { forecast: forecastReducer },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({ serializableCheck: false, immutableCheck: false }),
  });

describe('useAutoSave', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    localStorage.clear();
    resetAutoSaveVersionGuard();
    (serializeForecast as jest.Mock).mockClear().mockReturnValue({ serialized: true });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  test('migrates the legacy anonymous autosave into a signed-in scope', () => {
    localStorage.setItem('forecastData', JSON.stringify({ legacy: true }));

    migrateLegacyAutoSave('user/1');

    expect(localStorage.getItem('forecastData')).toBeNull();
    expect(localStorage.getItem('forecastData:user-user%2F1')).toBe(JSON.stringify({ legacy: true }));
  });

  test('keeps workspace autosaves in separate anonymous and account scopes', () => {
    expect(getAutoSaveStorageKey(null, 'custom')).toBe('forecastData:custom');
    expect(getAutoSaveStorageKey('user-1', 'custom')).toBe('forecastData:custom:user-user-1');
    expect(getAutoSaveStorageKey('user-1', 'severe')).toBe('forecastData:user-user-1');
  });

  test('keeps land-mask sliver e2e storage key aligned with premium local test uid', () => {
    const { getScopedStorageKey, getStorageScope } = jest.requireActual<typeof import('../utils/storageScope')>(
      '../utils/storageScope',
    );
    const premiumLocalTestUid = 'local-test-premium';
    expect(getScopedStorageKey('forecastData', getStorageScope(premiumLocalTestUid))).toBe(
      getAutoSaveStorageKey(premiumLocalTestUid, 'severe'),
    );
  });

  test('migrates a non-Severe anonymous autosave into its own account scope', () => {
    const anonymousKey = getAutoSaveStorageKey(null, 'custom');
    const scopedKey = getAutoSaveStorageKey('user-1', 'custom');
    localStorage.setItem(anonymousKey, JSON.stringify({ custom: true }));

    migrateLegacyAutoSave('user-1', undefined, 'custom');

    expect(localStorage.getItem(anonymousKey)).toBeNull();
    expect(localStorage.getItem(scopedKey)).toBe(JSON.stringify({ custom: true }));
    // The Severe scope is never touched by a non-Severe migration, anonymous
    // or account-scoped. This is the rule the removed migration guard encoded.
    expect(localStorage.getItem('forecastData')).toBeNull();
    expect(localStorage.getItem('forecastData:user-user-1')).toBeNull();
  });

  test('does not overwrite a non-Severe account autosave during migration', () => {
    const anonymousKey = getAutoSaveStorageKey(null, 'custom');
    const scopedKey = getAutoSaveStorageKey('user-1', 'custom');
    localStorage.setItem(anonymousKey, JSON.stringify({ anonymous: true }));
    localStorage.setItem(scopedKey, JSON.stringify({ account: true }));

    migrateLegacyAutoSave('user-1', undefined, 'custom');

    expect(localStorage.getItem(anonymousKey)).toBe(JSON.stringify({ anonymous: true }));
    expect(localStorage.getItem(scopedKey)).toBe(JSON.stringify({ account: true }));
  });

  test('persists live in-memory edits instead of migrating a stale legacy snapshot', () => {
    localStorage.setItem('forecastData', JSON.stringify({ legacy: true, timestamp: '2026-07-13T00:00:00.000Z' }));

    migrateLegacyAutoSave('user-1', { live: true, unsaved: 'edit', timestamp: '2026-07-14T00:00:00.000Z' });

    expect(localStorage.getItem('forecastData')).toBeNull();
    expect(localStorage.getItem('forecastData:user-user-1')).toBe(JSON.stringify({ live: true, unsaved: 'edit', timestamp: '2026-07-14T00:00:00.000Z' }));
  });

  test('does not promote anonymous live state over an existing account autosave on sign-in', () => {
    localStorage.setItem('forecastData', JSON.stringify({ legacy: true, timestamp: '2026-07-14T12:00:00.000Z' }));
    localStorage.setItem('forecastData:user-user-1', JSON.stringify({ account: true, timestamp: '2026-07-13T12:00:00.000Z' }));

    migrateLegacyAutoSave('user-1', { live: true, timestamp: '2026-07-14T11:00:00.000Z' });

    expect(localStorage.getItem('forecastData')).toBe(JSON.stringify({ legacy: true, timestamp: '2026-07-14T12:00:00.000Z' }));
    expect(localStorage.getItem('forecastData:user-user-1')).toBe(JSON.stringify({ account: true, timestamp: '2026-07-13T12:00:00.000Z' }));
  });

  test('migrates only the active anonymous workspace on sign-in', () => {
    localStorage.setItem('forecastData', JSON.stringify({ severe: true }));
    localStorage.setItem('forecastData:custom', JSON.stringify({ custom: true }));
    localStorage.setItem('forecastData:mesoscale', JSON.stringify({ mesoscale: true }));

    migrateWorkspaceAutoSaves('user-1', undefined, 'severe');

    expect(localStorage.getItem('forecastData:user-user-1')).toBe(JSON.stringify({ severe: true }));
    expect(localStorage.getItem('forecastData:custom:user-user-1')).toBeNull();
    expect(localStorage.getItem('forecastData:mesoscale:user-user-1')).toBeNull();
    expect(localStorage.getItem('forecastData')).toBeNull();
    expect(localStorage.getItem('forecastData:custom')).toBe(JSON.stringify({ custom: true }));
    expect(localStorage.getItem('forecastData:mesoscale')).toBe(JSON.stringify({ mesoscale: true }));
  });

  test('reconciles only the mounted workspace and leaves other anonymous drafts untouched', () => {
    localStorage.setItem('forecastData:custom', JSON.stringify({ custom: true, timestamp: '2026-07-13T00:00:00.000Z' }));
    const liveSession = { live: true, timestamp: '2026-07-14T00:00:00.000Z' };

    migrateWorkspaceAutoSaves('user-1', liveSession, 'severe');

    expect(localStorage.getItem('forecastData:user-user-1')).toBe(JSON.stringify(liveSession));
    expect(localStorage.getItem('forecastData:custom:user-user-1')).toBeNull();
    expect(localStorage.getItem('forecastData:custom')).toBe(
      JSON.stringify({ custom: true, timestamp: '2026-07-13T00:00:00.000Z' }),
    );
  });

  test('sweep leaves existing account drafts and signed-out storage alone', () => {
    localStorage.setItem('forecastData:custom', JSON.stringify({ anonymous: true }));
    localStorage.setItem('forecastData:custom:user-user-1', JSON.stringify({ account: true }));

    migrateWorkspaceAutoSaves(null);
    expect(localStorage.getItem('forecastData:custom')).toBe(JSON.stringify({ anonymous: true }));

    migrateWorkspaceAutoSaves('user-1', undefined, 'custom');
    expect(localStorage.getItem('forecastData:custom:user-user-1')).toBe(JSON.stringify({ account: true }));
    expect(localStorage.getItem('forecastData:custom')).toBe(JSON.stringify({ anonymous: true }));
  });

  test('selectPreferredAutoSaveValue keeps account autosave over legacy copies', () => {
    const scoped = JSON.stringify({ account: true, timestamp: '2026-07-13T12:00:00.000Z' });
    const legacy = JSON.stringify({ legacy: true, timestamp: '2026-07-14T12:00:00.000Z' });

    expect(selectPreferredAutoSaveValue(scoped, legacy)).toBe(scoped);
    expect(selectPreferredAutoSaveValue(null, legacy)).toBe(legacy);
    expect(pickNewestAutoSaveValue(scoped, legacy, JSON.stringify({ live: true, timestamp: '2026-07-14T11:00:00.000Z' }))).toBe(legacy);
  });

  test('ignores snapshots with malformed timestamps when choosing the newest value', () => {
    const invalid = JSON.stringify({ invalid: true, timestamp: 'not-a-date' });
    const valid = JSON.stringify({ valid: true, timestamp: '2026-07-14T12:00:00.000Z' });

    expect(pickNewestAutoSaveValue(invalid, valid)).toBe(valid);
    expect(pickNewestAutoSaveValue(invalid)).toBeNull();
  });

  test('clears the active account autosave and legacy fallback for a fresh workflow', () => {
    localStorage.setItem('forecastData:user-user-1', JSON.stringify({ account: true }));
    localStorage.setItem('forecastData', JSON.stringify({ legacy: true }));

    clearAutoSave('user-1');

    expect(localStorage.getItem('forecastData:user-user-1')).toBeNull();
    expect(localStorage.getItem('forecastData')).toBeNull();
  });

  test('clears only the selected non-Severe workspace autosave', () => {
    const customKey = getAutoSaveStorageKey('user-1', 'custom');
    localStorage.setItem(customKey, JSON.stringify({ custom: true }));
    localStorage.setItem('forecastData:custom', JSON.stringify({ anonymousCustom: true }));
    localStorage.setItem('forecastData', JSON.stringify({ severe: true }));

    clearAutoSave('user-1', 'custom');

    expect(localStorage.getItem(customKey)).toBeNull();
    expect(localStorage.getItem('forecastData:custom')).toBeNull();
    expect(localStorage.getItem('forecastData')).toBe(JSON.stringify({ severe: true }));
  });

  test('does not overwrite an existing signed-in autosave during migration', () => {
    localStorage.setItem('forecastData', JSON.stringify({ legacy: true }));
    localStorage.setItem('forecastData:user-user-1', JSON.stringify({ account: true }));

    migrateLegacyAutoSave('user-1');

    expect(localStorage.getItem('forecastData')).toBe(JSON.stringify({ legacy: true }));
    expect(localStorage.getItem('forecastData:user-user-1')).toBe(JSON.stringify({ account: true }));
  });

  test('skips initial render, then debounces forecast saves to localStorage', async () => {
    const store = createStore();
    render(
      <Provider store={store}>
        <Harness />
      </Provider>
    );

    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(serializeForecast).not.toHaveBeenCalled();

    act(() => {
      store.dispatch(setMapView({ center: [35, -97], zoom: 6 }));
    });

    await waitFor(() => {
      expect(serializeForecast).not.toHaveBeenCalled();
    });

    act(() => {
      jest.advanceTimersByTime(4999);
    });
    expect(localStorage.getItem('forecastData')).toBeNull();

    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(localStorage.getItem('forecastData')).toBe(JSON.stringify({ schemaVersion: 1, workspaceId: 'severe', forecast: { serialized: true } }));
  });

  test('persists unpublished discussion drafts with the autosave snapshot', async () => {
    const store = createStore();
    const draft = {
      mode: 'diy' as const,
      validStart: '2026-07-13T00:00',
      validEnd: '2026-07-14T00:00',
      forecasterName: 'Draft author',
      diyContent: 'Unpublished draft text',
      lastModified: '2026-07-13T00:00:00.000Z',
    };
    render(
      <Provider store={store}>
        <Harness />
      </Provider>
    );

    act(() => {
      store.dispatch(updateDiscussionDraft({ scopeId: 'day-1', draft }));
    });
    await waitFor(() => expect(serializeForecast).not.toHaveBeenCalled());

    act(() => {
      jest.advanceTimersByTime(5000);
    });

    expect(JSON.parse(localStorage.getItem('forecastData') ?? '{}')).toMatchObject({
      discussionDraftsByScope: { 'day-1': draft },
    });
  });

  test('flushes the latest pending edit synchronously on pagehide', async () => {
    const store = createStore();
    const serializeWorkspaceSpy = jest.spyOn(forecastWorkspacePersistenceAdapter, 'serializeForecastWorkspace');
    (serializeForecast as jest.Mock).mockImplementation(
      (_cycle: unknown, mapView: { center: [number, number]; zoom: number }) => ({ zoom: mapView.zoom }),
    );
    render(
      <Provider store={store}>
        <Harness />
      </Provider>
    );

    markAutoSaveRestored();

    act(() => {
      store.dispatch(setMapView({ center: [35, -97], zoom: 6 }));
    });
    await waitFor(() => expect(serializeForecast).not.toHaveBeenCalled());

    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });

    expect(serializeWorkspaceSpy).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('forecastData')).toBe(JSON.stringify({
      schemaVersion: 1,
      workspaceId: 'severe',
      forecast: { zoom: 6 },
    }));

    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(serializeWorkspaceSpy).toHaveBeenCalledTimes(1);
  });

  test('leaves the stored draft alone on pagehide before it has been restored', () => {
    localStorage.setItem('forecastData', 'stored draft');
    const store = createStore();
    render(
      <Provider store={store}>
        <Harness />
      </Provider>
    );

    act(() => {
      store.dispatch(setMapView({ center: [35, -97], zoom: 6 }));
    });
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });

    expect(localStorage.getItem('forecastData')).toBe('stored draft');
  });

  test('does not resurrect a cleared autosave or write pending edits to another scope', async () => {
    const store = createStore();
    render(
      <Provider store={store}>
        <>
          <Harness userId="alice" workspaceId="severe" />
          <Harness userId="bob" workspaceId="severe" />
          <Harness userId="alice" workspaceId="custom" />
        </>
      </Provider>
    );

    markAutoSaveRestored('alice', 'severe');
    markAutoSaveRestored('bob', 'severe');
    markAutoSaveRestored('alice', 'custom');

    act(() => {
      store.dispatch(setMapView({ center: [35, -97], zoom: 6 }));
    });
    await waitFor(() => expect(serializeForecast).not.toHaveBeenCalled());

    act(() => {
      clearAutoSave('alice', 'severe');
      window.dispatchEvent(new Event('pagehide'));
    });

    expect(localStorage.getItem(getAutoSaveStorageKey('alice', 'severe'))).toBeNull();
    expect(localStorage.getItem(getAutoSaveStorageKey('bob', 'severe'))).not.toBeNull();
    expect(localStorage.getItem(getAutoSaveStorageKey('alice', 'custom'))).not.toBeNull();
  });

  test('discards a superseded debounce so only the newest edit persists', async () => {
    const store = createStore();
    const serializeWorkspaceSpy = jest.spyOn(forecastWorkspacePersistenceAdapter, 'serializeForecastWorkspace');
    (serializeForecast as jest.Mock).mockImplementation((cycle: { cycleDate?: string }) => ({
      serialized: true,
      cycleDate: cycle?.cycleDate,
    }));

    render(
      <Provider store={store}>
        <Harness />
      </Provider>
    );

    act(() => {
      store.dispatch(setCycleDate('2026-04-25'));
    });
    await waitFor(() => expect(serializeForecast).not.toHaveBeenCalled());

    act(() => {
      store.dispatch(setCycleDate('2026-04-26'));
    });
    await waitFor(() => expect(serializeForecast).not.toHaveBeenCalled());

    act(() => {
      jest.advanceTimersByTime(5000);
    });

    // Exactly one write: the superseded generation never reaches storage, so a
    // stale edit cannot overwrite the newer one.
    expect(serializeWorkspaceSpy).toHaveBeenCalledTimes(1);
    expect(serializeWorkspaceSpy.mock.calls[0][1].cycleDate).toBe('2026-04-26');
    expect(JSON.parse(localStorage.getItem('forecastData') ?? '{}')).toMatchObject({
      workspaceId: 'severe',
      forecast: { serialized: true, cycleDate: '2026-04-26' },
    });
  });

  test('writes nothing to a disabled workspace slot', async () => {
    const store = createStore();

    render(
      <Provider store={store}>
        <Harness userId="user-1" workspaceId="winter" enabled={false} />
      </Provider>
    );

    act(() => {
      store.dispatch(setCycleDate('2026-12-12'));
    });
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });

    expect(serializeForecast).not.toHaveBeenCalled();
    expect(localStorage.getItem(getAutoSaveStorageKey('user-1', 'winter'))).toBeNull();
  });

  test('clears pending saves and silently ignores serialization failures', async () => {
    const store = createStore();
    render(
      <Provider store={store}>
        <Harness />
      </Provider>
    );

    (serializeForecast as jest.Mock).mockImplementation(() => {
      throw new Error('nope');
    });

    act(() => {
      store.dispatch(setCycleDate('2026-04-25'));
      store.dispatch(setCycleDate('2026-04-26'));
    });

    await waitFor(() => {
      expect(serializeForecast).not.toHaveBeenCalled();
    });

    act(() => {
      jest.advanceTimersByTime(5000);
    });

    expect(serializeForecast).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('forecastData')).toBeNull();
  });

  test('cancels a pending save when the hook unmounts', async () => {
    const store = createStore();
    const { unmount } = render(
      <Provider store={store}>
        <Harness />
      </Provider>
    );

    act(() => {
      store.dispatch(setMapView({ center: [35, -97], zoom: 6 }));
    });

    await waitFor(() => {
      expect(serializeForecast).not.toHaveBeenCalled();
    });

    unmount();

    act(() => {
      jest.advanceTimersByTime(5000);
    });

    expect(serializeForecast).not.toHaveBeenCalled();
    expect(localStorage.getItem('forecastData')).toBeNull();
  });

  // Guards the pending-old + batched-new + switch race: when a newer edit is
  // batched with the workspace switch on top of an older debounced pending,
  // the latest snapshot must win for the old scope in a single write.
  test('flushes the latest batched edit when a switch lands on top of a pending save', async () => {
    const store = createStore();
    const { rerender } = render(
      <Provider store={store}>
        <Harness workspaceId="severe" />
      </Provider>
    );

    act(() => {
      store.dispatch(setMapView({ center: [35, -97], zoom: 6 }));
    });

    await waitFor(() => expect(serializeForecast).not.toHaveBeenCalled());
    (serializeForecast as jest.Mock).mockClear();
    (serializeForecast as jest.Mock).mockImplementation(
      (_cycle: unknown, mapView: { center: [number, number]; zoom: number }) => ({ zoom: mapView.zoom }),
    );

    // Batch the newer edit with the workspace switch so the debounce effect
    // never runs for the intermediate document on its own.
    // eslint-disable-next-line testing-library/no-unnecessary-act -- batching dispatch and rerender reproduces the race
    act(() => {
      store.dispatch(setMapView({ center: [36, -96], zoom: 9 }));
      rerender(
        <Provider store={store}>
          <Harness workspaceId="custom" />
        </Provider>
      );
    });

    expect(serializeForecast).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('forecastData')).toBe(JSON.stringify({
      schemaVersion: 1,
      workspaceId: 'severe',
      forecast: { zoom: 9 },
    }));
    expect(localStorage.getItem('forecastData:custom')).toBeNull();

    act(() => {
      jest.advanceTimersByTime(5000);
    });
    // The suppressed older pending must not overwrite the newer flush later.
    expect(localStorage.getItem('forecastData')).toBe(JSON.stringify({
      schemaVersion: 1,
      workspaceId: 'severe',
      forecast: { zoom: 9 },
    }));
  });

  // Guards flush-before-reset ordering: a dirty edit must land in the old
  // workspace scope on switch, without waiting for another debounce.
  test('flushes the previous workspace edit when autosave scope changes', async () => {
    const store = createStore();
    const { rerender } = render(
      <Provider store={store}>
        <Harness workspaceId="severe" />
      </Provider>
    );

    act(() => {
      store.dispatch(setMapView({ center: [35, -97], zoom: 6 }));
    });

    await waitFor(() => expect(serializeForecast).not.toHaveBeenCalled());
    (serializeForecast as jest.Mock).mockImplementation(
      (_cycle: unknown, mapView: { center: [number, number]; zoom: number }) => ({ zoom: mapView.zoom }),
    );

    // setForecastWorkspace resets Redux state in the same commit as the scope
    // change; the dirty Severe snapshot must still be flushed before that reset.
    // eslint-disable-next-line testing-library/no-unnecessary-act -- batch the Redux reset with the route scope change
    act(() => {
      store.dispatch(setForecastWorkspace('custom'));
      rerender(
        <Provider store={store}>
          <Harness workspaceId="custom" />
        </Provider>
      );
    });

    expect(localStorage.getItem('forecastData')).toBe(JSON.stringify({
      schemaVersion: 1,
      workspaceId: 'severe',
      forecast: { zoom: 6 },
    }));
    expect(localStorage.getItem('forecastData:custom')).toBeNull();
  });

  describe('cross-tab key lock', () => {
    const KEY = 'forecastData';
    const LOCK_NAME = `gfc-autosave:${KEY}`;
    const base = JSON.stringify({ base: true });
    const savedEdit = JSON.stringify({ schemaVersion: 1, workspaceId: 'severe', forecast: { serialized: true } });

    /** Lets queued lock grants and their awaited callbacks run to completion. */
    const flushLockQueue = async () => {
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
    };

    /** Minimal Web Locks stand-in: one holder per name, FIFO waiters, grants in request order. */
    const installFakeLockManager = () => {
      const held = new Set<string>();
      const waiting = new Map<string, (() => void)[]>();
      const request = (name: string, callback: () => unknown): Promise<unknown> => new Promise((resolve, reject) => {
        const run = () => {
          held.add(name);
          Promise.resolve()
            .then(callback)
            .then(resolve, reject)
            .finally(() => {
              held.delete(name);
              waiting.get(name)?.shift()?.();
            });
        };
        if (held.has(name)) {
          waiting.set(name, [...(waiting.get(name) ?? []), run]);
        } else {
          run();
        }
      });
      Object.defineProperty(window.navigator, 'locks', { value: { request }, configurable: true });
      return {
        /** Holds the lock as another tab would, until the returned function is called. */
        hold(name: string): () => void {
          let release!: () => void;
          const gate = new Promise<void>((resolve) => { release = resolve; });
          void request(name, () => gate);
          return release;
        },
      };
    };

    const renderSevere = () => {
      const store = createStore();
      render(
        <Provider store={store}>
          <Harness />
        </Provider>,
      );
      return store;
    };

    afterEach(() => {
      Reflect.deleteProperty(window.navigator, 'locks');
    });

    test('defers a debounced autosave write until the autosave key lock is granted', async () => {
      const lockManager = installFakeLockManager();
      localStorage.setItem(KEY, base);
      markAutoSaveRestored();
      const store = renderSevere();

      const release = lockManager.hold(LOCK_NAME);
      act(() => {
        store.dispatch(setMapView({ center: [35, -97], zoom: 6 }));
      });
      act(() => {
        jest.advanceTimersByTime(5000);
      });
      // Another tab holds the key lock, so this tab must not write yet.
      expect(localStorage.getItem(KEY)).toBe(base);

      await act(async () => {
        release();
        await flushLockQueue();
      });
      expect(localStorage.getItem(KEY)).toBe(savedEdit);
    });

    test('re-checks the stored version once the lock is granted, so another tab save is not overwritten', async () => {
      const lockManager = installFakeLockManager();
      const otherTab = JSON.stringify({ otherTab: true });
      localStorage.setItem(KEY, base);
      markAutoSaveRestored();
      const store = renderSevere();

      const release = lockManager.hold(LOCK_NAME);
      act(() => {
        store.dispatch(setMapView({ center: [35, -97], zoom: 6 }));
      });
      act(() => {
        jest.advanceTimersByTime(5000);
      });
      // The other tab writes while it holds the lock, after this tab's debounce fired.
      localStorage.setItem(KEY, otherTab);

      await act(async () => {
        release();
        await flushLockQueue();
      });
      expect(localStorage.getItem(KEY)).toBe(otherTab);
      expect(isAutoSaveConflicted(KEY)).toBe(true);
    });

    /** Serializes the map zoom so each stored value shows which edit it came from. */
    const useZoomSerializer = () => {
      (serializeForecast as jest.Mock).mockImplementation(
        (_cycle: unknown, mapView: { zoom: number }) => ({ zoom: mapView.zoom }),
      );
    };
    const zoomSaved = (zoom: number) => JSON.stringify({ schemaVersion: 1, workspaceId: 'severe', forecast: { zoom } });

    /**
     * Restores a Severe scope, holds the key lock as another tab would, and fires the debounce for a
     * zoom 6 edit so its write is queued behind that lock.
     */
    const renderWithQueuedEdit = () => {
      const lockManager = installFakeLockManager();
      localStorage.setItem(KEY, base);
      markAutoSaveRestored();
      // eslint-disable-next-line react-hooks/rules-of-hooks -- plain test helper, not a hook
      useZoomSerializer();
      const store = createStore();
      const view = render(
        <Provider store={store}>
          <Harness />
        </Provider>,
      );
      const release = lockManager.hold(LOCK_NAME);
      act(() => {
        store.dispatch(setMapView({ center: [35, -97], zoom: 6 }));
      });
      act(() => {
        jest.advanceTimersByTime(5000);
      });
      return { store, view, release };
    };

    const releaseLockAndFlush = async (release: () => void) => {
      await act(async () => {
        release();
        await flushLockQueue();
      });
    };

    test('persists a queued debounced edit when the hook unmounts before the lock is granted', async () => {
      const { view, release } = renderWithQueuedEdit();

      view.unmount();
      await releaseLockAndFlush(release);

      expect(localStorage.getItem(KEY)).toBe(zoomSaved(6));
    });

    test('drops a queued debounced edit when the workspace disables autosave before the lock is granted', async () => {
      const { store, view, release } = renderWithQueuedEdit();

      // Same storage scope, but autosave is disabled. The workspace owns this slot, so the queued write must not land.
      view.rerender(
        <Provider store={store}>
          <Harness enabled={false} />
        </Provider>,
      );
      await releaseLockAndFlush(release);

      expect(localStorage.getItem(KEY)).toBe(base);
    });

    test('drops a queued debounced edit when the user loads the other tab version before the lock is granted', async () => {
      const { store, release } = renderWithQueuedEdit();
      const otherTab = JSON.stringify({ otherTab: true });

      // This tab has already observed the other tab's saved version, and the user chose to load it.
      // The editor reloads it in this same scope, so the stale queued write must not replace it.
      localStorage.setItem(KEY, otherTab);
      rememberAutoSaveVersion(KEY);
      markAutoSaveLoadedFromOtherTab();
      act(() => {
        store.dispatch(setMapView({ center: [35, -97], zoom: 9 }));
      });
      await releaseLockAndFlush(release);

      expect(localStorage.getItem(KEY)).toBe(otherTab);
    });

    test('a newer edit replaces the queued debounced write, which then writes nothing stale', async () => {
      const { store, release } = renderWithQueuedEdit();
      const serializeWorkspaceSpy = jest.spyOn(forecastWorkspacePersistenceAdapter, 'serializeForecastWorkspace');

      act(() => {
        store.dispatch(setMapView({ center: [35, -97], zoom: 7 }));
      });
      await releaseLockAndFlush(release);

      expect(serializeWorkspaceSpy).not.toHaveBeenCalled();
      expect(localStorage.getItem(KEY)).toBe(base);

      await act(async () => {
        jest.advanceTimersByTime(5000);
        await flushLockQueue();
      });
      expect(localStorage.getItem(KEY)).toBe(zoomSaved(7));
    });

    test('clearing the autosave while a write is queued keeps the cleared draft cleared', async () => {
      const { release } = renderWithQueuedEdit();
      const serializeWorkspaceSpy = jest.spyOn(forecastWorkspacePersistenceAdapter, 'serializeForecastWorkspace');

      act(() => {
        clearAutoSave(undefined, 'severe');
      });
      expect(localStorage.getItem(KEY)).toBeNull();
      await releaseLockAndFlush(release);

      expect(serializeWorkspaceSpy).not.toHaveBeenCalled();
      expect(localStorage.getItem(KEY)).toBeNull();
    });

    test('a scope switch while a write is queued flushes it once and the old callback writes nothing more', async () => {
      const { store, view, release } = renderWithQueuedEdit();
      const serializeWorkspaceSpy = jest.spyOn(forecastWorkspacePersistenceAdapter, 'serializeForecastWorkspace');

      // eslint-disable-next-line testing-library/no-unnecessary-act -- rerender is wrapped to flush the queued effect
      act(() => {
        view.rerender(
          <Provider store={store}>
            <Harness workspaceId="custom" />
          </Provider>,
        );
      });
      expect(localStorage.getItem(KEY)).toBe(zoomSaved(6));
      const callsAfterSwitch = serializeWorkspaceSpy.mock.calls.length;

      await releaseLockAndFlush(release);

      expect(serializeWorkspaceSpy).toHaveBeenCalledTimes(callsAfterSwitch);
      expect(localStorage.getItem(KEY)).toBe(zoomSaved(6));
      expect(localStorage.getItem('forecastData:custom')).toBeNull();
    });

    test('pagehide while a write is queued flushes it once and the old callback writes nothing more', async () => {
      const { release } = renderWithQueuedEdit();
      const serializeWorkspaceSpy = jest.spyOn(forecastWorkspacePersistenceAdapter, 'serializeForecastWorkspace');

      act(() => {
        window.dispatchEvent(new Event('pagehide'));
      });
      expect(serializeWorkspaceSpy).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem(KEY)).toBe(zoomSaved(6));

      await releaseLockAndFlush(release);

      expect(serializeWorkspaceSpy).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem(KEY)).toBe(zoomSaved(6));
    });

    test('falls back to an unlocked write when the lock request rejects', async () => {
      Object.defineProperty(window.navigator, 'locks', {
        value: { request: () => Promise.reject(new DOMException('blocked', 'SecurityError')) },
        configurable: true,
      });
      localStorage.setItem(KEY, base);
      markAutoSaveRestored();
      useZoomSerializer();
      const store = createStore();
      render(
        <Provider store={store}>
          <Harness />
        </Provider>,
      );

      act(() => {
        store.dispatch(setMapView({ center: [35, -97], zoom: 6 }));
      });
      act(() => {
        jest.advanceTimersByTime(5000);
      });
      await act(async () => {
        await flushLockQueue();
      });

      expect(localStorage.getItem(KEY)).toBe(zoomSaved(6));
    });
  });
});
