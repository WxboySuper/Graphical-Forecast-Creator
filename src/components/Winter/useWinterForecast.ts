/**
 * Local Winter forecast state: document, area undo/redo history, map tool,
 * selection, and debounced local autosave. No cloud or server calls happen here.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createExampleDoc,
  parseStoredDoc,
  WINTER_STORAGE_KEY,
} from './winterModel';
import type { WinterArea, WinterForecastDoc, WinterTool } from './winterTypes';

const MAX_HISTORY = 50;
const COALESCE_WINDOW_MS = 1500;

interface HistoryStacks {
  past: WinterArea[][];
  future: WinterArea[][];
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
  saveStatus: 'saved' | 'saving';
  lastSaved: Date;
  discussionResetKey: number;
}

const loadInitialDoc = (): WinterForecastDoc => {
  if (typeof window === 'undefined') return createExampleDoc();
  try {
    const stored = parseStoredDoc(window.localStorage.getItem(WINTER_STORAGE_KEY));
    if (stored) return stored;
  } catch {
    // Storage may be unavailable in private browsing or tests; fall back to the sample.
  }
  return createExampleDoc();
};

export const useWinterForecast = (): WinterForecastController => {
  const [doc, setDoc] = useState<WinterForecastDoc>(loadInitialDoc);
  const docRef = useRef(doc);
  docRef.current = doc;

  const [tool, setToolState] = useState<WinterTool>('select');
  const [pickedAreaId, setPickedAreaId] = useState<string | null>(null);
  const selectedAreaId = pickedAreaId && doc.areas.some((area) => area.id === pickedAreaId) ? pickedAreaId : null;

  const [history, setHistory] = useState<HistoryStacks>({ past: [], future: [] });
  const historyRef = useRef<HistoryStacks>({ past: [], future: [] });
  historyRef.current = history;
  const lastEditRef = useRef<{ key: string; at: number } | null>(null);
  const [discussionResetKey, setDiscussionResetKey] = useState(0);

  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving'>('saved');
  const [lastSaved, setLastSaved] = useState<Date>(() => new Date());
  const didMountRef = useRef(false);

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return undefined;
    }
    setSaveStatus('saving');
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(WINTER_STORAGE_KEY, JSON.stringify(doc));
      } catch {
        // Autosave is best-effort when storage is unavailable.
      }
      setSaveStatus('saved');
      setLastSaved(new Date());
    }, 450);
    return () => window.clearTimeout(timer);
  }, [doc]);

  const updateDoc = useCallback((updater: (previous: WinterForecastDoc) => WinterForecastDoc): WinterForecastDoc => {
    const previous = docRef.current;
    const next = updater(previous);
    if (next !== previous) {
      docRef.current = next;
      setDoc(next);
    }
    return next;
  }, []);

  const resetHistory = useCallback(() => {
    const empty: HistoryStacks = { past: [], future: [] };
    historyRef.current = empty;
    lastEditRef.current = null;
    setHistory(empty);
  }, []);

  const commitAreas = useCallback((updater: (areas: WinterArea[]) => WinterArea[], coalesceKey?: string): boolean => {
    const previous = docRef.current;
    const nextAreas = updater(previous.areas);
    if (nextAreas === previous.areas) return false;
    const now = Date.now();
    const last = lastEditRef.current;
    const merges = Boolean(coalesceKey) && last !== null && last.key === coalesceKey && now - last.at < COALESCE_WINDOW_MS;
    const stacks = historyRef.current;
    const past = merges ? stacks.past : [...stacks.past, previous.areas].slice(-MAX_HISTORY);
    const nextStacks: HistoryStacks = { past, future: [] };
    historyRef.current = nextStacks;
    setHistory(nextStacks);
    lastEditRef.current = coalesceKey ? { key: coalesceKey, at: now } : null;
    const next = { ...previous, areas: nextAreas };
    docRef.current = next;
    setDoc(next);
    return true;
  }, []);

  const replaceDoc = useCallback((next: WinterForecastDoc) => {
    docRef.current = next;
    setDoc(next);
    resetHistory();
    setToolState('select');
    setPickedAreaId(null);
    setDiscussionResetKey((key) => key + 1);
    setSaveStatus('saving');
  }, [resetHistory]);

  const undo = useCallback(() => {
    const previous = historyRef.current.past[historyRef.current.past.length - 1];
    if (!previous) return;
    const currentAreas = docRef.current.areas;
    const nextStacks: HistoryStacks = {
      past: historyRef.current.past.slice(0, -1),
      future: [...historyRef.current.future, currentAreas],
    };
    historyRef.current = nextStacks;
    setHistory(nextStacks);
    lastEditRef.current = null;
    const next = { ...docRef.current, areas: previous };
    docRef.current = next;
    setDoc(next);
  }, []);

  const redo = useCallback(() => {
    const nextAreas = historyRef.current.future[historyRef.current.future.length - 1];
    if (!nextAreas) return;
    const currentAreas = docRef.current.areas;
    const nextStacks: HistoryStacks = {
      past: [...historyRef.current.past, currentAreas].slice(-MAX_HISTORY),
      future: historyRef.current.future.slice(0, -1),
    };
    historyRef.current = nextStacks;
    setHistory(nextStacks);
    lastEditRef.current = null;
    const next = { ...docRef.current, areas: nextAreas };
    docRef.current = next;
    setDoc(next);
  }, []);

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
