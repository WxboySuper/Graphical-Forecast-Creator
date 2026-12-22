// @codescene(disable:"Overall Code Complexity")
/**
 * Winter forecast controller. Layers, categories, polygon areas, windows, and
 * timeline entries live in the Winter Redux slice with drawing undo/redo;
 * editor-only fields (selections, free-text time labels, discussion, title)
 * stay local. The existing components keep rendering the legacy document
 * shape through an adapter. The legacy local draft stays readable and the
 * Redux envelope autosaves through `useWinterAutoSave`.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import type { AppDispatch } from '../../../store';
import {
  coalesceWinterAreas,
  redoWinterEdit,
  replaceWinterForecast,
  selectWinterCanRedo,
  selectWinterCanUndo,
  selectWinterForecast,
  setWinterAmountUnit,
  setWinterAreas,
  setWinterDiscussion,
  setWinterLayers,
  setWinterTimelineEntries,
  setWinterTitle,
  setWinterWindows,
  undoWinterEdit,
} from '../../../store/winterSlice';
import { useWinterAutoSave } from '../../../hooks/useWinterAutoSave';
import { getWinterStorageKey, saveWinterDoc } from './winterPersistence';
import {
  buildAreasUpdate,
  buildForecastUpdate,
  shouldCoalesceAreas,
  syncOverridesForDoc,
  type AreaCoalesceMarker,
  type ForecastUpdate,
} from './winterEditableSync';
import {
  editorFieldsFromDoc,
  editorOverridesFromLayers,
  legacyDocToStoredForecast,
  projectWinterDoc,
  projectWinterDocParts,
  storedAreasToLegacy,
  storedForecastToLegacyFields,
  storedLayersToLegacy,
  type ActiveCategoryOverrides,
  type ThresholdOverrides,
  type WinterEditorFields,
} from './winterReduxModel';
import { resolveInitialWinterState, resolveWinterRestore } from './winterRestore';
import { getWinterHistoryAction, isWinterTextEntryTarget } from './winterHistoryShortcuts';
import type { WinterArea, WinterForecastDoc, WinterTool } from './winterTypes';
import type { WinterForecast } from '../../../types/winter';

const AUTOSAVE_DELAY_MS = 450;

const dispatchForecastUpdate = (dispatch: AppDispatch, update: ForecastUpdate): void => {
  if (update.amountUnitChanged) dispatch(setWinterAmountUnit(update.forecast.amountUnit));
  if (update.titleChanged) dispatch(setWinterTitle(update.forecast.title));
  if (update.discussionChanged) dispatch(setWinterDiscussion(update.forecast.discussion));
  if (update.windowsChanged) dispatch(setWinterWindows(update.windows));
  if (update.layersChanged) dispatch(setWinterLayers(update.layers));
  if (update.areasChanged) dispatch(setWinterAreas(update.areas));
  if (update.timelineChanged) dispatch(setWinterTimelineEntries(update.timeline));
};

export type WinterSaveStatus = 'saved' | 'saving' | 'error';

export interface WinterForecastController {
  doc: WinterForecastDoc;
  updateDoc: (updater: (previous: WinterForecastDoc) => WinterForecastDoc) => WinterForecastDoc;
  commitAreas: (updater: (areas: WinterArea[]) => WinterArea[], coalesceKey?: string) => boolean;
  replaceDoc: (next: WinterForecastDoc) => void;
  /** Replaces the editor with a stored Winter forecast, such as one opened from the cloud. */
  replaceStoredForecast: (forecast: WinterForecast) => void;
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
  const dispatch = useDispatch<AppDispatch>();
  const { syncRestoredBaseline } = useWinterAutoSave(userId, enabled);
  const forecast = useSelector(selectWinterForecast);
  const canUndo = useSelector(selectWinterCanUndo);
  const canRedo = useSelector(selectWinterCanRedo);

  const [initialState] = useState(() => resolveInitialWinterState(enabled, userId));
  const initialRestore = initialState.restore;
  const [editor, setEditor] = useState<WinterEditorFields>(initialState.editor);
  const [activeCategories, setActiveCategories] = useState<ActiveCategoryOverrides>(initialState.activeCategories);
  const [thresholds, setThresholds] = useState<ThresholdOverrides>(initialState.thresholds);
  const restoredScopeRef = useRef<string | null>(null);
  const displayForecast = restoredScopeRef.current === null && initialRestore ? initialRestore.forecast : forecast;
  const projectedLayers = useMemo(
    () => storedLayersToLegacy(displayForecast.layers, activeCategories, thresholds),
    [displayForecast.layers, activeCategories, thresholds],
  );
  const projectedAreas = useMemo(
    () => storedAreasToLegacy(displayForecast.areas),
    [displayForecast.areas],
  );
  const doc = useMemo(
    () => projectWinterDocParts(editor, {
      title: displayForecast.title,
      discussion: displayForecast.discussion,
      layers: projectedLayers,
      areas: projectedAreas,
      amountUnit: displayForecast.amountUnit,
      windows: displayForecast.windows,
      timeline: displayForecast.timeline,
    }),
    [editor, projectedLayers, projectedAreas, displayForecast.title, displayForecast.discussion, displayForecast.amountUnit, displayForecast.windows, displayForecast.timeline],
  );

  const [tool, setToolState] = useState<WinterTool>('select');
  const [pickedAreaId, setPickedAreaId] = useState<string | null>(null);
  const selectedAreaId = pickedAreaId && doc.areas.some((area) => area.id === pickedAreaId) ? pickedAreaId : null;

  const [discussionResetKey, setDiscussionResetKey] = useState(0);
  const [saveStatus, setSaveStatus] = useState<WinterSaveStatus>('saved');
  const [lastSaved, setLastSaved] = useState<Date>(() => new Date());
  const dirtyRef = useRef(false);
  const previousUserRef = useRef<string | null | undefined>(userId);
  const areaCoalesceRef = useRef<AreaCoalesceMarker | null>(null);
  const docRef = useRef(doc);
  const forecastRef = useRef(displayForecast);
  const activeCategoriesRef = useRef(activeCategories);
  const thresholdsRef = useRef(thresholds);
  docRef.current = doc;
  forecastRef.current = displayForecast;
  activeCategoriesRef.current = activeCategories;
  thresholdsRef.current = thresholds;

  // Restore the account's draft before paint when auth becomes ready or the signed-in account changes.
  useLayoutEffect(() => {
    if (!enabled) return;
    const scopeKey = getWinterStorageKey(userId);
    if (restoredScopeRef.current === scopeKey) return;
    let previousSaveFailed = false;
    if (restoredScopeRef.current !== null && dirtyRef.current) {
      previousSaveFailed = !saveWinterDoc(docRef.current, previousUserRef.current);
    }
    const restore = resolveWinterRestore(userId);
    dirtyRef.current = false;
    areaCoalesceRef.current = null;
    forecastRef.current = restore.forecast;
    activeCategoriesRef.current = restore.activeCategories;
    thresholdsRef.current = restore.thresholds;
    docRef.current = projectWinterDoc(restore.editor, restore.forecast, restore.activeCategories, restore.thresholds);
    dispatch(replaceWinterForecast(restore.forecast));
    syncRestoredBaseline(restore.forecast);
    setEditor(restore.editor);
    setActiveCategories(restore.activeCategories);
    setThresholds(restore.thresholds);
    setToolState('select');
    setPickedAreaId(null);
    setDiscussionResetKey((key) => key + 1);
    setSaveStatus(previousSaveFailed ? 'error' : 'saved');
    restoredScopeRef.current = scopeKey;
    previousUserRef.current = userId;
  }, [dispatch, enabled, syncRestoredBaseline, userId]);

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
    const currentDoc = docRef.current;
    const nextDoc = updater(currentDoc);
    if (nextDoc === currentDoc) return nextDoc;
    const update = buildForecastUpdate(nextDoc, forecastRef.current, currentDoc);
    dispatchForecastUpdate(dispatch, update);
    const nextOverrides = syncOverridesForDoc(
      activeCategoriesRef.current,
      thresholdsRef.current,
      currentDoc.layers,
      nextDoc.layers,
    );
    const nextEditor = editorFieldsFromDoc(nextDoc);
    const projected = projectWinterDoc(nextEditor, update.forecast, nextOverrides.activeCategories, nextOverrides.thresholds);
    forecastRef.current = update.forecast;
    activeCategoriesRef.current = nextOverrides.activeCategories;
    thresholdsRef.current = nextOverrides.thresholds;
    docRef.current = projected;
    setEditor(nextEditor);
    setActiveCategories(nextOverrides.activeCategories);
    setThresholds(nextOverrides.thresholds);
    dirtyRef.current = true;
    return projected;
  }, [dispatch]);

  // skipcq: JS-D1001
  const commitAreas = useCallback((updater: (areas: WinterArea[]) => WinterArea[], coalesceKey?: string): boolean => {
    const currentDoc = docRef.current;
    const nextAreasLegacy = updater(currentDoc.areas);
    if (nextAreasLegacy === currentDoc.areas) return false;
    const update = buildAreasUpdate(nextAreasLegacy, forecastRef.current);
    if (!update.areasChanged) return false;
    const now = Date.now();
    if (shouldCoalesceAreas(areaCoalesceRef.current, coalesceKey, now)) {
      dispatch(coalesceWinterAreas(update.areas));
    } else {
      dispatch(setWinterAreas(update.areas));
    }
    areaCoalesceRef.current = coalesceKey ? { key: coalesceKey, at: now } : null;
    forecastRef.current = update.forecast;
    docRef.current = projectWinterDoc(
      editorFieldsFromDoc(currentDoc),
      update.forecast,
      activeCategoriesRef.current,
      thresholdsRef.current,
    );
    dirtyRef.current = true;
    return true;
  }, [dispatch]);

  // skipcq: JS-D1001
  const replaceDoc = useCallback((next: WinterForecastDoc) => {
    const nextForecast = legacyDocToStoredForecast(next, forecastRef.current, false);
    const nextEditor = editorFieldsFromDoc(next);
    const nextOverrides = editorOverridesFromLayers(next.layers);
    forecastRef.current = nextForecast;
    activeCategoriesRef.current = nextOverrides.activeCategories;
    thresholdsRef.current = nextOverrides.thresholds;
    docRef.current = projectWinterDoc(nextEditor, nextForecast, nextOverrides.activeCategories, nextOverrides.thresholds);
    dispatch(replaceWinterForecast(nextForecast));
    setEditor(nextEditor);
    setActiveCategories(nextOverrides.activeCategories);
    setThresholds(nextOverrides.thresholds);
    dirtyRef.current = true;
    areaCoalesceRef.current = null;
    setToolState('select');
    setPickedAreaId(null);
    setDiscussionResetKey((key) => key + 1);
    setSaveStatus(enabled ? 'saving' : 'saved');
  }, [dispatch, enabled]);

  // skipcq: JS-D1001
  const replaceStoredForecast = useCallback((stored: WinterForecast) => {
    // Editor fields come from the stored forecast alone, so the open document's free-text times never leak into the copy.
    const nextEditor = storedForecastToLegacyFields(stored);
    const nextOverrides = editorOverridesFromLayers(storedLayersToLegacy(stored.layers, {}, {}));
    forecastRef.current = stored;
    activeCategoriesRef.current = nextOverrides.activeCategories;
    thresholdsRef.current = nextOverrides.thresholds;
    docRef.current = projectWinterDoc(nextEditor, stored, nextOverrides.activeCategories, nextOverrides.thresholds);
    dispatch(replaceWinterForecast(stored));
    setEditor(nextEditor);
    setActiveCategories(nextOverrides.activeCategories);
    setThresholds(nextOverrides.thresholds);
    dirtyRef.current = true;
    areaCoalesceRef.current = null;
    setToolState('select');
    setPickedAreaId(null);
    setDiscussionResetKey((key) => key + 1);
    setSaveStatus(enabled ? 'saving' : 'saved');
  }, [dispatch, enabled]);

  // skipcq: JS-D1001
  const undo = useCallback(() => {
    if (!canUndo) return;
    dispatch(undoWinterEdit());
    areaCoalesceRef.current = null;
    dirtyRef.current = true;
  }, [canUndo, dispatch]);

  // skipcq: JS-D1001
  const redo = useCallback(() => {
    if (!canRedo) return;
    dispatch(redoWinterEdit());
    areaCoalesceRef.current = null;
    dirtyRef.current = true;
  }, [canRedo, dispatch]);

  // Ctrl/Cmd+Z and Ctrl+Y (or Ctrl/Cmd+Shift+Z) drive the same history as the toolbar, but never inside text entry.
  useEffect(() => {
    if (!enabled) return undefined;
    // skipcq: JS-D1001
    const handleHistoryKey = (event: KeyboardEvent): void => {
      const action = getWinterHistoryAction(event);
      if (!action || isWinterTextEntryTarget(event.target)) return;
      event.preventDefault();
      if (action === 'undo') undo();
      else redo();
    };
    window.addEventListener('keydown', handleHistoryKey);
    return () => window.removeEventListener('keydown', handleHistoryKey);
  }, [enabled, undo, redo]);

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
    replaceStoredForecast,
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
