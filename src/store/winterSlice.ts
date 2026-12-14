import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import {
  createInitialWinterForecast,
  type WinterAmountUnit,
  type WinterArea,
  type WinterForecast,
  type WinterLayer,
  type WinterTimeWindow,
  type WinterTimelineEntry,
} from '../types/winter';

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

/** Redux state for the Winter workspace. The saved forecast is the state. */
export type WinterState = WinterForecast;

type IdEntry = { id: string };

/** Adds an entry unless an entry with its id is already in the list. */
const addEntry = <T extends IdEntry>(entries: T[], entry: T): void => {
  if (entries.some((existing) => existing.id === entry.id)) return;
  entries.push(entry);
};

/** Replaces the entry with the same id, when one is in the list. */
const updateEntry = <T extends IdEntry>(entries: T[], entry: T): void => {
  const index = entries.findIndex((existing) => existing.id === entry.id);
  if (index >= 0) entries[index] = entry;
};

/** Returns the list without the entry with the given id. */
const removeEntry = <T extends IdEntry>(entries: T[], id: string): T[] =>
  entries.filter((existing) => existing.id !== id);

const winterSlice = createSlice({
  name: 'winter',
  initialState: createInitialWinterForecast(),
  reducers: {
    addWinterWindow(state, action: PayloadAction<WinterTimeWindow>) {
      addEntry(state.windows, action.payload);
    },
    updateWinterWindow(state, action: PayloadAction<WinterTimeWindow>) {
      updateEntry(state.windows, action.payload);
    },
    setWinterWindows(state, action: PayloadAction<WinterTimeWindow[]>) {
      state.windows = action.payload;
    },
    removeWinterWindow(state, action: PayloadAction<string>) {
      state.windows = removeEntry(state.windows, action.payload);
    },
    addWinterLayer(state, action: PayloadAction<WinterLayer>) {
      addEntry(state.layers, action.payload);
    },
    updateWinterLayer(state, action: PayloadAction<WinterLayer>) {
      updateEntry(state.layers, action.payload);
    },
    setWinterLayers(state, action: PayloadAction<WinterLayer[]>) {
      state.layers = action.payload;
    },
    removeWinterLayer(state, action: PayloadAction<string>) {
      state.layers = removeEntry(state.layers, action.payload);
    },
    addWinterArea(state, action: PayloadAction<WinterArea>) {
      addEntry(state.areas, action.payload);
    },
    updateWinterArea(state, action: PayloadAction<WinterArea>) {
      updateEntry(state.areas, action.payload);
    },
    setWinterAreas(state, action: PayloadAction<WinterArea[]>) {
      state.areas = action.payload;
    },
    removeWinterArea(state, action: PayloadAction<string>) {
      state.areas = removeEntry(state.areas, action.payload);
    },
    addWinterTimelineEntry(state, action: PayloadAction<WinterTimelineEntry>) {
      addEntry(state.timeline, action.payload);
    },
    updateWinterTimelineEntry(state, action: PayloadAction<WinterTimelineEntry>) {
      updateEntry(state.timeline, action.payload);
    },
    setWinterTimelineEntries(state, action: PayloadAction<WinterTimelineEntry[]>) {
      state.timeline = action.payload;
    },
    removeWinterTimelineEntry(state, action: PayloadAction<string>) {
      state.timeline = removeEntry(state.timeline, action.payload);
    },
    setWinterDiscussion(state, action: PayloadAction<string>) {
      state.discussion = action.payload;
    },
    setWinterAmountUnit(state, action: PayloadAction<WinterAmountUnit>) {
      state.amountUnit = action.payload;
    },
    replaceWinterForecast(_state, action: PayloadAction<WinterForecast>) {
      return action.payload;
    },
    resetWinterForecast() {
      return createInitialWinterForecast();
    },
  },
});

export const {
  addWinterWindow, updateWinterWindow, setWinterWindows, removeWinterWindow,
  addWinterLayer, updateWinterLayer, setWinterLayers, removeWinterLayer,
  addWinterArea, updateWinterArea, setWinterAreas, removeWinterArea,
  addWinterTimelineEntry, updateWinterTimelineEntry, setWinterTimelineEntries, removeWinterTimelineEntry,
  setWinterDiscussion, setWinterAmountUnit,
  replaceWinterForecast, resetWinterForecast,
} = winterSlice.actions;
/** Returns the whole saved Winter forecast. */
export const selectWinterForecast = (state: { winter: WinterForecast }): WinterForecast => state.winter;

/** Returns the forecast windows. */
export const selectWinterWindows = (state: { winter: WinterForecast }): WinterTimeWindow[] => state.winter.windows;

/** Returns the forecast layers. */
export const selectWinterLayers = (state: { winter: WinterForecast }): WinterLayer[] => state.winter.layers;

/** Returns the drawn areas. */
export const selectWinterAreas = (state: { winter: WinterForecast }): WinterArea[] => state.winter.areas;

/** Returns the timeline entries. */
export const selectWinterTimelineEntries = (state: { winter: WinterForecast }): WinterTimelineEntry[] => state.winter.timeline;
export default winterSlice.reducer;
