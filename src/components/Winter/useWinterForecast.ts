/**
 * Winter forecast state: one reducer with undo and redo over the pure model in
 * `winterModel.ts`, saved to this browser on every change. Selection and tool
 * state are not part of the forecast and are not undone.
 */
import { useCallback, useEffect, useReducer, useState } from 'react';
import {
  applyWinterAction,
  emptyWinterForecast,
  normalizeWinterForecast,
  type WinterAction,
  type WinterForecast,
} from './winterModel';

export const WINTER_STORAGE_KEY = 'gfc.winter.workspace.v1';
const HISTORY_LIMIT = 100;

interface HistoryState {
  past: WinterForecast[];
  present: WinterForecast;
  future: WinterForecast[];
}

type HistoryAction = { type: 'edit'; action: WinterAction } | { type: 'undo' } | { type: 'redo' };

const historyReducer = (state: HistoryState, event: HistoryAction): HistoryState => {
  switch (event.type) {
    case 'edit': {
      const present = applyWinterAction(state.present, event.action);
      if (present === state.present) return state;
      return { past: [...state.past.slice(-(HISTORY_LIMIT - 1)), state.present], present, future: [] };
    }
    case 'undo': {
      const previous = state.past[state.past.length - 1];
      if (!previous) return state;
      return { past: state.past.slice(0, -1), present: previous, future: [state.present, ...state.future] };
    }
    case 'redo': {
      const [next, ...rest] = state.future;
      if (!next) return state;
      return { past: [...state.past, state.present], present: next, future: rest };
    }
    default:
      return state;
  }
};

/** Reads the saved forecast, or an empty first-visit forecast when nothing is saved or the data is unreadable. */
export const loadSavedWinterForecast = (): WinterForecast => {
  try {
    const raw = window.localStorage.getItem(WINTER_STORAGE_KEY);
    if (raw) return normalizeWinterForecast(JSON.parse(raw)) ?? emptyWinterForecast();
  } catch {
    // Unreadable or blocked storage: start empty and keep working in memory.
  }
  return emptyWinterForecast();
};

const saveWinterForecast = (forecast: WinterForecast): boolean => {
  try {
    window.localStorage.setItem(WINTER_STORAGE_KEY, JSON.stringify(forecast));
    return true;
  } catch {
    return false;
  }
};

export interface WinterForecastState {
  forecast: WinterForecast;
  /** Applies one edit. Edits that change nothing are not recorded in history. */
  dispatch: (action: WinterAction) => void;
  /** Replaces the whole forecast (sample, import, or clear). Undoable like any edit. */
  replace: (forecast: WinterForecast) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** Whether the last change reached this browser's storage. */
  saved: boolean;
}

export const useWinterForecast = (initial: () => WinterForecast = loadSavedWinterForecast): WinterForecastState => {
  const [state, send] = useReducer(historyReducer, undefined, () => ({ past: [], present: initial(), future: [] }));
  const { present } = state;
  const [saved, setSaved] = useState(true);

  useEffect(() => {
    setSaved(saveWinterForecast(present));
  }, [present]);

  const dispatch = useCallback((action: WinterAction) => send({ type: 'edit', action }), []);
  const replace = useCallback((forecast: WinterForecast) => send({ type: 'edit', action: { type: 'replaceForecast', forecast } }), []);
  const undo = useCallback(() => send({ type: 'undo' }), []);
  const redo = useCallback(() => send({ type: 'redo' }), []);

  return {
    forecast: present,
    dispatch,
    replace,
    undo,
    redo,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    saved,
  };
};
