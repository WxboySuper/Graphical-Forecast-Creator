/** Resolves the initial Winter editor state from the stored envelope and legacy draft. */
import type { WinterForecast } from '../../../types/winter';
import { getWinterStorageKey as getWinterEnvelopeKey, loadWinterAutosaveOutcome } from '../../../utils/winterPersistence';
import { loadWinterDocOutcome, type WinterDocLoadOutcome } from './winterPersistence';
import type { ActiveCategoryOverrides, ThresholdOverrides, WinterEditorFields } from './winterEditorTypes';
import { editorOverridesFromLayers } from './winterEditorOverrides';
import {
  editorFieldsFromDoc,
  isEqual,
  legacyAreasToStored,
  legacyDocToStoredForecast,
  legacyLayersToStored,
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
  isEqual(legacyLayersToStored(doc.layers, forecast.layers), forecast.layers)
  && isEqual(legacyAreasToStored(doc.areas, forecast.areas), forecast.areas);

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

/** Loads the envelope or legacy draft and returns the state the editor should start from. */
export const resolveWinterRestore = (userId?: string | null): WinterRestoreState => {
  const legacyOutcome = loadWinterDocOutcome(userId);
  const envelopeOutcome = loadWinterAutosaveOutcome(userId);
  const useEnvelope = shouldUseEnvelope(userId, legacyOutcome, envelopeOutcome);
  const forecast = useEnvelope
    ? envelopeOutcome.forecast
    : legacyDocToStoredForecast(legacyOutcome.doc, envelopeOutcome.forecast);
  const overrides = resolveRestoreOverrides(legacyOutcome);
  return {
    forecast,
    editor: resolveRestoreEditor(legacyOutcome, useEnvelope, forecast),
    activeCategories: overrides.activeCategories,
    thresholds: overrides.thresholds,
  };
};
