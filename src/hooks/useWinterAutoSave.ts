import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { useDispatch, useSelector, useStore } from 'react-redux';
import type { AppDispatch } from '../store';
import { replaceWinterForecast, selectWinterForecast, type WinterState } from '../store/winterSlice';
import type { WinterForecast } from '../types/winter';
import { getWinterStorageKey, loadWinterAutosaveOutcome, saveWinterAutosave } from '../utils/winterPersistence';

const DEBOUNCE_MS = 5000;
interface Scope { userId?: string | null; enabled: boolean }

/**
 * Account whose forecast each Redux store holds ('' is the anonymous account).
 * Both Winter layouts mount the hooks again on a layout switch; a remount for
 * the same account keeps the live forecast and its drawing undo history instead
 * of replacing the slice.
 */
const loadedAccountByStore = new WeakMap<object, string>();
/** True when the store already holds the forecast for this account. */
export const isWinterAccountLoaded = (store: object, userId?: string | null): boolean =>
  loadedAccountByStore.get(store) === (userId ?? '');
/** Records that the store now holds the forecast for this account. */
export const markWinterAccountLoaded = (store: object, userId?: string | null): void => {
  loadedAccountByStore.set(store, userId ?? '');
};
/** Forgets the loaded account so the next mount reads the saved draft again. */
export const forgetWinterAccountLoaded = (store: object): void => {
  loadedAccountByStore.delete(store);
};

/**
 * Loads the stored envelope into the slice on mount. A layout switch keeps the live
 * forecast (and its undo history) for the same account; the returned baseline is the
 * forecast the rejected-save check compares against.
 */
const restoreWinterAutosave = (
  store: { getState: () => { winter: WinterState } },
  dispatch: AppDispatch,
  userId?: string | null,
): { baseline: WinterForecast; rejectedStoredSave: boolean } => {
  const outcome = loadWinterAutosaveOutcome(userId);
  if (isWinterAccountLoaded(store, userId)) {
    return { baseline: store.getState().winter.forecast, rejectedStoredSave: outcome.rejectedStoredSave };
  }
  dispatch(replaceWinterForecast(outcome.forecast));
  return { baseline: outcome.forecast, rejectedStoredSave: outcome.rejectedStoredSave };
};

/** True when pending edits belong to a scope that is ending. */
const shouldFlushScope = (previous: Scope, userId: string | null | undefined, enabled: boolean): boolean =>
  previous.enabled && (previous.userId !== userId || !enabled);

/** True when writing forecast would not discard a rejected stored save untouched. */
const canPersistWinterForecast = (preserveStoredSave: boolean, baseline: WinterForecast | null, forecast: WinterForecast): boolean =>
  !preserveStoredSave || JSON.stringify(forecast) !== JSON.stringify(baseline);

interface WinterExitFlushParams {
  enabled: boolean;
  latestForecast: { current: WinterForecast };
  restoredScope: { current: string | null };
  preserveStoredSave: { current: boolean };
  writeBaseline: { current: WinterForecast | null };
  userId?: string | null;
}

/** True when a pagehide flush may write the latest forecast for the current scope. */
const canFlushWinterOnPageHide = (params: WinterExitFlushParams): boolean =>
  params.enabled
  && params.restoredScope.current === getWinterStorageKey(params.userId)
  && canPersistWinterForecast(params.preserveStoredSave.current, params.writeBaseline.current, params.latestForecast.current);

/** Flushes the latest restored forecast when the browser discards pending timers. */
const useWinterPageHideFlush = ({ enabled, latestForecast, restoredScope, preserveStoredSave, writeBaseline, userId }: WinterExitFlushParams): void => {
  useEffect(() => {
    /** Flushes the latest restored forecast before reload or close discards its debounce. */
    const handlePageHide = () => {
      const flushParams: WinterExitFlushParams = { enabled, latestForecast, restoredScope, preserveStoredSave, writeBaseline, userId };
      if (canFlushWinterOnPageHide(flushParams)) {
        try { saveWinterAutosave(latestForecast.current, userId); } catch { /* local storage may be unavailable */ }
      }
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [enabled, latestForecast, restoredScope, preserveStoredSave, writeBaseline, userId]);
};

export interface WinterAutoSaveController {
  /** Aligns the rejected-save baseline with the forecast the controller restored. */
  syncRestoredBaseline: (forecast: WinterForecast) => void;
}

/** Restores the Winter session and flushes pending edits before account-scope changes. */
export const useWinterAutoSave = (userId?: string | null, enabled = true): WinterAutoSaveController => {
  const dispatch = useDispatch<AppDispatch>();
  const store = useStore<{ winter: WinterState }>();
  const forecast = useSelector(selectWinterForecast);
  const previousScope = useRef<Scope>({ userId, enabled });
  const latestForecast = useRef(forecast);
  const restoredScope = useRef<string | null>(null);
  const writeBaseline = useRef<WinterForecast | null>(null);
  const preserveStoredSave = useRef(false);

  useLayoutEffect(() => {
    const oldScope = previousScope.current;
    if (shouldFlushScope(oldScope, userId, enabled)) {
      try { saveWinterAutosave(latestForecast.current, oldScope.userId); } catch { /* local storage may be unavailable */ }
    }
    previousScope.current = { userId, enabled };
    latestForecast.current = forecast;
  }, [userId, enabled, forecast]);

  useLayoutEffect(() => {
    if (enabled) {
      const scopeKey = getWinterStorageKey(userId);
      if (restoredScope.current !== scopeKey) {
        const restored = restoreWinterAutosave(store, dispatch, userId);
        writeBaseline.current = restored.baseline;
        preserveStoredSave.current = restored.rejectedStoredSave;
        restoredScope.current = scopeKey;
      }
    }
  }, [dispatch, enabled, store, userId]);

  const syncRestoredBaseline = useCallback((restoredForecast: WinterForecast) => {
    writeBaseline.current = restoredForecast;
  }, []);

  useWinterPageHideFlush({ enabled, latestForecast, restoredScope, preserveStoredSave, writeBaseline, userId });

  useEffect(() => {
    if (!enabled || restoredScope.current !== getWinterStorageKey(userId)) return;
    if (!canPersistWinterForecast(preserveStoredSave.current, writeBaseline.current, forecast)) return;
    const snapshot = forecast;
    const timeout = setTimeout(() => {
      try { saveWinterAutosave(snapshot, userId); } catch { /* local storage may be unavailable */ }
    }, DEBOUNCE_MS);
    // skipcq: JS-0045 React effects intentionally return cleanup callbacks.
    return function cleanupWinterAutoSaveTimeout() {
      clearTimeout(timeout);
      if (latestForecast.current === snapshot) {
        try { saveWinterAutosave(snapshot, userId); } catch { /* local storage may be unavailable */ }
      }
    };
  }, [enabled, forecast, userId]);

  return { syncRestoredBaseline };
};

/** Returns the storage key this hook autosaves under. */
export const getWinterAutoSaveKey = (userId?: string | null): string => getWinterStorageKey(userId);
