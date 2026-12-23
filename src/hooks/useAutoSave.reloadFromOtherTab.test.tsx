/**
 * Regression coverage for issue #2334: accepting the other tab's version must not
 * make this tab's debounced autosave rewrite storage (a new timestamp would make
 * the other tab see a change and raise its own conflict), while a real edit made
 * after the load must still save.
 */
import { Provider } from 'react-redux';
import { act, render } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import forecastReducer, { setMapView } from '../store/forecastSlice';
import { reloadAutoSaveFromOtherTab, useSessionRestore } from '../pages/forecastPageController';
import { serializeForecastWorkspace } from '../utils/forecastWorkspacePersistenceAdapter';
import { getAutoSaveStorageKey, isAutoSaveConflicted, markAutoSaveRestored, useAutoSave } from './useAutoSave';
import { resetAutoSaveVersionGuard } from './autoSaveVersionGuard';

const KEY = getAutoSaveStorageKey(undefined, 'severe');

const Harness = () => {
  useAutoSave(undefined, 'severe');
  return null;
};

const createStore = () =>
  configureStore({
    reducer: { forecast: forecastReducer },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({ serializableCheck: false, immutableCheck: false }),
  });

/** A real Severe autosave payload as the other tab would have written it. */
const otherTabPayload = (zoom: number): string => {
  const cycle = forecastReducer(undefined, { type: '@@reload-test/init' }).forecastCycle;
  return JSON.stringify(serializeForecastWorkspace('severe', cycle, { center: [39.8, -98.5], zoom }));
};

describe('accepting the other tab version (issue #2334)', () => {
  let store: ReturnType<typeof createStore>;

  beforeEach(() => {
    jest.useFakeTimers();
    localStorage.clear();
    resetAutoSaveVersionGuard();
    store = createStore();
  });

  afterEach(() => {
    jest.useRealTimers();
    localStorage.clear();
  });

  const editZoom = (zoom: number) => {
    act(() => {
      store.dispatch(setMapView({ center: [35, -97], zoom }));
    });
  };

  const advanceDebounce = () => {
    act(() => {
      jest.advanceTimersByTime(5000);
    });
  };

  test('loading the other tab version does not rewrite storage on the next debounce', () => {
    render(
      <Provider store={store}>
        <Harness />
      </Provider>,
    );
    markAutoSaveRestored(undefined, 'severe');
    editZoom(6);
    advanceDebounce();

    // The other tab writes its version; this tab's next edit conflicts.
    const loadedValue = otherTabPayload(9);
    act(() => {
      localStorage.setItem(KEY, loadedValue);
      window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: loadedValue }));
    });
    editZoom(7);
    advanceDebounce();
    expect(isAutoSaveConflicted(KEY)).toBe(true);

    // The user accepts the other tab version without editing it.
    act(() => {
      reloadAutoSaveFromOtherTab({
        dispatch: store.dispatch as never,
        addToast: jest.fn(),
        userId: null,
        workspaceId: 'severe',
      });
    });
    expect(isAutoSaveConflicted(KEY)).toBe(false);

    advanceDebounce();

    expect(localStorage.getItem(KEY)).toBe(loadedValue);
    expect(isAutoSaveConflicted(KEY)).toBe(false);
  });

  test('a real edit after loading the other tab version still saves', () => {
    render(
      <Provider store={store}>
        <Harness />
      </Provider>,
    );
    markAutoSaveRestored(undefined, 'severe');
    editZoom(6);
    advanceDebounce();

    const loadedValue = otherTabPayload(9);
    act(() => {
      localStorage.setItem(KEY, loadedValue);
      window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: loadedValue }));
    });
    editZoom(7);
    advanceDebounce();
    act(() => {
      reloadAutoSaveFromOtherTab({
        dispatch: store.dispatch as never,
        addToast: jest.fn(),
        userId: null,
        workspaceId: 'severe',
      });
    });
    advanceDebounce();
    expect(localStorage.getItem(KEY)).toBe(loadedValue);

    editZoom(11);
    advanceDebounce();

    expect(localStorage.getItem(KEY)).not.toBe(loadedValue);
    expect(localStorage.getItem(KEY)).toContain('"zoom":11');
    expect(isAutoSaveConflicted(KEY)).toBe(false);
  });

  test('restoring the other tab version after a remount does not rewrite storage (issue #2306)', () => {
    const loadedValue = otherTabPayload(9);
    const Restorer = () => {
      const { forecastCycle, discussionDraftsByScope, currentMapView, workflowMetadata } = store.getState().forecast;
      useSessionRestore(store.dispatch as never, jest.fn(), {
        forecastCycle, discussionDraftsByScope, currentMapView, workflowMetadata,
      }, null, 'severe');
      return null;
    };
    const tree = (restore: boolean) => (
      <Provider store={store}>
        <Harness />
        {restore ? <Restorer /> : null}
      </Provider>
    );
    const view = render(tree(false));
    markAutoSaveRestored(undefined, 'severe');
    editZoom(6);
    advanceDebounce();
    act(() => {
      localStorage.setItem(KEY, loadedValue);
      window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: loadedValue }));
    });
    editZoom(7);
    advanceDebounce();
    expect(isAutoSaveConflicted(KEY)).toBe(true);

    view.rerender(tree(true));
    expect(isAutoSaveConflicted(KEY)).toBe(false);
    advanceDebounce();

    expect(localStorage.getItem(KEY)).toBe(loadedValue);
  });
});
