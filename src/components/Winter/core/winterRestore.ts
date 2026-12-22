/** Resolves the initial Winter editor state from the stored envelope and legacy draft. */
import type { WinterForecast } from '../../../types/winter';
import { getWinterStorageKey as getWinterEnvelopeKey, loadWinterAutosaveOutcome } from '../../../utils/winterPersistence';
import { createBlankDoc } from './winterModel';
import { loadWinterDocOutcome, type WinterDocLoadOutcome } from './winterPersistence';
import type { ActiveCategoryOverrides, ThresholdOverrides, WinterEditorFields } from './winterEditorTypes';
import { editorOverridesFromLayers } from './winterEditorOverrides';
import {
  editorFieldsFromDoc,
  isEqual,
  legacyAreasToStored,
  legacyDocToStoredForecast,
  legacyLayersToStored,
  legacyTimelineToStored,
  legacyWindowsToStored,
  storedForecastToLegacyFields,
} from './winterReduxModel';
import type { WinterForecastDoc } from './winterTypes';

export interface WinterRestoreState {
  forecast: WinterForecast;
  editor: WinterEditorFields;
  activeCategories: ActiveCategoryOverrides;
  thresholds: ThresholdOverrides;
}

const hasStoredEnvelope = (userId?: string | null): boolean => {
  try {
    return localStorage.getItem(getWinterEnvelopeKey(userId)) !== null;
  } catch {
    return false;
  }
};

const legacyMatchesEnvelope = (doc: WinterForecastDoc, forecast: WinterForecast): boolean =>
  isEqual(legacyWindowsToStored({ windows: doc.windows, previous: [] }), forecast.windows)
  && isEqual(legacyLayersToStored(doc.layers, forecast.layers), forecast.layers)
  && isEqual(legacyAreasToStored(doc.areas, forecast.areas), forecast.areas)
  && isEqual(legacyTimelineToStored({ entries: doc.timeline, previous: [] }), forecast.timeline);

const shouldUseEnvelope = (
  userId: string | null | undefined,
  legacyOutcome: WinterDocLoadOutcome,
  envelopeOutcome: ReturnType<typeof loadWinterAutosaveOutcome>,
): boolean => {
  if (!hasStoredEnvelope(userId) || envelopeOutcome.rejectedStoredSave) return false;
  if (!legacyOutcome.stored) return true;
  return legacyMatchesEnvelope(legacyOutcome.doc, envelopeOutcome.forecast);
};

const resolveRestoreEditor = (
  legacyOutcome: WinterDocLoadOutcome,
  useEnvelope: boolean,
  forecast: WinterForecast,
): WinterEditorFields => {
  if (legacyOutcome.stored) return editorFieldsFromDoc(legacyOutcome.doc);
  if (useEnvelope) return storedForecastToLegacyFields(forecast);
  return editorFieldsFromDoc(legacyOutcome.doc);
};

const resolveRestoreOverrides = (legacyOutcome: WinterDocLoadOutcome): {
  activeCategories: ActiveCategoryOverrides;
  thresholds: ThresholdOverrides;
} => {
  if (legacyOutcome.stored) return editorOverridesFromLayers(legacyOutcome.doc.layers);
  return { activeCategories: {}, thresholds: {} };
};

/**
 * A stored legacy draft autosaves before the envelope does, so its title and
 * discussion are the newer text even when the envelope's layout is chosen.
 */
const withLegacyText = (forecast: WinterForecast, legacyOutcome: WinterDocLoadOutcome): WinterForecast =>
  (legacyOutcome.stored
    ? { ...forecast, title: legacyOutcome.doc.title, discussion: legacyOutcome.doc.discussion }
    : forecast);

/** Loads the envelope or legacy draft and returns the state the editor should start from. */
export const resolveWinterRestore = (userId?: string | null): WinterRestoreState => {
  const legacyOutcome = loadWinterDocOutcome(userId);
  const envelopeOutcome = loadWinterAutosaveOutcome(userId);
  const useEnvelope = shouldUseEnvelope(userId, legacyOutcome, envelopeOutcome);
  const chosen = useEnvelope
    ? envelopeOutcome.forecast
    : legacyDocToStoredForecast(legacyOutcome.doc, envelopeOutcome.forecast);
  const forecast = withLegacyText(chosen, legacyOutcome);
  const overrides = resolveRestoreOverrides(legacyOutcome);
  return {
    forecast,
    editor: resolveRestoreEditor(legacyOutcome, useEnvelope, forecast),
    activeCategories: overrides.activeCategories,
    thresholds: overrides.thresholds,
  };
};

export interface WinterInitialState {
  restore: WinterRestoreState | null;
  editor: WinterEditorFields;
  activeCategories: ActiveCategoryOverrides;
  thresholds: ThresholdOverrides;
}

/** Returns the first-render state for the controller, loading saved data only when enabled. */
export const resolveInitialWinterState = (enabled: boolean, userId?: string | null): WinterInitialState => {
  if (!enabled) {
    return {
      restore: null,
      editor: editorFieldsFromDoc(createBlankDoc()),
      activeCategories: {},
      thresholds: {},
    };
  }
  const restore = resolveWinterRestore(userId);
  return {
    restore,
    editor: restore.editor,
    activeCategories: restore.activeCategories,
    thresholds: restore.thresholds,
  };
};
