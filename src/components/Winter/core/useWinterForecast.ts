// @codescene(disable:"Overall Code Complexity")
/**
 * Local Winter forecast state: document, area undo/redo history, map tool,
 * selection, account-scoped persistence, and debounced local autosave with a
 * visible failure state and an exit flush. No cloud or server calls happen here.
 * Layouts own this hook and render their own chrome around the shared model.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createBlankDoc } from './winterModel';
import { getWinterStorageKey, loadWinterDoc, saveWinterDoc } from './winterPersistence';
import type { WinterArea, WinterForecastDoc, WinterLayer, WinterTool } from './winterTypes';

const MAX_HISTORY = 50;
const COALESCE_WINDOW_MS = 1500;
const AUTOSAVE_DELAY_MS = 450;

export type WinterSaveStatus = 'saved' | 'saving' | 'error';

interface HistoryEntry {
  areas: WinterArea[];
  layers: WinterLayer[];
}

interface HistoryStacks {
  past: HistoryEntry[];
  future: HistoryEntry[];
}

export interface WinterForecastController {
  doc: WinterForecastDoc;
  updateDoc: (updater: (previous: WinterForecastDoc) => WinterForecastDoc) => WinterForecastDoc;
  commitAreas: (updater: (areas: WinterArea[]) => WinterArea[], coalesceKey?: string) => boolean;
  replaceDoc: (next: WinterForecastDoc) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  tool: WinterTool;
  setTool: (tool: WinterTool) => void;
  selectedAreaId: string | null;
  selectArea: (id: string | null) => void;
  setActiveWindowId: (id: string | null) => void;
  setActiveLayerId: (id: string | null) => void;
  saveStatus: WinterSaveStatus;
  lastSaved: Date;
  discussionResetKey: number;
}

/** Restores any missing categories referenced by undone areas from the history snapshot. */
const restoreMissingCategories = (
  currentLayers: WinterLayer[],
  snapshotLayers: WinterLayer[],
  areas: WinterArea[],
): WinterLayer[] => {
  const required = new Map<string, Set<string>>();
  for (const area of areas) {
    if (!area.categoryId) continue;
    const set = required.get(area.layerId) ?? new Set<string>();
    set.add(area.categoryId);
    required.set(area.layerId, set);
  }
  return currentLayers.map((layer) => {
    const needed = required.get(layer.id);
    if (!needed) return layer;
    const missing = [...needed].filter((categoryId) => !layer.categories.some((category) => category.id === categoryId));
    if (missing.length === 0) return layer;
    const snapshot = snapshotLayers.find((item) => item.id === layer.id);
    const restored = missing.flatMap((categoryId) => {
      const category = snapshot?.categories.find((item) => item.id === categoryId);
      return category ? [category] : [];
    });
    return restored.length > 0 ? { ...layer, categories: [...layer.categories, ...restored] } : layer;
  });
};

