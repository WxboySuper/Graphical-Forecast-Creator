// @codescene(disable:"Overall Code Complexity")
/**
 * Winter forecast controller. Layers, categories, polygon areas, and drawing
 * undo/redo live in the Winter Redux slice; editor-only fields (selections,
 * windows, timeline, discussion, title) stay local until #1918. The existing
 * components keep rendering the legacy document shape through an adapter.
 * The legacy local draft stays readable and the Redux envelope autosaves
 * through `useWinterAutoSave`.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import type { AppDispatch } from '../../../store';
import type { WinterForecast } from '../../../types/winter';
import {
  coalesceWinterAreas,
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
  projectWinterDocParts,
  storedAreasToLegacy,
  storedForecastToLegacyFields,
  storedLayersToLegacy,
  syncOverridesWithEdit,
  type ActiveCategoryOverrides,
  type ThresholdOverrides,
  type WinterEditorFields,
} from './winterReduxModel';
import type { WinterArea, WinterForecastDoc, WinterTool } from './winterTypes';

const AUTOSAVE_DELAY_MS = 450;
const AREA_COALESCE_WINDOW_MS = 1500;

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

interface WinterRestoreState {
  forecast: WinterForecast;
  editor: WinterEditorFields;
  activeCategories: ActiveCategoryOverrides;
  thresholds: ThresholdOverrides;
}

interface AreaCoalesceMarker {
  key: string;
  at: number;
}

const shouldCoalesceAreas = (last: AreaCoalesceMarker | null, key: string | undefined, now: number): boolean =>
  Boolean(key) && last !== null && last.key === key && now - last.at < AREA_COALESCE_WINDOW_MS;

const legacyMatchesEnvelope = (doc: WinterForecastDoc, forecast: WinterForecast): boolean =>
  isEqual(legacyLayersToStored(doc.layers, forecast.layers), forecast.layers)
  && isEqual(legacyAreasToStored(doc.areas, forecast.areas), forecast.areas);

const resolveWinterRestore = (userId?: string | null): WinterRestoreState => {
  const legacyOutcome = loadWinterDocOutcome(userId);
  const envelopeOutcome = loadWinterAutosaveOutcome(userId);
  const envelopeStored = hasStoredEnvelope(userId) && !envelopeOutcome.rejectedStoredSave;
  const legacyMatches = legacyOutcome.stored && legacyMatchesEnvelope(legacyOutcome.doc, envelopeOutcome.forecast);
  const useEnvelope = envelopeStored && (!legacyOutcome.stored || legacyMatches);
  const forecast = useEnvelope
    ? envelopeOutcome.forecast
    : legacyDocToStoredForecast(legacyOutcome.doc, envelopeOutcome.forecast);
  const editor = legacyOutcome.stored
    ? editorFieldsFromDoc(legacyOutcome.doc)
    : (useEnvelope ? storedForecastToLegacyFields(forecast) : editorFieldsFromDoc(legacyOutcome.doc));
  const overrides = legacyOutcome.stored
    ? editorOverridesFromLayers(legacyOutcome.doc.layers)
    : { activeCategories: {}, thresholds: {} };
  return {
    forecast,
    editor,
    activeCategories: overrides.activeCategories,
    thresholds: overrides.thresholds,
  };
};

// @codescene(disable:"Complex Method", disable:"Large Method", disable:"Overall Code Complexity")
// skipcq: JS-D1001
export const useWinterForecast = (userId?: string | null, enabled = true): WinterForecastController => {
  const dispatch = useDispatch<AppDispatch>();
  const { syncRestoredBaseline } = useWinterAutoSave(userId, enabled);
  const forecast = useSelector(selectWinterForecast);
  const canUndo = useSelector(selectWinterCanUndo);
  const canRedo = useSelector(selectWinterCanRedo);

  const [initialRestore] = useState<WinterRestoreState | null>(() => (enabled ? resolveWinterRestore(userId) : null));
  const [editor, setEditor] = useState<WinterEditorFields>(
    () => initialRestore?.editor ?? editorFieldsFromDoc(createBlankDoc()),
  );
  const [activeCategories, setActiveCategories] = useState<ActiveCategoryOverrides>(
    () => initialRestore?.activeCategories ?? {},
  );
  const [thresholds, setThresholds] = useState<ThresholdOverrides>(
    () => initialRestore?.thresholds ?? {},
  );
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
    () => projectWinterDocParts(editor, projectedLayers, projectedAreas),
    [editor, projectedLayers, projectedAreas],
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
    const syncedOverrides = syncOverridesWithEdit(
      activeCategoriesRef.current,
      thresholdsRef.current,
      currentDoc.layers,
      nextDoc.layers,
    );
    const nextActiveCategories = isEqual(activeCategoriesRef.current, syncedOverrides.activeCategories)
      ? activeCategoriesRef.current
      : syncedOverrides.activeCategories;
    const nextThresholds = isEqual(thresholdsRef.current, syncedOverrides.thresholds)
      ? thresholdsRef.current
      : syncedOverrides.thresholds;
    const nextEditor = editorFieldsFromDoc(nextDoc);
    const projected = projectWinterDoc(nextEditor, nextForecast, nextActiveCategories, nextThresholds);
    forecastRef.current = nextForecast;
    activeCategoriesRef.current = nextActiveCategories;
    thresholdsRef.current = nextThresholds;
    docRef.current = projected;
    setEditor(nextEditor);
    setActiveCategories(nextActiveCategories);
    setThresholds(nextThresholds);
    dirtyRef.current = true;
    return projected;
  }, [dispatch]);

  // skipcq: JS-D1001
  const commitAreas = useCallback((updater: (areas: WinterArea[]) => WinterArea[], coalesceKey?: string): boolean => {
    const currentDoc = docRef.current;
    const nextAreasLegacy = updater(currentDoc.areas);
    if (nextAreasLegacy === currentDoc.areas) return false;
    const previousForecast = forecastRef.current;
    const nextAreas = legacyAreasToStored(nextAreasLegacy, previousForecast.areas);
    if (isEqual(previousForecast.areas, nextAreas)) return false;
    const now = Date.now();
    if (shouldCoalesceAreas(areaCoalesceRef.current, coalesceKey, now)) {
      dispatch(coalesceWinterAreas(nextAreas));
    } else {
      dispatch(setWinterAreas(nextAreas));
    }
    areaCoalesceRef.current = coalesceKey ? { key: coalesceKey, at: now } : null;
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
