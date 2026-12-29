import type { PayloadAction } from '@reduxjs/toolkit';
import { CUSTOM_PRODUCT_LIMITS, type CustomPolygonFeature, type OneOffCustomLayer } from '../types/customProducts';
import type { ForecastState } from './forecastSlice';
import type { DayType } from '../types/outlooks';
import { readActionTimestamp } from './timestampMiddleware';
import { cloneCustomValue, getCurrentCustomLayers, touchCustomLayer } from './customLayerReducerUtils';

/** Polygon reducers that share the parent forecast day's undo history. */
type CycleBoundPayload = { day: DayType; cycleDate: string; cycleGeneration: number };
type CustomLayer = OneOffCustomLayer;

const isCurrentCycle = (state: ForecastState, payload: CycleBoundPayload) =>
  state.cycleGeneration === payload.cycleGeneration && state.forecastCycle.cycleDate === payload.cycleDate;

type CycleBoundLayerMutation = {
  state: ForecastState;
  payload: CycleBoundPayload;
  layerId: string;
  action: PayloadAction<unknown>;
  pushUndoSnapshot: (state: ForecastState, day?: DayType) => void;
  canMutate: (layer: CustomLayer) => boolean;
  mutate: (layer: CustomLayer) => void;
};

const mutateCycleBoundLayer = ({ state, payload, layerId, action, pushUndoSnapshot, canMutate, mutate }: CycleBoundLayerMutation) => {
  if (!isCurrentCycle(state, payload)) return;
  const layer = state.forecastCycle.days[payload.day]?.customLayers?.layers.find(({ id }) => id === layerId);
  if (!layer || !canMutate(layer)) return;
  pushUndoSnapshot(state, payload.day);
  mutate(layer);
  touchCustomLayer(layer, readActionTimestamp(action));
  state.isSaved = false;
};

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
    const { feature } = action.payload;
    mutateCycleBoundLayer({ state, payload: action.payload, layerId: feature.properties.customLayerId, action, pushUndoSnapshot,
      canMutate: (layer) => layer.features.length < CUSTOM_PRODUCT_LIMITS.featuresPerLayer
        && layer.categories.some(({ id }) => id === feature.properties.categoryId),
      mutate: (layer) => { layer.features.push(cloneCustomValue(feature)); } });
  },
  updateCustomFeatureForCycle: (state: ForecastState, action: PayloadAction<CycleBoundPayload & { feature: CustomPolygonFeature }>) => {
    const { feature } = action.payload;
    mutateCycleBoundLayer({ state, payload: action.payload, layerId: feature.properties.customLayerId, action, pushUndoSnapshot,
      canMutate: (layer) => layer.features.some(({ id }) => id === feature.id),
      mutate: (layer) => {
        const index = layer.features.findIndex(({ id }) => id === feature.id);
        layer.features[index] = cloneCustomValue(feature);
      } });
  },
  removeCustomFeatureForCycle: (state: ForecastState, action: PayloadAction<CycleBoundPayload & { layerId: string; featureId: string }>) => {
    const { day, cycleDate, cycleGeneration, layerId, featureId } = action.payload;
    const payload = { day, cycleDate, cycleGeneration };
    mutateCycleBoundLayer({ state, payload, layerId, action, pushUndoSnapshot,
      canMutate: (layer) => layer.features.some(({ id }) => id === featureId),
      mutate: (layer) => { layer.features.splice(layer.features.findIndex(({ id }) => id === featureId), 1); } });
  },
});
