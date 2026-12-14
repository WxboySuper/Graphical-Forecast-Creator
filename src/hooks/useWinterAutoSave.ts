import { useEffect, useLayoutEffect, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import type { AppDispatch } from '../store';
import { replaceWinterForecast, selectWinterForecast } from '../store/winterSlice';
import { getWinterStorageKey, loadWinterAutosave, saveWinterAutosave } from '../utils/winterPersistence';

const DEBOUNCE_MS = 5000;
interface Scope { userId?: string | null; enabled: boolean }
let activeRestoredScope: string | null = null;

/** True when pending edits belong to a scope that is ending. */
const shouldFlushScope = (previous: Scope, userId: string | null | undefined, enabled: boolean): boolean =>
  previous.enabled && (previous.userId !== userId || !enabled);

/** Restores the Winter session and flushes pending edits before account-scope changes. */
export const useWinterAutoSave = (userId?: string | null, enabled = true): void => {
  const dispatch = useDispatch<AppDispatch>();
  const forecast = useSelector(selectWinterForecast);
  const previousScope = useRef<Scope>({ userId, enabled });
  const latestForecast = useRef(forecast);
  const restoredScope = useRef<string | null>(null);

  useLayoutEffect(() => {
    const oldScope = previousScope.current;
    if (shouldFlushScope(oldScope, userId, enabled)) {
      try { saveWinterAutosave(latestForecast.current, oldScope.userId); } catch { /* local storage may be unavailable */ }
    }
    previousScope.current = { userId, enabled };
    latestForecast.current = forecast;
  }, [userId, enabled, forecast]);

  useEffect(() => {
    if (enabled) {
      const scopeKey = getWinterStorageKey(userId);
      if (activeRestoredScope === scopeKey) {
        restoredScope.current = scopeKey;
      } else {
        dispatch(replaceWinterForecast(loadWinterAutosave(userId)));
        activeRestoredScope = scopeKey;
        restoredScope.current = scopeKey;
      }
    }
  }, [dispatch, enabled, userId]);

  useEffect(() => {
    /** Flushes the latest restored forecast before reload or close discards its debounce. */
    const handlePageHide = () => {
      if (enabled && restoredScope.current === getWinterStorageKey(userId)) {
        try { saveWinterAutosave(latestForecast.current, userId); } catch { /* local storage may be unavailable */ }
      }
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [enabled, userId]);

  useEffect(() => {
    if (!enabled || restoredScope.current !== getWinterStorageKey(userId)) return;
    const snapshot = forecast;
    const timeout = setTimeout(() => {
      try { saveWinterAutosave(snapshot, userId); } catch { /* local storage may be unavailable */ }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timeout);
      if (latestForecast.current === snapshot) {
        try { saveWinterAutosave(snapshot, userId); } catch { /* local storage may be unavailable */ }
      }
    };
  }, [enabled, forecast, userId]);
};

/** Returns the storage key this hook autosaves under. */
export const getWinterAutoSaveKey = (userId?: string | null): string => getWinterStorageKey(userId);
