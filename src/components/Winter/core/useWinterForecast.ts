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
import { useWinterHistory } from './useWinterHistory';
import type { WinterArea, WinterForecastDoc, WinterTool } from './winterTypes';

const AUTOSAVE_DELAY_MS = 450;

export type WinterSaveStatus = 'saved' | 'saving' | 'error';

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

// @codescene(disable:"Complex Method", disable:"Large Method", disable:"Overall Code Complexity")
// skipcq: JS-D1001
export const useWinterForecast = (userId?: string | null, enabled = true): WinterForecastController => {
  const [doc, setDoc] = useState<WinterForecastDoc>(() => (enabled ? loadWinterDoc(userId) : createBlankDoc()));
  const docRef = useRef(doc);

  const [tool, setToolState] = useState<WinterTool>('select');
  const [pickedAreaId, setPickedAreaId] = useState<string | null>(null);
  const selectedAreaId = pickedAreaId && doc.areas.some((area) => area.id === pickedAreaId) ? pickedAreaId : null;
  const {
    commitAreas: commitHistoryAreas,
    undo: undoHistory,
    redo: redoHistory,
    reset: resetHistory,
    canUndo,
    canRedo,
  } = useWinterHistory();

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
      if (saveWinterDoc(docRef.current, userId)) {
        dirtyRef.current = false;
        setSaveStatus('saved');
        setLastSaved(new Date());
      } else {
        setSaveStatus('error');
      }
    };
    window.addEventListener('pagehide', flush);
    window.addEventListener('winter-layout-switch', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('winter-layout-switch', flush);
      flush();
    };
  }, [enabled, userId]);

  // skipcq: JS-D1001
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

  // skipcq: JS-D1001
  const commitAreas = useCallback((updater: (areas: WinterArea[]) => WinterArea[], coalesceKey?: string): boolean => {
    const next = commitHistoryAreas(docRef.current, updater, coalesceKey);
    if (!next) return false;
    dirtyRef.current = true;
    applyDoc(next);
    return true;
  }, [applyDoc, commitHistoryAreas]);

  // skipcq: JS-D1001
  const replaceDoc = useCallback((next: WinterForecastDoc) => {
    dirtyRef.current = true;
    applyDoc(next);
    resetHistory();
    setToolState('select');
    setPickedAreaId(null);
    setDiscussionResetKey((key) => key + 1);
    setSaveStatus(enabled ? 'saving' : 'saved');
  }, [applyDoc, enabled, resetHistory]);

  // skipcq: JS-D1001
  const undo = useCallback(() => {
    const next = undoHistory(docRef.current);
    if (!next) return;
    dirtyRef.current = true;
    applyDoc(next);
  }, [applyDoc, undoHistory]);

  // skipcq: JS-D1001
  const redo = useCallback(() => {
    const next = redoHistory(docRef.current);
    if (!next) return;
    dirtyRef.current = true;
    applyDoc(next);
  }, [applyDoc, redoHistory]);

  // skipcq: JS-D1001
  const setTool = useCallback((nextTool: WinterTool) => setToolState(nextTool), []);

  // skipcq: JS-D1001
  const selectArea = useCallback((id: string | null) => {
    setPickedAreaId(id);
  }, []);

  // skipcq: JS-D1001
  const setActiveWindowId = useCallback((id: string | null) => {
    updateDoc((previous) => (previous.activeWindowId === id ? previous : { ...previous, activeWindowId: id }));
    setPickedAreaId(null);
    setToolState('select');
  }, [updateDoc]);

  // skipcq: JS-D1001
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
    canUndo,
    canRedo,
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
