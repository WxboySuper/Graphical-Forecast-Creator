/**
 * Forecast outlook reducers: this module applies Redux transitions for hazard
 * geometry, probabilities, and outlook-specific editing state. It owns pure
 * state updates and draft-safe normalization while persistence, UI orchestration,
 * and map lifecycle behavior remain outside the reducer boundary.
 */
import type { PayloadAction } from '@reduxjs/toolkit';
import type { Feature, Geometry } from 'geojson';
import { isDraft, original } from 'immer';
import type {
  DayType,
  OutlookData,
  OutlookDay,
  OutlookType,
  Probability,
} from '../types/outlooks';
import type { ForecastState } from './forecastSlice';
import { getOutlookConstraints } from '../utils/outlookConstraints';
import { getFirstExposedOutlookType, isOutlookTypeExposed } from '../config/productExposureSelectors';

interface PendingFeatureUpdate {
  outlookType: OutlookType;
  probability: string;
  feature: Feature<Geometry | null>;
}

type UpdatableFeature = Feature<Geometry | null>;

interface ForecastOutlookReducerDeps {
  getCurrentOutlook: (state: ForecastState, day?: DayType) => OutlookData;
  ensureCurrentOutlook: (state: ForecastState, day?: DayType, timestamp?: string) => OutlookData;
  computeOutlookType: (feature: Feature, state: ForecastState) => OutlookType;
  computeProbability: (feature: Feature, state: ForecastState) => string;
  buildFeatureWithProps: (
    feature: Feature,
    outlookType: OutlookType,
    probability: string,
    isSignificant: boolean,
  ) => Feature;
  collectPendingFeatureUpdates: (
    state: ForecastState,
    incoming: UpdatableFeature[],
    day?: DayType,
  ) => PendingFeatureUpdate[];
  applyPendingFeatureUpdates: (
    state: ForecastState,
    pendingUpdates: PendingFeatureUpdate[],
    day?: DayType,
  ) => void;
  pushUndoSnapshot: (state: ForecastState) => void;
  invalidateCompletionAcknowledgement: (state: ForecastState) => void;
  createEmptyDay: (day: DayType, timestamp: string) => OutlookDay;
  readActionTimestamp: <T>(action: PayloadAction<T>) => string;
  areTstmFeaturesEqual: (left: Feature[], right: Feature[]) => boolean;
}

const DEFAULT_PROBABILITIES: Partial<Record<OutlookType, Probability>> = {
  tornado: '2%',
  wind: '5%',
  hail: '5%',
  totalSevere: '5%',
  'day4-8': '15%',
  categorical: 'MRGL',
};

const applyFeatureUpdates = (
  deps: ForecastOutlookReducerDeps,
  state: ForecastState,
  incoming: UpdatableFeature[],
  day?: DayType,
) => {
  const pendingUpdates = deps.collectPendingFeatureUpdates(state, incoming, day);
  if (pendingUpdates.length === 0) return;
  deps.pushUndoSnapshot(state);
  deps.applyPendingFeatureUpdates(state, pendingUpdates, day);
  deps.invalidateCompletionAcknowledgement(state);
  state.isSaved = false;
};

