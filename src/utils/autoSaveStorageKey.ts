import { getScopedStorageKey, getStorageScope } from './storageScope';
import { DEFAULT_FORECAST_WORKSPACE, type ForecastWorkspaceId } from '../config/forecastWorkspaces';

const LOCAL_STORAGE_KEY = 'forecastData';

/** Returns the autosave key for an account scope, or the workspace key anonymously. */
export const getAutoSaveStorageBaseKey = (
  workspaceId: ForecastWorkspaceId = DEFAULT_FORECAST_WORKSPACE,
): string => workspaceId === DEFAULT_FORECAST_WORKSPACE ? LOCAL_STORAGE_KEY : `${LOCAL_STORAGE_KEY}:${workspaceId}`;

/** Returns the autosave key for an account scope, or the workspace key anonymously. */
export const getAutoSaveStorageKey = (
  userId?: string | null,
  workspaceId: ForecastWorkspaceId = DEFAULT_FORECAST_WORKSPACE,
): string => {
  const baseKey = getAutoSaveStorageBaseKey(workspaceId);
  return userId ? getScopedStorageKey(baseKey, getStorageScope(userId)) : baseKey;
};
