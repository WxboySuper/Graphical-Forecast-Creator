import type { ForecastWorkspaceId } from '../config/forecastWorkspaces';
import { createInitialWinterForecast, type WinterForecast } from '../types/winter';
import { getScopedStorageKey, getStorageScope } from './storageScope';
import { getWinterValidationError } from './winterValidation';
import { isRecord } from './forecastWorkspaceEnvelope';

export const WINTER_SAVE_SCHEMA_VERSION = 1 as const;
export interface WinterSaveEnvelope {
  schemaVersion: typeof WINTER_SAVE_SCHEMA_VERSION;
  workspaceId: 'winter';
  forecast: WinterForecast;
}
export type WinterSaveClassification =
  | { ok: true; payload: WinterSaveEnvelope }
  | { ok: false; reason: string };

/** True when the envelope owner is the Winter workspace. */
const hasValidEnvelopeOwner = (record: Record<string, unknown>): boolean => record.workspaceId === 'winter';

/** True when the envelope carries no fields outside the Winter save shape. */
const hasOnlyEnvelopeFields = (record: Record<string, unknown>): boolean =>
  Object.keys(record).every((key) => ['schemaVersion', 'workspaceId', 'forecast'].includes(key));

/**
 * Brings a Winter envelope to the current schema version. Version 1 is the
 * first version, so it passes through unchanged. A future version returns
 * null here and the save is rejected instead of being read by guesswork. A
 * later version adds its step in this function and the save stays readable.
 */
const migrateWinterEnvelope = (record: Record<string, unknown>): Record<string, unknown> | null =>
  record.schemaVersion === WINTER_SAVE_SCHEMA_VERSION ? record : null;

/** Returns why a Winter envelope is rejected, or null when it passes. */
const getEnvelopeError = (record: Record<string, unknown>): string | null => {
  if (!hasOnlyEnvelopeFields(record)) return 'Winter save contains unsupported fields.';
  if (!hasValidEnvelopeOwner(record)) return 'This save belongs to a different forecast workspace.';
  if (!migrateWinterEnvelope(record)) return 'Unsupported Winter save version.';
  return getWinterValidationError(record.forecast);
};

/** Wraps a forecast in the Winter save envelope, after validation. */
export const createWinterSave = (forecast: WinterForecast): WinterSaveEnvelope => {
  const error = getWinterValidationError(forecast);
  if (error) throw new Error(error);
  return { schemaVersion: WINTER_SAVE_SCHEMA_VERSION, workspaceId: 'winter', forecast };
};

/** Classifies an unknown value as a Winter save or a rejection reason, without changing it. */
export const classifyWinterSave = (value: unknown): WinterSaveClassification => {
  if (!isRecord(value)) return { ok: false, reason: 'Winter save must be an object.' };
  const error = getEnvelopeError(value);
  return error ? { ok: false, reason: error } : { ok: true, payload: value as unknown as WinterSaveEnvelope };
};

/** Returns the forecast from a Winter save, or throws the rejection reason. */
export const restoreWinterSave = (value: unknown): WinterForecast => {
  const classification = classifyWinterSave(value);
  if (!classification.ok) throw new Error(classification.reason);
  const { forecast } = classification.payload;
  // Saves written before titles existed carry no title field; they load with an empty one.
  return { ...forecast, title: forecast.title ?? '' };
};

/** Returns the scoped on-device storage key for Winter saves. */
export const getWinterStorageKey = (userId?: string | null): string =>
  getScopedStorageKey('forecastData:winter', getStorageScope(userId));

/** Reading the on-device Winter autosave, with whether a stored save was rejected. */
export interface WinterAutosaveLoadOutcome {
  forecast: WinterForecast;
  /** True when a stored save existed but failed validation, so it stays recoverable until the forecast changes. */
  rejectedStoredSave: boolean;
}

/**
 * Reads the on-device Winter autosave. Missing data falls back to an empty
 * forecast. Malformed or wrong-owner data also falls back, but reports the
 * rejection so the caller can leave the stored bytes untouched. Bad stored
 * data never reaches Redux.
 */
export const loadWinterAutosaveOutcome = (userId?: string | null): WinterAutosaveLoadOutcome => {
  try {
    const text = localStorage.getItem(getWinterStorageKey(userId));
    if (!text) return { forecast: createInitialWinterForecast(), rejectedStoredSave: false };
    return { forecast: restoreWinterSave(JSON.parse(text)), rejectedStoredSave: false };
  } catch {
    return { forecast: createInitialWinterForecast(), rejectedStoredSave: true };
  }
};

/** Reads the on-device Winter autosave, falling back to an empty forecast for missing or rejected data. */
export const loadWinterAutosave = (userId?: string | null): WinterForecast =>
  loadWinterAutosaveOutcome(userId).forecast;

/** Writes a forecast to the scoped Winter autosave key. */
export const saveWinterAutosave = (forecast: WinterForecast, userId?: string | null): void => {
  localStorage.setItem(getWinterStorageKey(userId), JSON.stringify(createWinterSave(forecast)));
};

/** Builds the downloadable Winter JSON export for a forecast. */
export const exportWinterJson = (forecast: WinterForecast): { filename: string; json: string } => ({
  filename: `gfc-winter-forecast-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
  json: JSON.stringify(createWinterSave(forecast), null, 2),
});

/** Reads a Winter forecast from exported JSON for the Winter workspace. */
export const importWinterJson = (json: string, expectedWorkspace: ForecastWorkspaceId = 'winter'): WinterForecast => {
  if (expectedWorkspace !== 'winter') throw new Error('Winter files can only be imported into the Winter workspace.');
  try { return restoreWinterSave(JSON.parse(json) as unknown); }
  catch (error) { throw new Error(error instanceof Error ? error.message : 'Winter file is invalid.'); }
};