export const createForecastOutlookReducers = (deps: ForecastOutlookReducerDeps) => ({

  setForecastDay: (state: ForecastState, action: PayloadAction<DayType>) => {
    const newDay = action.payload;
    if (!state.forecastCycle.days[newDay]) {
      state.forecastCycle.days[newDay] = deps.createEmptyDay(
        newDay,
        deps.readActionTimestamp(action),
      );
    }
    state.forecastCycle.currentDay = newDay;
    // The active outlook type can only draw on days that allow it. A type the
    // new day rejects (for example Tornado on day 4) would silently drop the next
    // polygon, so reset it to the day's first allowed type that this build exposes, with its default probability.
    const allowedTypes = getOutlookConstraints(newDay).outlookTypes as readonly OutlookType[];
    const activeType = state.drawingState.activeOutlookType;
    if (allowedTypes.length > 0 && !allowedTypes.includes(activeType)) {
      // In emergency mode no Day 1/2 hazard is exposed, so fall back to the same type the initial state uses.
      const emergencyType = getFirstExposedOutlookType();
      const nextType = allowedTypes.find((type) => isOutlookTypeExposed(type))
        ?? (allowedTypes.includes(emergencyType) ? emergencyType : allowedTypes[0]);
      state.drawingState.activeOutlookType = nextType;
      const defaultProbability = DEFAULT_PROBABILITIES[nextType];
      if (defaultProbability) {
        state.drawingState.activeProbability = defaultProbability;
        // Significance comes from the probability string, as in setActiveProbability.
        // A carried-over '#' flag would otherwise mark the next polygon significant.
        state.drawingState.isSignificant = typeof defaultProbability === 'string' && defaultProbability.includes('#');
      }
    }
    state.isSaved = false;
  },

  setCycleDate: (state: ForecastState, action: PayloadAction<string>) => {
    state.forecastCycle.cycleDate = action.payload;
    state.isSaved = false;
  },

  setActiveOutlookType: (state: ForecastState, action: PayloadAction<OutlookType>) => {
    state.drawingState.activeOutlookType = action.payload;
    const defaultProbability = DEFAULT_PROBABILITIES[action.payload];
    if (defaultProbability) {
      state.drawingState.activeProbability = defaultProbability;
    }
    state.isSaved = false;
  },

  setEmergencyMode: (state: ForecastState, action: PayloadAction<boolean>) => {
    state.emergencyMode = action.payload;
  },

  setActiveProbability: (state: ForecastState, action: PayloadAction<Probability>) => {
    state.drawingState.activeProbability = action.payload;
    if (typeof action.payload === 'string') {
      state.drawingState.isSignificant = action.payload.includes('#');
    }
    state.isSaved = false;
  },

  toggleSignificant: (state: ForecastState) => {
    state.drawingState.isSignificant = !state.drawingState.isSignificant;
    state.isSaved = false;
  },

  addFeature: (state: ForecastState, action: PayloadAction<{
    feature: Feature;
    day?: DayType;
    // Significance captured when the polygon was drawn. A trim can finish after
    // the drawing state changed, so this wins over the current drawing state.
    isSignificant?: boolean;
  }>) => {
    const feature = action.payload.feature;
    const outlookType = deps.computeOutlookType(feature, state);
    const dayData = state.forecastCycle.days[action.payload.day ?? state.forecastCycle.currentDay];
    const outlookMap = dayData?.data[outlookType];
    if (!dayData || !outlookMap) {
      return;
    }

    const probability = deps.computeProbability(feature, state);
    deps.pushUndoSnapshot(state);
    if (dayData.metadata.lowProbabilityOutlooks) {
      dayData.metadata.lowProbabilityOutlooks = dayData.metadata.lowProbabilityOutlooks.filter(
        (type) => type !== outlookType,
      );
    }

    const existingFeatures = outlookMap.get(probability) || [];
    outlookMap.set(probability, [
      ...existingFeatures,
      deps.buildFeatureWithProps(
        feature,
        outlookType,
        probability,
        action.payload.isSignificant ?? state.drawingState.isSignificant,
      ),
    ]);
    dayData.metadata.lastModified = deps.readActionTimestamp(action);
    deps.invalidateCompletionAcknowledgement(state);
    state.isSaved = false;
  },

  updateFeature: (state: ForecastState, action: PayloadAction<{ feature: UpdatableFeature; day?: DayType }>) => {
    applyFeatureUpdates(deps, state, [action.payload.feature], action.payload.day);
  },

  updateFeaturesBatch: (state: ForecastState, action: PayloadAction<{ features: UpdatableFeature[] }>) => {
    applyFeatureUpdates(deps, state, action.payload.features);
  },

  removeFeature: (state: ForecastState, action: PayloadAction<{
    outlookType: OutlookType;
    probability: string;
    featureId: string;
  }>) => {
    const { outlookType, probability, featureId } = action.payload;
    const outlookMap = deps.getCurrentOutlook(state)[outlookType];
    const features = outlookMap?.get(probability);
    const featureIndex = features?.findIndex((feature) => feature.id === featureId) ?? -1;
    if (!outlookMap) return;
    if (!features) return;
    if (featureIndex === -1) return;

    deps.pushUndoSnapshot(state);
    const updatedFeatures = features.filter((feature) => feature.id !== featureId);
    if (updatedFeatures.length > 0) {
      outlookMap.set(probability, updatedFeatures);
    } else {
      outlookMap.delete(probability);
    }
    deps.invalidateCompletionAcknowledgement(state);
    state.isSaved = false;
  },

  resetCategorical: (state: ForecastState) => {
    const outlooks = deps.getCurrentOutlook(state);
    const categorical = outlooks.categorical;
    if (!categorical) {
      return;
    }
    const categoricalTypes = Array.from(categorical.keys());
    if (categoricalTypes.every((type) => type === 'TSTM')) {
      return;
    }

    const tstmFeatures = categorical.get('TSTM') || [];
    deps.pushUndoSnapshot(state);
    outlooks.categorical = new Map();
    if (tstmFeatures.length > 0) {
      outlooks.categorical.set('TSTM', tstmFeatures);
    }
    deps.invalidateCompletionAcknowledgement(state);
    state.isSaved = false;
  },

  setOutlookMap: (state: ForecastState, action: PayloadAction<{
    outlookType: OutlookType;
    map: Map<string, Feature[]>;
  }>) => {
    const { outlookType, map } = action.payload;
    const outlookData = deps.getCurrentOutlook(state);
    const currentMap = outlookData[outlookType];
    if (!currentMap || currentMap === map || (isDraft(currentMap) && original(currentMap) === map)) {
      return;
    }

    const writableOutlookData = deps.ensureCurrentOutlook(state, undefined, deps.readActionTimestamp(action));
    deps.pushUndoSnapshot(state);
    writableOutlookData[outlookType] = map;
    deps.invalidateCompletionAcknowledgement(state);
    state.isSaved = false;
  },

  applyAutoCategoricalSync: (
    state: ForecastState,
    action: PayloadAction<{ map: Map<string, Feature[]> }>,
  ) => {
    const outlookData = deps.getCurrentOutlook(state);
    const currentMap = outlookData.categorical;
    if (!currentMap) {
      return;
    }
    deps.ensureCurrentOutlook(state, undefined, deps.readActionTimestamp(action)).categorical = action.payload.map;
    deps.invalidateCompletionAcknowledgement(state);
    state.isSaved = false;
  },

  replaceTstmFeatures: (
    state: ForecastState,
    action: PayloadAction<{ features: Feature[] }>,
  ) => {
    const categorical = deps.getCurrentOutlook(state).categorical;
    if (!categorical) {
      return;
    }

    const normalizedFeatures = action.payload.features.map((feature) =>
      deps.buildFeatureWithProps(feature, 'categorical', 'TSTM', false),
    );
    const existingTstm = categorical.get('TSTM') || [];
    if (deps.areTstmFeaturesEqual(existingTstm, normalizedFeatures)) {
      return;
    }

    const writableCategorical = deps.ensureCurrentOutlook(
      state,
      undefined,
      deps.readActionTimestamp(action),
    ).categorical;
    if (!writableCategorical) return;
    deps.pushUndoSnapshot(state);
    if (normalizedFeatures.length > 0) {
      writableCategorical.set('TSTM', normalizedFeatures);
    } else {
      writableCategorical.delete('TSTM');
    }
    deps.invalidateCompletionAcknowledgement(state);
    state.isSaved = false;
  },

  setMapView: (state: ForecastState, action: PayloadAction<{ center: [number, number]; zoom: number }>) => {
    state.currentMapView = action.payload;
  },
});
