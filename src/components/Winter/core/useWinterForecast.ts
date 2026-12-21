// @codescene(disable:"Overall Code Complexity")
/**
 * Winter forecast controller. Layers, categories, polygon areas, and drawing
 * undo/redo live in the Winter Redux slice; editor-only fields (selections,
 * windows, timeline, discussion, title) stay local until #1918. The existing
 * components keep rendering the legacy document shape through an adapter.
 * The legacy local draft stays readable and the Redux envelope autosaves
 * through `useWinterAutoSave`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import type { AppDispatch } from '../../../store';
import {
  redoWinterEdit,
  replaceWinterForecast,
  selectWinterCanRedo,
  selectWinterCanUndo,
  selectWinterForecast,
  setWinterAreas,
  setWinterLayers,
  undoWinterEdit,
} from '../../../store/winterSlice';
import { useWinterAutoSave } from '../../../hooks/useWinterAutoSave';
import { getWinterStorageKey as getWinterEnvelopeKey, loadWinterAutosaveOutcome } from '../../../utils/winterPersistence';
import { createBlankDoc } from './winterModel';
import { getWinterStorageKey, loadWinterDocOutcome, saveWinterDoc } from './winterPersistence';
import {
  editorFieldsFromDoc,
  editorOverridesFromLayers,
  isEqual,
  legacyAreasToStored,
  legacyDocToStoredForecast,
  legacyLayersToStored,
  projectWinterDoc,
  storedForecastToLegacyFields,
  syncOverridesWithEdit,
  type ActiveCategoryOverrides,
  type ThresholdOverrides,
  type WinterEditorFields,
} from './winterReduxModel';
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

const hasStoredEnvelope = (userId?: string | null): boolean => {
  try {
    return localStorage.getItem(getWinterEnvelopeKey(userId)) !== null;
  } catch {
    return false;
  }
};

// @codescene(disable:"Complex Method", disable:"Large Method", disable:"Overall Code Complexity")
// skipcq: JS-D1001
export const useWinterForecast = (userId?: string | null, enabled = true): WinterForecastController => {
  const dispatch = useDispatch<AppDispatch>();
  useWinterAutoSave(userId, enabled);
  const forecast = useSelector(selectWinterForecast);
  const canUndo = useSelector(selectWinterCanUndo);
  const canRedo = useSelector(selectWinterCanRedo);

  const [initialLegacy] = useState<WinterForecastDoc>(() => (enabled ? loadWinterDocOutcome(userId).doc : createBlankDoc()));
  const [editor, setEditor] = useState<WinterEditorFields>(() => editorFieldsFromDoc(initialLegacy));
  const [activeCategories, setActiveCategories] = useState<ActiveCategoryOverrides>(
    () => editorOverridesFromLayers(initialLegacy.layers).activeCategories,
  );
  const [thresholds, setThresholds] = useState<ThresholdOverrides>(
    () => editorOverridesFromLayers(initialLegacy.layers).thresholds,
  );
  const doc = useMemo(
    () => projectWinterDoc(editor, forecast, activeCategories, thresholds),
    [editor, forecast, activeCategories, thresholds],
  );

  const [tool, setToolState] = useState<WinterTool>('select');
  const [pickedAreaId, setPickedAreaId] = useState<string | null>(null);
  const selectedAreaId = pickedAreaId && doc.areas.some((area) => area.id === pickedAreaId) ? pickedAreaId : null;

  const [discussionResetKey, setDiscussionResetKey] = useState(0);
  const [saveStatus, setSaveStatus] = useState<WinterSaveStatus>('saved');
  const [lastSaved, setLastSaved] = useState<Date>(() => new Date());
  const dirtyRef = useRef(false);
  const restoredScopeRef = useRef<string | null>(null);
  const previousUserRef = useRef<string | null | undefined>(userId);
  const docRef = useRef(doc);
  const forecastRef = useRef(forecast);
  const activeCategoriesRef = useRef(activeCategories);
  const thresholdsRef = useRef(thresholds);
  docRef.current = doc;
  forecastRef.current = forecast;
  activeCategoriesRef.current = activeCategories;
  thresholdsRef.current = thresholds;

  // Restore the account's draft when auth becomes ready or the signed-in account changes.
  useEffect(() => {
    if (!enabled) return;
    const scopeKey = getWinterStorageKey(userId);
    if (restoredScopeRef.current === scopeKey) return;
    let previousSaveFailed = false;
    if (restoredScopeRef.current !== null && dirtyRef.current) {
      previousSaveFailed = !saveWinterDoc(docRef.current, previousUserRef.current);
    }
    const legacyOutcome = loadWinterDocOutcome(userId);
    const envelopeOutcome = loadWinterAutosaveOutcome(userId);
    const useEnvelope = hasStoredEnvelope(userId) && !envelopeOutcome.rejectedStoredSave;
    const nextForecast = useEnvelope
      ? envelopeOutcome.forecast
      : legacyDocToStoredForecast(legacyOutcome.doc, envelopeOutcome.forecast);
    const nextEditor = legacyOutcome.stored
      ? editorFieldsFromDoc(legacyOutcome.doc)
      : (useEnvelope ? storedForecastToLegacyFields(nextForecast) : editorFieldsFromDoc(legacyOutcome.doc));
    const nextOverrides = legacyOutcome.stored
      ? editorOverridesFromLayers(legacyOutcome.doc.layers)
      : { activeCategories: {}, thresholds: {} };
    dirtyRef.current = false;
    forecastRef.current = nextForecast;
    activeCategoriesRef.current = nextOverrides.activeCategories;
    thresholdsRef.current = nextOverrides.thresholds;
    docRef.current = projectWinterDoc(nextEditor, nextForecast, nextOverrides.activeCategories, nextOverrides.thresholds);
    dispatch(replaceWinterForecast(nextForecast));
    setEditor(nextEditor);
    setActiveCategories(nextOverrides.activeCategories);
    setThresholds(nextOverrides.thresholds);
    setToolState('select');
    setPickedAreaId(null);
    setDiscussionResetKey((key) => key + 1);
    setSaveStatus(previousSaveFailed ? 'error' : 'saved');
    restoredScopeRef.current = scopeKey;
    previousUserRef.current = userId;
  }, [dispatch, enabled, userId]);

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
    const previousForecast = forecastRef.current;
    const nextLayers = legacyLayersToStored(nextDoc.layers, previousForecast.layers);
    const nextAreas = legacyAreasToStored(nextDoc.areas, previousForecast.areas);
    let nextForecast = previousForecast;
    if (!isEqual(previousForecast.layers, nextLayers)) {
      dispatch(setWinterLayers(nextLayers));
      nextForecast = { ...nextForecast, layers: nextLayers };
    }
    if (!isEqual(previousForecast.areas, nextAreas)) {
      dispatch(setWinterAreas(nextAreas));
      nextForecast = { ...nextForecast, areas: nextAreas };
    }
    const nextOverrides = syncOverridesWithEdit(
      activeCategoriesRef.current,
      thresholdsRef.current,
      currentDoc.layers,
      nextDoc.layers,
    );
    const nextEditor = editorFieldsFromDoc(nextDoc);
    const projected = projectWinterDoc(nextEditor, nextForecast, nextOverrides.activeCategories, nextOverrides.thresholds);
    forecastRef.current = nextForecast;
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
  const commitAreas = useCallback((updater: (areas: WinterArea[]) => WinterArea[], _coalesceKey?: string): boolean => {
    const currentDoc = docRef.current;
    const nextAreasLegacy = updater(currentDoc.areas);
    if (nextAreasLegacy === currentDoc.areas) return false;
    const previousForecast = forecastRef.current;
    const nextAreas = legacyAreasToStored(nextAreasLegacy, previousForecast.areas);
    if (isEqual(previousForecast.areas, nextAreas)) return false;
    dispatch(setWinterAreas(nextAreas));
    const nextForecast = { ...previousForecast, areas: nextAreas };
    forecastRef.current = nextForecast;
    const projected = projectWinterDoc(
      editorFieldsFromDoc(currentDoc),
      nextForecast,
      activeCategoriesRef.current,
      thresholdsRef.current,
    );
    docRef.current = projected;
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
    setToolState('select');
    setPickedAreaId(null);
    setDiscussionResetKey((key) => key + 1);
    setSaveStatus(enabled ? 'saving' : 'saved');
  }, [dispatch, enabled]);

  // skipcq: JS-D1001
  const undo = useCallback(() => {
    if (!canUndo) return;
    dispatch(undoWinterEdit());
    dirtyRef.current = true;
  }, [canUndo, dispatch]);

  // skipcq: JS-D1001
  const redo = useCallback(() => {
    if (!canRedo) return;
    dispatch(redoWinterEdit());
    dirtyRef.current = true;
  }, [canRedo, dispatch]);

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
