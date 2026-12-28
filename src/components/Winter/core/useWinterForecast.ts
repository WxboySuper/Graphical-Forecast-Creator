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
import { useDispatch, useSelector, useStore } from 'react-redux';
import type { AppDispatch } from '../../../store';
import type { WinterCollectionsPatch, WinterState, WinterTimeLabels } from '../../../store/winterSlice';
import { forgetWinterAccountLoaded, isWinterAccountLoaded, markWinterAccountLoaded } from '../../../hooks/useWinterAutoSave';
import {
  coalesceWinterAreas,
  recordWinterTimeLabelEdit,
  redoWinterEdit,
  replaceWinterForecast,
  selectWinterCanRedo,
  selectWinterCanUndo,
  selectWinterForecast,
  changeWinterAmountUnit,
  setWinterAreas,
  setWinterCollections,
  setWinterDiscussion,
  setWinterLayers,
  setWinterTimeLabels,
  setWinterTitle,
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
  isEqual,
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
import { resolveInitialWinterState, resolveWinterRestore, type WinterRestoreState } from './winterRestore';
import { useWinterHistoryShortcuts } from './winterHistoryShortcuts';
import { convertThresholdLabel } from './winterModel';
import type { WinterArea, WinterForecastDoc, WinterTimelineEntry, WinterTool, WinterWindow } from './winterTypes';
import type { WinterAmountUnit, WinterForecast } from '../../../types/winter';

const AUTOSAVE_DELAY_MS = 450;

/**
 * Layer overrides (category, threshold) from the last mounted layout. The saved draft has no
 * overrides for layers deleted in this session, so a layout switch must carry them over too.
 */
// Counts mounted Winter layouts per store, so a layout switch does not forget the loaded mark.
const mountedLayoutsByStore = new WeakMap<object, number>();
const liveOverridesByStore = new WeakMap<
  object,
  { activeCategories: ActiveCategoryOverrides; thresholds: ThresholdOverrides; editor: WinterEditorFields }
>();

/** Picks the forecast and overrides to show after a restore: the live copy on a same-account remount, else the saved draft. */
const resolveRestoredState = (
  store: { getState: () => { winter: WinterState } },
  keepsLiveForecast: boolean,
  restore: WinterRestoreState,
) => {
  // A layout switch keeps the live editor fields too: the saved draft may lag behind unsaved edits.
  const live = keepsLiveForecast ? liveOverridesByStore.get(store) : undefined;
  return {
    forecast: keepsLiveForecast ? store.getState().winter.forecast : restore.forecast,
    editor: live?.editor ?? restore.editor,
    overrides: live ?? {
      activeCategories: restore.activeCategories,
      thresholds: restore.thresholds,
    },
  };
};

/**
 * Undo and redo restore the unit with its layers, but the editor's threshold labels live outside the slice.
 * After a step that changed the unit, re-express those labels in the restored unit so they match the restored layers.
 */
const relabelThresholdsAfterUnitStep = (
  store: { getState: () => { winter: WinterState } },
  unitBefore: WinterAmountUnit,
  thresholds: ThresholdOverrides,
  setThresholds: (next: ThresholdOverrides) => void,
): void => {
  const unitAfter = store.getState().winter.forecast.amountUnit;
  if (unitAfter === unitBefore) return;
  setThresholds(Object.fromEntries(
    Object.entries(thresholds).map(([layerId, label]) => [layerId, convertThresholdLabel(label, unitAfter)]),
  ));
};

/** The free-text window and timeline rows the editor keeps. Their typed labels live in the slice so undo history restores them. */
const timeLabelsOf = (fields: { windows: WinterWindow[]; timeline: WinterTimelineEntry[] }): WinterTimeLabels => ({
  windows: fields.windows,
  timeline: fields.timeline,
});

/**
 * Keeps the slice's time labels in step with an update. A stored change already recorded its step with the labels it
 * started from, so only the mirror changes. A label-only edit records its own step.
 */
const dispatchTimeLabelUpdate = (
  dispatch: AppDispatch,
  store: { getState: () => { winter: WinterState } },
  pastBefore: WinterState['past'],
  nextLabels: WinterTimeLabels,
): void => {
  if (store.getState().winter.past !== pastBefore) dispatch(setWinterTimeLabels(nextLabels));
  else dispatch(recordWinterTimeLabelEdit(nextLabels));
};

/** After undo or redo, the editor shows the typed labels that the restored step recorded. */
const syncEditorTimeLabels = (
  store: { getState: () => { winter: WinterState } },
  setEditor: (update: (previous: WinterEditorFields) => WinterEditorFields) => void,
): void => {
  const { windows, timeline } = store.getState().winter.timeLabels;
  setEditor((previous) => ({ ...previous, windows, timeline }));
};

const dispatchFieldUpdates = (dispatch: AppDispatch, update: ForecastUpdate): void => {
  if (update.titleChanged) dispatch(setWinterTitle(update.forecast.title));
  if (update.discussionChanged) dispatch(setWinterDiscussion(update.forecast.discussion));
  // Windows, areas, and timeline share one undo step, so a window delete undoes as a whole.
  const collections: WinterCollectionsPatch = {
    ...(update.windowsChanged ? { windows: update.windows } : {}),
    ...(update.areasChanged ? { areas: update.areas } : {}),
    ...(update.timelineChanged ? { timeline: update.timeline } : {}),
  };
  if (Object.keys(collections).length > 0) dispatch(setWinterCollections(collections));
};

const dispatchForecastUpdate = (dispatch: AppDispatch, update: ForecastUpdate): void => {
  // A unit change carries its converted layers in the same undo step.
  if (update.amountUnitChanged) {
    dispatch(changeWinterAmountUnit({
      amountUnit: update.forecast.amountUnit,
      layers: update.layersChanged ? update.layers : undefined,
    }));
  } else if (update.layersChanged) {
    dispatch(setWinterLayers(update.layers));
  }
  dispatchFieldUpdates(dispatch, update);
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
  const store = useStore<{ winter: WinterState }>();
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
    // A layout switch remounts this hook for the same account: keep the live forecast, its overrides and its undo history.
    const keepsLiveForecast = isWinterAccountLoaded(store, userId);
    const { forecast: restoredForecast, editor: restoredEditor, overrides } = resolveRestoredState(store, keepsLiveForecast, restore);
    if (!keepsLiveForecast) dispatch(replaceWinterForecast(restore.forecast));
    dispatch(setWinterTimeLabels(timeLabelsOf(restoredEditor)));
    markWinterAccountLoaded(store, userId);
    dirtyRef.current = false;
    areaCoalesceRef.current = null;
    forecastRef.current = restoredForecast;
    activeCategoriesRef.current = overrides.activeCategories;
    thresholdsRef.current = overrides.thresholds;
    docRef.current = projectWinterDoc(restoredEditor, restoredForecast, overrides.activeCategories, overrides.thresholds);
    syncRestoredBaseline(restoredForecast);
    setEditor(restoredEditor);
    setActiveCategories(overrides.activeCategories);
    setThresholds(overrides.thresholds);
    setToolState('select');
    setPickedAreaId(null);
    setDiscussionResetKey((key) => key + 1);
    setSaveStatus(previousSaveFailed ? 'error' : 'saved');
    restoredScopeRef.current = scopeKey;
    previousUserRef.current = userId;
  }, [dispatch, enabled, store, syncRestoredBaseline, userId]);

  // Remember the overrides when this layout unmounts so the next layout can continue the same session.
  // A layout switch mounts the other layout in the same commit, before this timer runs, so it keeps
  // the live forecast. Leaving the Winter page clears the mark, so reopening it reads the saved draft.
  useLayoutEffect(() => {
    mountedLayoutsByStore.set(store, (mountedLayoutsByStore.get(store) ?? 0) + 1);
    return () => {
      liveOverridesByStore.set(store, {
        activeCategories: activeCategoriesRef.current,
        thresholds: thresholdsRef.current,
        editor: editorFieldsFromDoc(docRef.current),
      });
      mountedLayoutsByStore.set(store, (mountedLayoutsByStore.get(store) ?? 1) - 1);
      // Forget the mark only if no layout is still mounted on this store when the timer runs.
      setTimeout(() => {
        if ((mountedLayoutsByStore.get(store) ?? 0) === 0) forgetWinterAccountLoaded(store);
      }, 0);
    };
  }, [store]);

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
    const nextLabels = timeLabelsOf(nextDoc);
    const labelsChanged = !isEqual(timeLabelsOf(currentDoc), nextLabels);
    const pastBefore = store.getState().winter.past;
    dispatchForecastUpdate(dispatch, update);
    if (labelsChanged) dispatchTimeLabelUpdate(dispatch, store, pastBefore, nextLabels);
    // A recorded step ends any area run, so a later area edit starts its own undo step.
    areaCoalesceRef.current = null;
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
  }, [dispatch, store]);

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
    dispatch(setWinterTimeLabels(timeLabelsOf(nextEditor)));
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
    dispatch(setWinterTimeLabels(timeLabelsOf(nextEditor)));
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
    const unitBefore = store.getState().winter.forecast.amountUnit;
    dispatch(undoWinterEdit());
    syncEditorTimeLabels(store, setEditor);
    relabelThresholdsAfterUnitStep(store, unitBefore, thresholdsRef.current, setThresholds);
    areaCoalesceRef.current = null;
    dirtyRef.current = true;
  }, [canUndo, dispatch, store]);

  // skipcq: JS-D1001
  const redo = useCallback(() => {
    if (!canRedo) return;
    const unitBefore = store.getState().winter.forecast.amountUnit;
    dispatch(redoWinterEdit());
    syncEditorTimeLabels(store, setEditor);
    relabelThresholdsAfterUnitStep(store, unitBefore, thresholdsRef.current, setThresholds);
    areaCoalesceRef.current = null;
    dirtyRef.current = true;
  }, [canRedo, dispatch, store]);

  // Ctrl/Cmd+Z and Ctrl+Y (or Ctrl/Cmd+Shift+Z) drive the same history as the toolbar, but never inside text entry.
  useWinterHistoryShortcuts(enabled, undo, redo);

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
