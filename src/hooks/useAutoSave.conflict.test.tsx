/**
 * Cross-tab autosave conflict boundary: a tab writes the Severe autosave only
 * while storage still holds the version it last saw. Once another tab changes
 * that version, this tab stops every autosave path (debounce, pagehide flush,
 * clear) until the user picks which version to keep.
 */
import { Provider } from 'react-redux';
import { act, render } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import forecastReducer, { setMapView } from '../store/forecastSlice';
import {
  clearAutoSave,
  getAutoSaveStorageKey,
  isAutoSaveConflicted,
  keepThisTabAutoSave,
  markAutoSaveRestored,
  useAutoSave,
} from './useAutoSave';
import { serializeForecast } from '../utils/fileUtils';
import { resetAutoSaveVersionGuard, writeAutoSaveValue } from './autoSaveVersionGuard';

jest.mock('../utils/fileUtils', () => ({
  serializeForecast: jest.fn(),
}));

const KEY = getAutoSaveStorageKey(undefined, 'severe');
const CUSTOM_KEY = getAutoSaveStorageKey(undefined, 'custom');

/** Mirrors the persisted Severe payload for a given map zoom. */
const payloadAtZoom = (zoom: number): string =>
  JSON.stringify({ schemaVersion: 1, workspaceId: 'severe', forecast: { zoom } });

/** Simulates a write from another tab: storage changes and the browser fires `storage` here. */
const writeFromOtherTab = (key: string, value: string, { notify = true } = {}) => {
  localStorage.setItem(key, value);
  if (notify) {
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }));
  }
};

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

describe('useAutoSave cross-tab conflicts', () => {
  let store: ReturnType<typeof createStore>;

  beforeEach(() => {
    jest.useFakeTimers();
    localStorage.clear();
    resetAutoSaveVersionGuard();
    (serializeForecast as jest.Mock).mockReset().mockImplementation(
      (_cycle: unknown, mapView: { zoom: number }) => ({ zoom: mapView.zoom }),
    );
    store = createStore();
  });

  /** Mounts this tab's editor for a case and records its restored (empty) baseline. */
  const mountTab = () => {
    render(
      <Provider store={store}>
        <Harness />
      </Provider>,
    );
    markAutoSaveRestored(undefined, 'severe');
  };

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

  test('a stale tab debounced save does not overwrite a newer version from another tab', () => {
    mountTab();
    editZoom(6);
    advanceDebounce();
    expect(localStorage.getItem(KEY)).toBe(payloadAtZoom(6));

    act(() => writeFromOtherTab(KEY, payloadAtZoom(9)));
    editZoom(7);
    advanceDebounce();

    expect(localStorage.getItem(KEY)).toBe(payloadAtZoom(9));
    expect(isAutoSaveConflicted(KEY)).toBe(true);
  });

  test('a stale tab notices another tab write even when no storage event arrives', () => {
    mountTab();
    editZoom(6);
    advanceDebounce();

    act(() => writeFromOtherTab(KEY, payloadAtZoom(9), { notify: false }));
    editZoom(7);
    advanceDebounce();

    expect(localStorage.getItem(KEY)).toBe(payloadAtZoom(9));
    expect(isAutoSaveConflicted(KEY)).toBe(true);
  });

  test('a pagehide flush does not overwrite a newer version from another tab', () => {
    mountTab();
    editZoom(6);
    advanceDebounce();

    act(() => writeFromOtherTab(KEY, payloadAtZoom(9)));
    editZoom(7);
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });

    expect(localStorage.getItem(KEY)).toBe(payloadAtZoom(9));
  });

  test('starting a fresh cycle while conflicted discards the other tab draft', () => {
    mountTab();
    editZoom(6);
    advanceDebounce();
    act(() => writeFromOtherTab(KEY, payloadAtZoom(9)));

    act(() => clearAutoSave(undefined, 'severe'));

    expect(localStorage.getItem(KEY)).toBeNull();
    expect(isAutoSaveConflicted(KEY)).toBe(false);
  });

  test('starting a fresh cycle while signed in also clears a conflicted base key', () => {
    const userKey = getAutoSaveStorageKey('alice', 'severe');
    const baseKey = 'forecastData:severe';
    // This tab saw the base key at zoom 4; another tab then replaced it with zoom 9.
    writeAutoSaveValue(baseKey, payloadAtZoom(4));
    act(() => writeFromOtherTab(baseKey, payloadAtZoom(9)));
    expect(writeAutoSaveValue(baseKey, payloadAtZoom(5))).toBe(false);

    act(() => clearAutoSave('alice', 'severe'));

    expect(localStorage.getItem(userKey)).toBeNull();
    expect(localStorage.getItem(baseKey)).toBeNull();
  });

  test('a single tab keeps autosaving on every debounce and never shows a conflict', () => {
    mountTab();
    editZoom(6);
    advanceDebounce();
    expect(localStorage.getItem(KEY)).toBe(payloadAtZoom(6));

    editZoom(7);
    advanceDebounce();

    expect(localStorage.getItem(KEY)).toBe(payloadAtZoom(7));
    expect(isAutoSaveConflicted(KEY)).toBe(false);
  });

  test('a change to another workspace key is not a conflict for Severe', () => {
    mountTab();
    act(() => writeFromOtherTab(CUSTOM_KEY, payloadAtZoom(3)));

    expect(isAutoSaveConflicted(KEY)).toBe(false);
    editZoom(7);
    advanceDebounce();
    expect(localStorage.getItem(KEY)).toBe(payloadAtZoom(7));
  });

  test('keeping this tab version overwrites the other tab version and resumes autosave', () => {
    mountTab();
    editZoom(6);
    advanceDebounce();
    act(() => writeFromOtherTab(KEY, payloadAtZoom(9)));
    editZoom(7);
    advanceDebounce();

    act(() => keepThisTabAutoSave(undefined, 'severe'));

    expect(localStorage.getItem(KEY)).toBe(payloadAtZoom(7));
    expect(isAutoSaveConflicted(KEY)).toBe(false);

    editZoom(8);
    advanceDebounce();
    expect(localStorage.getItem(KEY)).toBe(payloadAtZoom(8));
  });

  test("keeping this tab's version reopens the conflict when the save fails", () => {
    mountTab();
    editZoom(6);
    advanceDebounce();
    act(() => writeFromOtherTab(KEY, payloadAtZoom(9)));
    editZoom(7);
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    let saved = true;
    act(() => {
      saved = keepThisTabAutoSave(undefined, 'severe');
    });

    expect(saved).toBe(false);
    expect(isAutoSaveConflicted(KEY)).toBe(true);
    expect(localStorage.getItem(KEY)).toBe(payloadAtZoom(9));
  });
});
