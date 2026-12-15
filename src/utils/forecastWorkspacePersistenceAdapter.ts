import type { ForecastWorkspaceId } from '../config/forecastWorkspaces';
import type { CycleMetadata, DiscussionData, ForecastCycle, GFCForecastSaveData } from '../types/outlooks';
import { deserializeForecast, serializeForecast } from './fileUtils';
import {
  classifyForecastWorkspacePayload,
  createForecastWorkspaceSave,
  getForecastDataFromWorkspacePayload,
  getForecastWorkspaceLoadError,
  type ForecastWorkspaceLegacyValidators,
  type ForecastWorkspaceSaveEnvelope,
} from './forecastWorkspacePersistence';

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
