import { createSelector, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { current, original } from 'immer';
import {
  createInitialWinterForecast,
  type WinterAmountUnit,
  type WinterArea,
  type WinterCategory,
  type WinterForecast,
  type WinterLayer,
  type WinterTimeWindow,
  type WinterTimelineEntry,
} from '../types/winter';
import type { WinterTimelineEntry as WinterTimelineLabel, WinterWindow as WinterWindowLabel } from '../components/Winter/core/winterTypes';

export type {
  WinterAmountUnit,
  WinterArea,
  WinterCategory,
  WinterForecast,
  WinterGeometry,
  WinterLayer,
  WinterLayerDisplayMode,
  WinterPrecipitationType,
  WinterTimeWindow,
  WinterTimeWindowKind,
  WinterTimelineEntry,
} from '../types/winter';

const HISTORY_LIMIT = 100;

/**
 * The editor's free-text window and timeline rows. Their typed `starts`/`ends`/`time` labels overlay the stored times,
 * so each undo step records them to restore the exact text. Never persisted: the save envelope holds only the forecast.
 */
export interface WinterTimeLabels {
  windows: WinterWindowLabel[];
  timeline: WinterTimelineLabel[];
}

/** Undo history stays in Redux and never enters a Winter save envelope. */
export interface WinterEditableSnapshot {
  layers: WinterLayer[];
  areas: WinterArea[];
  /** Windows and timeline entries are recorded too, so a window delete can restore the areas and links it changed. */
  windows: WinterTimeWindow[];
  timeline: WinterTimelineEntry[];
  /** Typed time labels, recorded with each step so undo and redo restore the exact text. */
  timeLabels: WinterTimeLabels;
  /** Set only on steps that change the unit; ordinary edits leave the unit alone on undo. */
  amountUnit?: WinterAmountUnit;
}

export interface WinterState {
  forecast: WinterForecast;
  timeLabels: WinterTimeLabels;
  past: WinterEditableSnapshot[];
  future: WinterEditableSnapshot[];
}

type IdEntry = { id: string };
type CategoryEdit = { layerId: string; category: WinterCategory };
type CategoryUpdate = { layerId: string; categoryId: string; changes: Partial<Omit<WinterCategory, 'id'>> };
type LayerMove = { layerId: string; toIndex: number };
/** Collections that one editor update can change together. Only the keys present are compared and set. */
export type WinterCollectionsPatch = Partial<Pick<WinterForecast, 'areas' | 'windows' | 'timeline'>>;

const initialState = (): WinterState => ({
  forecast: createInitialWinterForecast(),
  timeLabels: { windows: [], timeline: [] },
  past: [],
  future: [],
});
const removeEntry = <T extends IdEntry>(entries: T[], id: string): T[] => entries.filter((existing) => existing.id !== id);
const snapshotEditable = (state: WinterState, withUnit: boolean): WinterEditableSnapshot => ({
  layers: current(state.forecast.layers),
  areas: current(state.forecast.areas),
  windows: current(state.forecast.windows),
  timeline: current(state.forecast.timeline),
  timeLabels: current(state.timeLabels),
  ...(withUnit ? { amountUnit: state.forecast.amountUnit } : {}),
});
const restoreEditable = (state: WinterState, snapshot: WinterEditableSnapshot): void => {
  state.forecast.layers = snapshot.layers;
  state.forecast.areas = snapshot.areas;
  state.forecast.windows = snapshot.windows;
  state.forecast.timeline = snapshot.timeline;
  state.timeLabels = snapshot.timeLabels;
  if (snapshot.amountUnit) state.forecast.amountUnit = snapshot.amountUnit;
};
const recordEdit = (state: WinterState, withUnit = false): void => {
  state.past.push(snapshotEditable(state, withUnit));
  if (state.past.length > HISTORY_LIMIT) state.past.shift();
  state.future = [];
};
const getLayer = (state: WinterState, id: string): WinterLayer | undefined =>
  state.forecast.layers.find((layer) => layer.id === id);
const sameThresholds = (current: number[], next: number[]): boolean =>
  current.length === next.length && current.every((threshold, index) => threshold === next[index]);
/** True when an update would leave the entry as it is, so it must not touch undo history. */
const isUnchanged = <T>(entry: T, next: T): boolean => JSON.stringify(entry) === JSON.stringify(next);
const moveLayer = (layers: WinterLayer[], layerId: string, toIndex: number): WinterLayer[] => {
  const fromIndex = layers.findIndex((layer) => layer.id === layerId);
  if (fromIndex < 0 || !Number.isInteger(toIndex)) return layers;
  const next = [...layers];
  const [layer] = next.splice(fromIndex, 1);
  next.splice(Math.max(0, Math.min(toIndex, next.length)), 0, layer);
  return next;
};
const isCurrentLayerList = (state: WinterState, layers: WinterLayer[]): boolean => {
  const baseLayers = original(state.forecast.layers) ?? state.forecast.layers;
  if (layers.length !== baseLayers.length) return false;
  return layers.every((layer, index) => layer === baseLayers[index] || layer === state.forecast.layers[index]);
};
const isSameList = <T>(items: T[], currentItems: T[]): boolean =>
  items.length === currentItems.length && items.every((item, index) => item === currentItems[index]);
const reorderLayers = (state: WinterState, layers: WinterLayer[]): void => {
  if (isCurrentLayerList(state, layers)) return;
  recordEdit(state);
  state.forecast.layers = layers;
};

const winterSlice = createSlice({
  name: 'winter',
  initialState: initialState(),
  reducers: {
    addWinterWindow(state, action: PayloadAction<WinterTimeWindow>) {
      if (state.forecast.windows.some((window) => window.id === action.payload.id)) return;
      recordEdit(state);
      state.forecast.windows.push(action.payload);
    },
    updateWinterWindow(state, action: PayloadAction<WinterTimeWindow>) {
      const index = state.forecast.windows.findIndex((window) => window.id === action.payload.id);
      if (index < 0 || isUnchanged(state.forecast.windows[index], action.payload)) return;
      recordEdit(state);
      state.forecast.windows[index] = action.payload;
    },
    setWinterWindows(state, action: PayloadAction<WinterTimeWindow[]>) {
      if (isUnchanged(state.forecast.windows, action.payload)) return;
      recordEdit(state);
      state.forecast.windows = action.payload;
    },
    removeWinterWindow(state, action: PayloadAction<string>) {
      if (!state.forecast.windows.some((window) => window.id === action.payload)) return;
      recordEdit(state);
      state.forecast.windows = removeEntry(state.forecast.windows, action.payload);
    },
    addWinterLayer(state, action: PayloadAction<WinterLayer>) {
      if (state.forecast.layers.some((layer) => layer.id === action.payload.id)) return;
      recordEdit(state);
      state.forecast.layers.push(action.payload);
    },
    updateWinterLayer(state, action: PayloadAction<WinterLayer>) {
      const index = state.forecast.layers.findIndex((layer) => layer.id === action.payload.id);
      if (index < 0 || isUnchanged(state.forecast.layers[index], action.payload)) return;
      recordEdit(state);
      state.forecast.layers[index] = action.payload;
    },
    setWinterLayers(state, action: PayloadAction<WinterLayer[]>) { reorderLayers(state, action.payload); },
    renameWinterLayer(state, action: PayloadAction<{ layerId: string; name: string }>) {
      const layer = getLayer(state, action.payload.layerId);
      if (!layer || layer.name === action.payload.name) return;
      recordEdit(state);
      layer.name = action.payload.name;
    },
    reorderWinterLayer(state, action: PayloadAction<LayerMove>) {
      reorderLayers(state, moveLayer(state.forecast.layers, action.payload.layerId, action.payload.toIndex));
    },
    setWinterLayerVisibility(state, action: PayloadAction<{ layerId: string; visible: boolean }>) {
      const layer = getLayer(state, action.payload.layerId);
      if (!layer || layer.visible === action.payload.visible) return;
      recordEdit(state);
      layer.visible = action.payload.visible;
    },
    setWinterLayerThresholds(state, action: PayloadAction<{ layerId: string; thresholds: number[] }>) {
      const layer = getLayer(state, action.payload.layerId);
      if (!layer || sameThresholds(layer.thresholds, action.payload.thresholds)) return;
      recordEdit(state);
      layer.thresholds = action.payload.thresholds;
    },
    removeWinterLayer(state, action: PayloadAction<string>) {
      if (!state.forecast.layers.some((layer) => layer.id === action.payload)) return;
      recordEdit(state);
      state.forecast.layers = removeEntry(state.forecast.layers, action.payload);
    },
    addWinterCategory(state, action: PayloadAction<CategoryEdit>) {
      const layer = getLayer(state, action.payload.layerId);
      if (!layer || layer.categories.some((category) => category.id === action.payload.category.id)) return;
      recordEdit(state);
      layer.categories.push(action.payload.category);
    },
    updateWinterCategory(state, action: PayloadAction<CategoryUpdate>) {
      const layer = getLayer(state, action.payload.layerId);
      const category = layer?.categories.find((item) => item.id === action.payload.categoryId);
      if (!category) return;
      const changes = Object.fromEntries(Object.entries(action.payload.changes).filter(([, value]) => value !== undefined));
      if (isUnchanged(category, { ...category, ...changes })) return;
      recordEdit(state);
      Object.assign(category, changes);
    },
    removeWinterCategory(state, action: PayloadAction<{ layerId: string; categoryId: string }>) {
      const layer = getLayer(state, action.payload.layerId);
      if (!layer?.categories.some((category) => category.id === action.payload.categoryId)) return;
      recordEdit(state);
      layer.categories = removeEntry(layer.categories, action.payload.categoryId);
    },
    addWinterArea(state, action: PayloadAction<WinterArea>) {
      if (state.forecast.areas.some((area) => area.id === action.payload.id)) return;
      recordEdit(state);
      state.forecast.areas.push(action.payload);
    },
    updateWinterArea(state, action: PayloadAction<WinterArea>) {
      const index = state.forecast.areas.findIndex((area) => area.id === action.payload.id);
      if (index < 0 || isUnchanged(state.forecast.areas[index], action.payload)) return;
      recordEdit(state);
      state.forecast.areas[index] = action.payload;
    },
    removeWinterArea(state, action: PayloadAction<string>) {
      if (!state.forecast.areas.some((area) => area.id === action.payload)) return;
      recordEdit(state);
      state.forecast.areas = removeEntry(state.forecast.areas, action.payload);
    },
    /** One undo step for an editor update that changes windows, areas, or timeline entries together (for example a window delete). */
    setWinterCollections(state, action: PayloadAction<WinterCollectionsPatch>) {
      const changes = Object.fromEntries(
        Object.entries(action.payload).filter(([key, value]) => value !== undefined
          && !isUnchanged(state.forecast[key as keyof WinterCollectionsPatch], value)),
      );
      if (Object.keys(changes).length === 0) return;
      recordEdit(state);
      Object.assign(state.forecast, changes);
    },
    setWinterAreas(state, action: PayloadAction<WinterArea[]>) {
      const baseAreas = original(state.forecast.areas) ?? state.forecast.areas;
      if (isSameList(action.payload, baseAreas)) return;
      recordEdit(state);
      state.forecast.areas = action.payload;
    },
    /** Replaces areas for a coalesced follow-up edit without adding another undo step. */
    coalesceWinterAreas(state, action: PayloadAction<WinterArea[]>) {
      state.forecast.areas = action.payload;
    },
    addWinterTimelineEntry(state, action: PayloadAction<WinterTimelineEntry>) {
      if (state.forecast.timeline.some((entry) => entry.id === action.payload.id)) return;
      recordEdit(state);
      state.forecast.timeline.push(action.payload);
    },
    updateWinterTimelineEntry(state, action: PayloadAction<WinterTimelineEntry>) {
      const index = state.forecast.timeline.findIndex((entry) => entry.id === action.payload.id);
      if (index < 0 || isUnchanged(state.forecast.timeline[index], action.payload)) return;
      recordEdit(state);
      state.forecast.timeline[index] = action.payload;
    },
    setWinterTimelineEntries(state, action: PayloadAction<WinterTimelineEntry[]>) {
      if (isUnchanged(state.forecast.timeline, action.payload)) return;
      recordEdit(state);
      state.forecast.timeline = action.payload;
    },
    removeWinterTimelineEntry(state, action: PayloadAction<string>) {
      if (!state.forecast.timeline.some((entry) => entry.id === action.payload)) return;
      recordEdit(state);
      state.forecast.timeline = removeEntry(state.forecast.timeline, action.payload);
    },
    setWinterTitle(state, action: PayloadAction<string>) { state.forecast.title = action.payload; },
    setWinterDiscussion(state, action: PayloadAction<string>) { state.forecast.discussion = action.payload; },
    setWinterAmountUnit(state, action: PayloadAction<WinterAmountUnit>) { state.forecast.amountUnit = action.payload; },
    /** One undo step for a unit change together with its converted layers. */
    changeWinterAmountUnit(state, action: PayloadAction<{ amountUnit: WinterAmountUnit; layers?: WinterLayer[] }>) {
      recordEdit(state, true);
      state.forecast.amountUnit = action.payload.amountUnit;
      if (action.payload.layers) state.forecast.layers = action.payload.layers;
    },
    undoWinterEdit(state) {
      const previous = state.past.pop();
      if (!previous) return;
      state.future.unshift(snapshotEditable(state, previous.amountUnit !== undefined));
      restoreEditable(state, previous);
    },
    redoWinterEdit(state) {
      const next = state.future.shift();
      if (!next) return;
      state.past.push(snapshotEditable(state, next.amountUnit !== undefined));
      restoreEditable(state, next);
    },
    /** Mirrors the editor's time labels without adding an undo step, so the next recorded step captures the labels it starts from. */
    setWinterTimeLabels(state, action: PayloadAction<WinterTimeLabels>) { state.timeLabels = action.payload; },
    /** One undo step for a label-only time edit: the typed text changes while the stored times stay the same. */
    recordWinterTimeLabelEdit(state, action: PayloadAction<WinterTimeLabels>) {
      recordEdit(state);
      state.timeLabels = action.payload;
    },
    replaceWinterForecast(state, action: PayloadAction<WinterForecast>) {
      state.forecast = action.payload;
      state.past = [];
      state.future = [];
    },
    resetWinterForecast() { return initialState(); },
  },
});

export const {
  addWinterWindow, updateWinterWindow, setWinterWindows, removeWinterWindow,
  addWinterLayer, updateWinterLayer, setWinterLayers, renameWinterLayer, reorderWinterLayer, setWinterLayerVisibility, setWinterLayerThresholds, removeWinterLayer,
  addWinterCategory, updateWinterCategory, removeWinterCategory,
  addWinterArea, updateWinterArea, setWinterAreas, coalesceWinterAreas, removeWinterArea, setWinterCollections,
  addWinterTimelineEntry, updateWinterTimelineEntry, setWinterTimelineEntries, removeWinterTimelineEntry,
  setWinterTitle, setWinterDiscussion, setWinterAmountUnit, changeWinterAmountUnit, undoWinterEdit, redoWinterEdit,
  replaceWinterForecast, resetWinterForecast, setWinterTimeLabels, recordWinterTimeLabelEdit,
} = winterSlice.actions;

export const selectWinterForecast = (state: { winter: WinterState }): WinterForecast => state.winter.forecast;
export const selectWinterWindows = (state: { winter: WinterState }): WinterTimeWindow[] => state.winter.forecast.windows;
export const selectWinterLayers = (state: { winter: WinterState }): WinterLayer[] => state.winter.forecast.layers;
export const selectWinterLayerById = (state: { winter: WinterState }, layerId: string): WinterLayer | undefined =>
  state.winter.forecast.layers.find((layer) => layer.id === layerId);
const EMPTY_WINTER_CATEGORIES: WinterCategory[] = [];
export const selectWinterCategories = (state: { winter: WinterState }, layerId: string): WinterCategory[] =>
  selectWinterLayerById(state, layerId)?.categories ?? EMPTY_WINTER_CATEGORIES;
export const selectWinterAreas = (state: { winter: WinterState }): WinterArea[] => state.winter.forecast.areas;
export const selectWinterAreasForLayer = createSelector(
  [selectWinterAreas, (_state: { winter: WinterState }, layerId: string) => layerId],
  (areas, layerId) => areas.filter((area) => area.layerId === layerId),
);
export const selectWinterTimelineEntries = (state: { winter: WinterState }): WinterTimelineEntry[] => state.winter.forecast.timeline;
export const selectWinterTimeLabels = (state: { winter: WinterState }): WinterTimeLabels => state.winter.timeLabels;
export const selectWinterCanUndo = (state: { winter: WinterState }): boolean => state.winter.past.length > 0;
export const selectWinterCanRedo = (state: { winter: WinterState }): boolean => state.winter.future.length > 0;
export default winterSlice.reducer;
