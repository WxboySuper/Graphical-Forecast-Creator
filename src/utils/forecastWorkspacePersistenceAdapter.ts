import type { ForecastWorkspaceId } from '../config/forecastWorkspaces';
import type { CycleMetadata, DiscussionData, ForecastCycle, GFCForecastSaveData } from '../types/outlooks';
import type { WinterForecast } from '../types/winter';
import { deserializeForecast, serializeForecast } from './fileUtils';
import {
  classifyForecastWorkspacePayload,
  createForecastWorkspaceSave,
  getForecastDataFromWorkspacePayload,
  getForecastWorkspaceLoadError,
  isWinterWorkspaceSave,
  type ForecastWorkspaceLegacyValidators,
  type ForecastWorkspaceSaveEnvelope,
} from './forecastWorkspacePersistence';
import { createWinterSave } from './winterPersistence';
import type { WinterWorkspaceSaveEnvelope } from './forecastWorkspaceEnvelope';

export { getForecastWorkspaceLoadError };

export interface ForecastWorkspaceMapView {
  center: [number, number];
  zoom: number;
}

/** Serializes a forecast cycle into the explicit workspace-owned save format. */
export const serializeForecastWorkspace = (
  workspaceId: ForecastWorkspaceId,
  forecastCycle: ForecastCycle,
  mapView: ForecastWorkspaceMapView,
  cycleMetadata?: CycleMetadata,
): ForecastWorkspaceSaveEnvelope =>
  createForecastWorkspaceSave(workspaceId, serializeForecast(forecastCycle, mapView, cycleMetadata));

/** Wraps a Winter forecast in its own cloud payload envelope, after the Winter schema check. */
export const serializeWinterWorkspace = (forecast: WinterForecast): WinterWorkspaceSaveEnvelope => createWinterSave(forecast);

/**
 * Opens a Winter cloud payload. Severe, Custom, and untagged payloads are
 * rejected here, so a Winter load can never hand back Severe forecast data.
 */
export const deserializeWinterWorkspace = (payload: unknown): WinterForecast => {
  const classification = classifyForecastWorkspacePayload(payload);
  if (!classification.ok) throw getForecastWorkspaceLoadError(classification);
  if (!isWinterWorkspaceSave(classification.payload)) {
    throw new Error('This forecast belongs to a different forecast workspace.');
  }
  // Saves written before titles existed carry no title; they open with an empty one.
  return { ...classification.payload.forecast, title: classification.payload.forecast.title ?? '' };
};

/** Attaches local-only unpublished drafts to an autosave envelope when any exist. */
export const withDiscussionDrafts = (
  envelope: ForecastWorkspaceSaveEnvelope,
  discussionDraftsByScope?: Record<string, DiscussionData>,
): ForecastWorkspaceSaveEnvelope => {
  if (!discussionDraftsByScope || Object.keys(discussionDraftsByScope).length === 0) return envelope;
  return { ...envelope, discussionDraftsByScope };
};

/** Classifies and deserializes a saved workspace payload without mutating app state. */
export const deserializeForecastWorkspace = (
  payload: unknown,
  validators?: ForecastWorkspaceLegacyValidators,
): { workspaceId: ForecastWorkspaceId; forecastCycle: ForecastCycle; mapView?: GFCForecastSaveData['mapView']; legacy: boolean } => {
  const classification = classifyForecastWorkspacePayload(payload, validators);
  if (!classification.ok) throw getForecastWorkspaceLoadError(classification);

  const forecast = getForecastDataFromWorkspacePayload(classification.payload);
  return {
    workspaceId: classification.workspaceId,
    forecastCycle: deserializeForecast(forecast),
    mapView: forecast.mapView,
    legacy: classification.legacy,
  };
};
