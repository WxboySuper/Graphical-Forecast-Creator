import type { PayloadAction } from '@reduxjs/toolkit';
import { CUSTOM_PRODUCT_LIMITS, type CustomPolygonFeature } from '../types/customProducts';
import type { ForecastState } from './forecastSlice';
import type { DayType } from '../types/outlooks';
import { readActionTimestamp } from './timestampMiddleware';
import { cloneCustomValue, getCurrentCustomLayers, touchCustomLayer } from './customLayerReducerUtils';

/** Polygon reducers that share the parent forecast day's undo history. */
type CycleBoundPayload = { day: DayType; cycleDate: string; cycleGeneration: number };

const isCurrentCycle = (state: ForecastState, payload: CycleBoundPayload) =>
  state.cycleGeneration === payload.cycleGeneration && state.forecastCycle.cycleDate === payload.cycleDate;

export const createCustomFeatureReducers = (pushUndoSnapshot: (state: ForecastState, day?: DayType) => void) => ({
  addCustomFeature: (state: ForecastState, action: PayloadAction<CustomPolygonFeature>) => {
    const layer = getCurrentCustomLayers(state)?.layers.find(({ id }) => id === action.payload.properties.customLayerId);
    if (!layer) return;
    if (layer.features.length >= CUSTOM_PRODUCT_LIMITS.featuresPerLayer) return;
    if (!layer.categories.some(({ id }) => id === action.payload.properties.categoryId)) return;
    pushUndoSnapshot(state);
    layer.features.push(cloneCustomValue(action.payload));
    touchCustomLayer(layer, readActionTimestamp(action));
    state.isSaved = false;
  },
  updateCustomFeature: (state: ForecastState, action: PayloadAction<CustomPolygonFeature>) => {
    const layer = getCurrentCustomLayers(state)?.layers.find(({ id }) => id === action.payload.properties.customLayerId);
    const index = layer?.features.findIndex(({ id }) => id === action.payload.id) ?? -1;
    if (!layer || index < 0) return;
    pushUndoSnapshot(state);
    layer.features[index] = cloneCustomValue(action.payload);
    touchCustomLayer(layer, readActionTimestamp(action));
    state.isSaved = false;
  },
  removeCustomFeature: (state: ForecastState, action: PayloadAction<{ layerId: string; featureId: string }>) => {
    const layer = getCurrentCustomLayers(state)?.layers.find(({ id }) => id === action.payload.layerId);
    const index = layer?.features.findIndex(({ id }) => id === action.payload.featureId) ?? -1;
    if (!layer || index < 0) return;
    pushUndoSnapshot(state);
    layer.features.splice(index, 1);
    touchCustomLayer(layer, readActionTimestamp(action));
    state.isSaved = false;
  },
  addCustomFeatureForCycle: (state: ForecastState, action: PayloadAction<CycleBoundPayload & { feature: CustomPolygonFeature }>) => {
    const { day, feature } = action.payload;
    if (!isCurrentCycle(state, action.payload)) return;
    const layer = state.forecastCycle.days[day]?.customLayers?.layers.find(({ id }) => id === feature.properties.customLayerId);
    if (!layer || layer.features.length >= CUSTOM_PRODUCT_LIMITS.featuresPerLayer) return;
    if (!layer.categories.some(({ id }) => id === feature.properties.categoryId)) return;
    pushUndoSnapshot(state, day);
    layer.features.push(cloneCustomValue(feature));
    touchCustomLayer(layer, readActionTimestamp(action));
    state.isSaved = false;
  },
  updateCustomFeatureForCycle: (state: ForecastState, action: PayloadAction<CycleBoundPayload & { feature: CustomPolygonFeature }>) => {
    const { day, feature } = action.payload;
    if (!isCurrentCycle(state, action.payload)) return;
    const layer = state.forecastCycle.days[day]?.customLayers?.layers.find(({ id }) => id === feature.properties.customLayerId);
    const index = layer?.features.findIndex(({ id }) => id === feature.id) ?? -1;
    if (!layer || index < 0) return;
    pushUndoSnapshot(state, day);
    layer.features[index] = cloneCustomValue(feature);
    touchCustomLayer(layer, readActionTimestamp(action));
    state.isSaved = false;
  },
  removeCustomFeatureForCycle: (state: ForecastState, action: PayloadAction<CycleBoundPayload & { layerId: string; featureId: string }>) => {
    const { day, layerId, featureId } = action.payload;
    if (!isCurrentCycle(state, action.payload)) return;
    const layer = state.forecastCycle.days[day]?.customLayers?.layers.find(({ id }) => id === layerId);
    const index = layer?.features.findIndex(({ id }) => id === featureId) ?? -1;
    if (!layer || index < 0) return;
    pushUndoSnapshot(state, day);
    layer.features.splice(index, 1);
    touchCustomLayer(layer, readActionTimestamp(action));
    state.isSaved = false;
  },
});