// skipcq: JS-D1001
// @codescene(disable:"Complex Method", disable:"Large Method", disable:"Overall Code Complexity")
// skipcq: JS-D1001
export const useWinterForecast = (userId?: string | null, enabled = true): WinterForecastController => {
  const [doc, setDoc] = useState<WinterForecastDoc>(() => (enabled ? loadWinterDoc(userId) : createBlankDoc()));
  const docRef = useRef(doc);

  const [tool, setToolState] = useState<WinterTool>('select');
  const [pickedAreaId, setPickedAreaId] = useState<string | null>(null);
  const selectedAreaId = pickedAreaId && doc.areas.some((area) => area.id === pickedAreaId) ? pickedAreaId : null;

  const [history, setHistory] = useState<HistoryStacks>({ past: [], future: [] });
  const historyRef = useRef<HistoryStacks>({ past: [], future: [] });
  const lastEditRef = useRef<{ key: string; at: number } | null>(null);
  const [discussionResetKey, setDiscussionResetKey] = useState(0);

  const [saveStatus, setSaveStatus] = useState<WinterSaveStatus>('saved');
  const [lastSaved, setLastSaved] = useState<Date>(() => new Date());
  const dirtyRef = useRef(false);
  const restoredScopeRef = useRef<string | null>(enabled ? getWinterStorageKey(userId) : null);
  const previousUserRef = useRef<string | null | undefined>(userId);

  // skipcq: JS-D1001
  const applyDoc = useCallback((next: WinterForecastDoc) => {
    docRef.current = next;
    setDoc(next);
  }, []);

  const resetHistory = useCallback(() => {
    const empty: HistoryStacks = { past: [], future: [] };
    historyRef.current = empty;
    lastEditRef.current = null;
    setHistory(empty);
  }, []);

  // Restore the account's draft when auth becomes ready or the signed-in account changes.
  useEffect(() => {
    if (!enabled) return;
    const scopeKey = getWinterStorageKey(userId);
    if (restoredScopeRef.current === scopeKey) return;
    let previousSaveFailed = false;
    if (restoredScopeRef.current !== null && dirtyRef.current) {
      previousSaveFailed = !saveWinterDoc(docRef.current, previousUserRef.current);
    }
    const nextDoc = loadWinterDoc(userId);
    dirtyRef.current = false;
    applyDoc(nextDoc);
    resetHistory();
    setToolState('select');
    setPickedAreaId(null);
    setDiscussionResetKey((key) => key + 1);
    setSaveStatus(previousSaveFailed ? 'error' : 'saved');
    restoredScopeRef.current = scopeKey;
    previousUserRef.current = userId;
  }, [applyDoc, enabled, resetHistory, userId]);

  // Save after a short pause on edits; a failed write stays visible as an error instead of claiming success.
  useEffect(() => {
    if (!enabled || !dirtyRef.current) return undefined;
    if (restoredScopeRef.current !== getWinterStorageKey(userId)) return undefined;
    setSaveStatus('saving');
    const timer = window.setTimeout(() => {
      if (saveWinterDoc(doc, userId)) {
        dirtyRef.current = false;
        setSaveStatus('saved');
        setLastSaved(new Date());
      } else {
        setSaveStatus('error');
      }
    }, AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [doc, enabled, userId]);

  // Flush the latest edit before leaving the page or switching accounts.
  useEffect(() => {
    if (!enabled) return undefined;
    // skipcq: JS-D1001
    const flush = (): void => {
      if (!dirtyRef.current) return;
      if (saveWinterDoc(docRef.current, userId)) dirtyRef.current = false;
    };
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [enabled, userId]);

  const updateDoc = useCallback((updater: (previous: WinterForecastDoc) => WinterForecastDoc): WinterForecastDoc => {
    const previous = docRef.current;
    const next = updater(previous);
    if (next !== previous) {
      dirtyRef.current = true;
      docRef.current = next;
      setDoc(next);
    }
    return next;
  }, []);

  const commitAreas = useCallback((updater: (areas: WinterArea[]) => WinterArea[], coalesceKey?: string): boolean => {
    const previous = docRef.current;
    const nextAreas = updater(previous.areas);
    if (nextAreas === previous.areas) return false;
    const now = Date.now();
    const last = lastEditRef.current;
    const merges = Boolean(coalesceKey) && last !== null && last.key === coalesceKey && now - last.at < COALESCE_WINDOW_MS;
    const stacks = historyRef.current;
    const entry: HistoryEntry = { areas: previous.areas, layers: previous.layers };
    const past = merges ? stacks.past : [...stacks.past, entry].slice(-MAX_HISTORY);
    const nextStacks: HistoryStacks = { past, future: [] };
    historyRef.current = nextStacks;
    setHistory(nextStacks);
    lastEditRef.current = coalesceKey ? { key: coalesceKey, at: now } : null;
    const next = { ...previous, areas: nextAreas };
    dirtyRef.current = true;
    applyDoc(next);
    return true;
  }, [applyDoc]);

  const replaceDoc = useCallback((next: WinterForecastDoc) => {
    dirtyRef.current = true;
    applyDoc(next);
    resetHistory();
    setToolState('select');
    setPickedAreaId(null);
    setDiscussionResetKey((key) => key + 1);
    setSaveStatus('saving');
  }, [applyDoc, resetHistory]);

  const undo = useCallback(() => {
    const previous = historyRef.current.past[historyRef.current.past.length - 1];
    if (!previous) return;
    const current: HistoryEntry = { areas: docRef.current.areas, layers: docRef.current.layers };
    const nextStacks: HistoryStacks = {
      past: historyRef.current.past.slice(0, -1),
      future: [...historyRef.current.future, current],
    };
    historyRef.current = nextStacks;
    setHistory(nextStacks);
    lastEditRef.current = null;
    const layers = restoreMissingCategories(docRef.current.layers, previous.layers, previous.areas);
    dirtyRef.current = true;
    applyDoc({ ...docRef.current, layers, areas: previous.areas });
  }, [applyDoc]);

  const redo = useCallback(() => {
    const nextEntry = historyRef.current.future[historyRef.current.future.length - 1];
    if (!nextEntry) return;
    const current: HistoryEntry = { areas: docRef.current.areas, layers: docRef.current.layers };
    const nextStacks: HistoryStacks = {
      past: [...historyRef.current.past, current].slice(-MAX_HISTORY),
      future: historyRef.current.future.slice(0, -1),
    };
    historyRef.current = nextStacks;
    setHistory(nextStacks);
    lastEditRef.current = null;
    const layers = restoreMissingCategories(docRef.current.layers, nextEntry.layers, nextEntry.areas);
    dirtyRef.current = true;
    applyDoc({ ...docRef.current, layers, areas: nextEntry.areas });
  }, [applyDoc]);

  const setTool = useCallback((nextTool: WinterTool) => setToolState(nextTool), []);

  const selectArea = useCallback((id: string | null) => {
    setPickedAreaId(id);
  }, []);

  const setActiveWindowId = useCallback((id: string | null) => {
    updateDoc((previous) => (previous.activeWindowId === id ? previous : { ...previous, activeWindowId: id }));
    setPickedAreaId(null);
    setToolState('select');
  }, [updateDoc]);

  const setActiveLayerId = useCallback((id: string | null) => {
    updateDoc((previous) => (previous.activeLayerId === id ? previous : { ...previous, activeLayerId: id }));
  }, [updateDoc]);

  return {
    doc,
    updateDoc,
    commitAreas,
    replaceDoc,
    undo,
    redo,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    tool,
    setTool,
    selectedAreaId,
    selectArea,
    setActiveWindowId,
    setActiveLayerId,
    saveStatus,
    lastSaved,
    discussionResetKey,
  };
};
