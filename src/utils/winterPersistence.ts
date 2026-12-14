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

const hasValidEnvelopeOwner = (record: Record<string, unknown>): boolean => record.workspaceId === 'winter';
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

const getEnvelopeError = (record: Record<string, unknown>): string | null => {
  if (!hasOnlyEnvelopeFields(record)) return 'Winter save contains unsupported fields.';
  if (!hasValidEnvelopeOwner(record)) return 'This save belongs to a different forecast workspace.';
  if (!migrateWinterEnvelope(record)) return 'Unsupported Winter save version.';
  return getWinterValidationError(record.forecast);
};

export const createWinterSave = (forecast: WinterForecast): WinterSaveEnvelope => {
  const error = getWinterValidationError(forecast);
  if (error) throw new Error(error);
  return { schemaVersion: WINTER_SAVE_SCHEMA_VERSION, workspaceId: 'winter', forecast };
};

export const classifyWinterSave = (value: unknown): WinterSaveClassification => {
  if (!isRecord(value)) return { ok: false, reason: 'Winter save must be an object.' };
  const error = getEnvelopeError(value);
  return error ? { ok: false, reason: error } : { ok: true, payload: value as unknown as WinterSaveEnvelope };
};

export const restoreWinterSave = (value: unknown): WinterForecast => {
  const classification = classifyWinterSave(value);
  if (!classification.ok) throw new Error(classification.reason);
  return classification.payload.forecast;
};

export const getWinterStorageKey = (userId?: string | null): string =>
  getScopedStorageKey('forecastData:winter', getStorageScope(userId));

/**
 * Reads the on-device Winter autosave. Missing, malformed, or wrong-owner
 * data falls back to an empty forecast. Bad stored data never reaches Redux.
 */
export const loadWinterAutosave = (userId?: string | null): WinterForecast => {
  try {
    const text = localStorage.getItem(getWinterStorageKey(userId));
    return text ? restoreWinterSave(JSON.parse(text)) : createInitialWinterForecast();
  } catch {
    return createInitialWinterForecast();
  }
};

export const saveWinterAutosave = (forecast: WinterForecast, userId?: string | null): void => {
  localStorage.setItem(getWinterStorageKey(userId), JSON.stringify(createWinterSave(forecast)));
};

export const exportWinterJson = (forecast: WinterForecast): { filename: string; json: string } => ({
  filename: `gfc-winter-forecast-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
  json: JSON.stringify(createWinterSave(forecast), null, 2),
});

export const importWinterJson = (json: string, expectedWorkspace: ForecastWorkspaceId = 'winter'): WinterForecast => {
  if (expectedWorkspace !== 'winter') throw new Error('Winter files can only be imported into the Winter workspace.');
  try { return restoreWinterSave(JSON.parse(json) as unknown); }
  catch (error) { throw new Error(error instanceof Error ? error.message : 'Winter file is invalid.'); }
};
