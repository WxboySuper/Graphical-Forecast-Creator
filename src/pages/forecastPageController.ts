/**
 * Forecast route orchestration: this module connects the forecast page to
 * Redux, persistence, imports/exports, cloud-cycle actions, and day rollover.
 * It owns page-level coordination and delegates domain transformations to the
 * store, hooks, and utilities; it does not define map rendering or persistence
 * formats.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, UnknownAction } from 'redux';
import type { ForecastMapHandle } from '../components/Map/ForecastMap';
import type { AddToastFn } from '../components/Layout';
import { useAuth } from '../auth/AuthProvider';
import {
  clearWorkflowMetadata,
  importForecastCycle,
  markAsSaved,
  resetForecasts,
  restoreDiscussionDrafts,
  restoreForecastCycle,
  saveCurrentCycle,
  setMapView,
  setWorkflowMetadata,
  selectForecastCycle,
} from '../store/forecastSlice';
import type { RootState } from '../store';
import { downloadBlob, readForecastImportFile, validateForecastDataReason } from '../utils/fileUtils';
import { resolveNativeFileContent } from '../utils/forecastTransfer/nativeImportUtils';
import { buildWorkspaceForecastFilename } from '../utils/forecastTransfer/transferExportUtils';
import type { ForecastCycle } from '../types/outlooks';
import type { CycleMetadata } from '../types/workflow';
import { isMetadataOnlyOutlookVersion } from '../lib/workflowMetadataContract';
import { deserializeForecastWorkspace, serializeForecastWorkspace } from '../utils/forecastWorkspacePersistenceAdapter';
import { getForecastImportWorkspaceError } from '../utils/forecastTransfer/importPolicy';

export { getForecastImportWorkspaceError };
import { DEFAULT_FORECAST_WORKSPACE, type ForecastWorkspaceId } from '../config/forecastWorkspaces';
import { getForecastDataFromWorkspacePayload, type ForecastWorkspacePayload } from '../utils/forecastWorkspacePersistence';
import type { ForecastImportResult } from '../utils/forecastTransfer';
import { getAutoSaveStorageKey, markAutoSaveLoadedFromOtherTab, markAutoSaveRestored, migrateWorkspaceAutoSaves, resolveAutoSaveConflict, selectPreferredAutoSaveValue } from '../hooks/useAutoSave';
import { writeAutoSaveValue } from '../hooks/autoSaveVersionGuard';
import {
  DAY_ROLLOVER_CHECK_INTERVAL_MS,
  DAY_ROLLOVER_LAST_ACTIVE_KEY,
  DAY_ROLLOVER_PROMPTED_KEY,
  type DayRolloverPromptState,
  clearStoredRolloverPrompt,
  getRolloverStorageKey,
  readLegacyRolloverDayValue,
  readLegacyRolloverPrompt,
  readStoredDayValue,
  readStoredRolloverPrompt,
  writeStoredDayValue,
  writeStoredRolloverPrompt,
} from '../utils/dayRolloverStorage';
import {
  CLOUD_CYCLE_META_KEY,
  CLOUD_CYCLE_PAYLOAD_KEY,
  clearCloudSessionStorage,
  getCloudSessionStorageKey,
  migrateLegacyCloudSessionStorage,
} from '../utils/cloudSessionStorage';
import { countForecastMetrics } from '../utils/forecastMetrics';
import { getLocalCalendarDate } from '../utils/localDate';
import { parseStoredDiscussionDrafts } from '../utils/discussionDraftPersistence';
import { queueProductMetric } from '../utils/productMetrics';
import type { UseCloudCyclesResult } from '../hooks/useCloudCycles';

export type ShortcutDispatch = Dispatch<UnknownAction>;

interface LoadedForecastPayload {
  rawData: {
    mapView?: { center: [number, number]; zoom: number };
    cycleMetadata?: import('../types/workflow').CycleMetadata | null;
  };
  deserializedCycle: ForecastCycle;
  warnings: string[];
}

interface StoredCloudMeta {
  id?: string;
  label?: string;
}

const MAX_MAP_LATITUDE = 90;
const MAX_MAP_LONGITUDE = 180;
const MAX_MAP_ZOOM = 28;

/** Returns true only for real numbers the map can project. */
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** Returns true for a finite coordinate inside its axis bounds. */
const isMapCoordinate = (value: unknown, limit: number): value is number =>
  isFiniteNumber(value) && Math.abs(value) <= limit;

/** Returns true for a `[latitude, longitude]` pair inside world bounds. */
const isMapCenter = (value: unknown): value is [number, number] => {
  if (!Array.isArray(value) || value.length !== 2) return false;
  return isMapCoordinate(value[0], MAX_MAP_LATITUDE) && isMapCoordinate(value[1], MAX_MAP_LONGITUDE);
};

/** Returns true for a zoom level the map library accepts. */
const isMapZoom = (value: unknown): value is number =>
  isFiniteNumber(value) && value >= 0 && value <= MAX_MAP_ZOOM;

/** Narrows unknown input to a non-array object record. */
const isMetadataRecord = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object') return false;
  if (value === null) return false;
  return !Array.isArray(value);
};

/** Returns true when every outlook version is safe for workflow actions to read. */
const hasValidOutlookVersions = (value: Record<string, unknown>): boolean => {
  if (!Array.isArray(value.outlookVersions)) return false;
  return value.outlookVersions.every(isMetadataOnlyOutlookVersion);
};

/** Narrows untrusted input to metadata whose outlook versions are well formed. */
const isRestorableCycleMetadata = (value: unknown): value is CycleMetadata => {
  if (!isMetadataRecord(value)) return false;
  return hasValidOutlookVersions(value);
};

/**
 * Narrows untrusted map state to a view the map library can render.
 *
 * Restore and import payloads come from local storage, session storage, cloud
 * cycles, and user-supplied files, so a view is only usable when its center and
 * zoom are finite and inside the world/zoom bounds the map understands.
 */
export const parseRestorableMapView = (
  value: unknown,
): { center: [number, number]; zoom: number } | null => {
  if (!value || typeof value !== 'object') return null;
  const { center, zoom } = value as { center?: unknown; zoom?: unknown };
  if (!isMapCenter(center) || !isMapZoom(zoom)) return null;
  return { center, zoom };
};

/**
 * Narrows untrusted workflow metadata to the shape later workflow actions read.
 *
 * `forecastSlice` calls `workflowMetadata.outlookVersions.forEach` without a
 * guard and reads `version`/`status` off every entry, so metadata whose version
 * list is missing, not an array, or holds malformed entries would throw on the
 * next workflow action. Anything else is passed through unchanged.
 */
export const parseRestorableCycleMetadata = (value: unknown): CycleMetadata | null =>
  isRestorableCycleMetadata(value) ? value : null;

/** Reads the current map view through the adapter, with the application default as a safe fallback. */
export const buildMapView = (ref: React.RefObject<ForecastMapHandle | null>) => {
  const adapter = ref.current;
  return adapter?.getView() ?? {
    center: [39.8283, -98.5795] as [number, number],
    zoom: 4,
  };
};

const getForecastImportErrorMessage = (file: File, error: unknown): string => {
  if (error instanceof SyntaxError && !file.name.toLowerCase().endsWith('.zip')) {
    return 'File is not valid JSON.';
  }
  return error instanceof Error ? error.message : 'File is not a valid forecast or workflow package.';
};

/** Reads and validates one forecast JSON file through the workspace-aware import pipeline. */
export const parseLoadedForecast = async (
  file: File,
  addToast: AddToastFn,
  workspaceId: ForecastWorkspaceId = DEFAULT_FORECAST_WORKSPACE,
): Promise<LoadedForecastPayload | null> => {
  let data: unknown;
  try {
    data = await readForecastImportFile(file);
  } catch (error) {
    addToast(getForecastImportErrorMessage(file, error), 'error');
    return null;
  }

  const validationError = validateForecastDataReason(data);
  if (validationError) {
    addToast(validationError, 'error');
    return null;
  }

  let resolved: ReturnType<typeof resolveNativeFileContent>;
  try {
    resolved = resolveNativeFileContent(data);
  } catch (error) {
    addToast(error instanceof Error ? error.message : 'File is not a valid forecast or workflow package.', 'error');
    return null;
  }

  if (resolved.workspaceId !== workspaceId) {
    addToast(`This forecast belongs to the ${resolved.workspaceId} workspace. Open it there before importing it.`, 'error');
    return null;
  }

  for (const warning of resolved.warnings ?? []) {
    addToast(warning, 'warning');
  }

  return {
    rawData: { mapView: resolved.mapView, cycleMetadata: resolved.cycleMetadata },
    deserializedCycle: resolved.forecastCycle,
    warnings: resolved.warnings ?? [],
  };
};

/** Returns true when one serialized forecast day contains drawable outlook features. */
export const dayHasAnyFeatures = (dayData: unknown): boolean => {
  if (!dayData || typeof dayData !== 'object') return false;
  return Object.values(dayData as Record<string, { size?: number } | undefined>)
    .some((outlookMap) => (outlookMap?.size ?? 0) > 0);
};

/** Imports the cycle payload and its workflow metadata into the active session. */
const applyImportCycleState = (dispatch: ShortcutDispatch, result: ForecastImportResult): void => {
  dispatch(importForecastCycle(result.forecastCycle));
  const cycleMetadata = parseRestorableCycleMetadata(result.cycleMetadata);
  if (cycleMetadata) dispatch(setWorkflowMetadata(cycleMetadata));
  else if (result.cycleMetadata === null) dispatch(clearWorkflowMetadata());
};

/** Applies the imported map view, falling back to the US center for drawn days. */
const applyImportMapViewState = (
  dispatch: ShortcutDispatch,
  mapRef: React.RefObject<ForecastMapHandle | null>,
  result: ForecastImportResult,
): null => {
  const mapView = parseRestorableMapView(result.mapView);
  if (mapView) {
    dispatch(setMapView(mapView));
    return null;
  }
  const currentDayData = result.forecastCycle.days[result.forecastCycle.currentDay]?.data;
  if (mapRef.current?.getMap() && dayHasAnyFeatures(currentDayData)) {
    dispatch(setMapView({ center: [39.8283, -98.5795], zoom: 4 }));
  }
  return null;
};

/** Applies any supported forecast import result to the active workspace session. */
export const applyForecastImportResult = (
  result: ForecastImportResult,
  dispatch: ShortcutDispatch,
  mapRef: React.RefObject<ForecastMapHandle | null>,
  workspaceId: ForecastWorkspaceId,
): string | null => {
  const workspaceError = getForecastImportWorkspaceError(result, workspaceId);
  if (workspaceError) return workspaceError;
  applyImportCycleState(dispatch, result);
  return applyImportMapViewState(dispatch, mapRef, result);
};

/** Downloads the active workspace cycle as native JSON with a workspace-specific filename. */
export const downloadWorkspaceForecastJson = (
  workspaceId: ForecastWorkspaceId,
  forecastCycle: ReturnType<typeof selectForecastCycle>,
  mapView: { center: [number, number]; zoom: number },
  workflowMetadata?: import('../types/workflow').CycleMetadata,
): void => {
  const payload = serializeForecastWorkspace(workspaceId, forecastCycle, mapView, workflowMetadata);
  downloadBlob(
    new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
    buildWorkspaceForecastFilename(workspaceId),
  );
};

const useForecastSaveAction = (
  dispatch: ShortcutDispatch,
  addToast: AddToastFn,
  forecastCycle: ReturnType<typeof selectForecastCycle>,
  mapRef: React.RefObject<ForecastMapHandle | null>,
  user: ReturnType<typeof useAuth>['user'],
  workflowMetadata?: import('../types/workflow').CycleMetadata,
  workspaceId: ForecastWorkspaceId = DEFAULT_FORECAST_WORKSPACE,
) => useCallback(() => {
  try {
    downloadWorkspaceForecastJson(workspaceId, forecastCycle, buildMapView(mapRef), workflowMetadata);
    dispatch(markAsSaved());
    queueProductMetric({ event: 'cycle_saved', user });
    addToast('Forecast exported to JSON!', 'success');
  } catch {
    addToast('Error exporting forecast.', 'error');
  }
}, [addToast, dispatch, forecastCycle, mapRef, user, workflowMetadata, workspaceId]);

/** Composes the save and load actions owned by the forecast session controller. */
export const useForecastFileActions = (
  dispatch: ShortcutDispatch,
  addToast: AddToastFn,
  forecastCycle: ReturnType<typeof selectForecastCycle>,
  mapRef: React.RefObject<ForecastMapHandle | null>,
  user: ReturnType<typeof useAuth>['user'],
  workflowMetadata?: import('../types/workflow').CycleMetadata,
  workspaceId: ForecastWorkspaceId = DEFAULT_FORECAST_WORKSPACE,
) => ({
  handleSave: useForecastSaveAction(dispatch, addToast, forecastCycle, mapRef, user, workflowMetadata, workspaceId),
});

/** Returns true when a cycle has at least one forecast day or discussion. */
export const hasRolloverForecastData = (forecastCycle: ReturnType<typeof selectForecastCycle>): boolean =>
  countForecastMetrics(forecastCycle).forecastDays > 0;

export const cycleHasDiscussionContent = (forecastCycle: ReturnType<typeof selectForecastCycle>): boolean =>
  Object.values(forecastCycle.days).some((dayData) => Boolean(dayData?.discussion));

export const hasUnpublishedDiscussionDrafts = (
  discussionDraftsByScope: RootState['forecast']['discussionDraftsByScope'],
): boolean => Object.keys(discussionDraftsByScope).length > 0;

export const hasUnsavedRolloverCandidateSession = (
  forecastCycle: ReturnType<typeof selectForecastCycle>,
  isSaved: boolean,
): boolean => !isSaved && (hasRolloverForecastData(forecastCycle) || cycleHasDiscussionContent(forecastCycle));

export const buildRolloverSaveLabel = (cycleDate: string): string => {
  const parsedDate = new Date(`${cycleDate}T00:00:00`);
  const labelDate = Number.isNaN(parsedDate.getTime())
    ? cycleDate
    : parsedDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `Rollover save • ${labelDate}`;
};

export const formatRolloverDayLabel = (value: string): string => {
  const parsedDate = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsedDate.getTime())
    ? value
    : parsedDate.toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
};

export const parseStoredForecastPayload = (
  storedValue: string | null,
  workspaceId: ForecastWorkspaceId = DEFAULT_FORECAST_WORKSPACE,
): ForecastWorkspacePayload | null => {
  if (!storedValue) return null;
  try {
    const parsed = JSON.parse(storedValue) as unknown;
    const restored = deserializeForecastWorkspace(parsed);
    return restored.workspaceId === workspaceId ? parsed as ForecastWorkspacePayload : null;
  } catch {
    return null;
  }
};

export const parseStoredCloudMeta = (storedValue: string | null): StoredCloudMeta | null => {
  if (!storedValue) return null;
  try {
    return JSON.parse(storedValue) as StoredCloudMeta;
  } catch {
    return null;
  }
};

/** Tagged result for a present-but-unreadable cloud handoff. Distinct from null (no handoff). */
export const INVALID_CLOUD_HANDOFF = 'invalid' as const;
export type CloudHandoffMismatch = ForecastWorkspaceId | typeof INVALID_CLOUD_HANDOFF;

/** Returns the source workspace when a stored cloud handoff belongs elsewhere, an invalid sentinel when a present handoff cannot be read, else null. */
export const getMismatchedCloudWorkspaceId = (
  storedValue: string | null,
  workspaceId: ForecastWorkspaceId,
): CloudHandoffMismatch | null => {
  if (!storedValue) return null;
  try {
    const parsed = JSON.parse(storedValue) as unknown;
    const restored = deserializeForecastWorkspace(parsed);
    return restored.workspaceId === workspaceId ? null : restored.workspaceId;
  } catch {
    // A non-empty value that fails to parse or classify is a corrupt handoff,
    // not an absent one. Callers clear it, then still run local restore.
    return INVALID_CLOUD_HANDOFF;
  }
};

export const clearStoredCloudSession = (
  userId: string | null | undefined,
  workspaceId: ForecastWorkspaceId,
) => clearCloudSessionStorage({ userId, workspaceId });

export const hasRestorableCloudSelection = (
  cloudMeta: StoredCloudMeta | null,
): cloudMeta is Required<Pick<StoredCloudMeta, 'id' | 'label'>> => Boolean(cloudMeta?.id && cloudMeta.label);

const readStoredDiscussionDrafts = (data: ForecastWorkspacePayload): Record<string, import('../types/outlooks').DiscussionData> =>
  parseStoredDiscussionDrafts((data as { discussionDraftsByScope?: unknown }).discussionDraftsByScope);

const restoreStoredForecastPayload = (
  data: ForecastWorkspacePayload,
  dispatch: ShortcutDispatch,
  preserveDiscussionDrafts = false,
) => {
  const restored = deserializeForecastWorkspace(data);
  const deserializedCycle = restored.forecastCycle;
  dispatch(preserveDiscussionDrafts ? restoreForecastCycle(deserializedCycle, true) : importForecastCycle(deserializedCycle));
  const storedDrafts = readStoredDiscussionDrafts(data);
  if (Object.keys(storedDrafts).length > 0) dispatch(restoreDiscussionDrafts(storedDrafts));
  const rawData = getForecastDataFromWorkspacePayload(data) as LoadedForecastPayload['rawData'];
  const cycleMetadata = parseRestorableCycleMetadata(rawData.cycleMetadata);
  if (cycleMetadata) dispatch(setWorkflowMetadata(cycleMetadata));
  else if (rawData.cycleMetadata === null) dispatch(clearWorkflowMetadata());
  const mapView = parseRestorableMapView(rawData.mapView);
  if (mapView) dispatch(setMapView(mapView));
};

interface RestoreCloudSessionOptions {
  dispatch: ShortcutDispatch;
  addToast: AddToastFn;
  onCloudCycleLoaded?: (cloudCycle: { id: string; label: string }) => void;
  userId?: string | null;
  workspaceId: ForecastWorkspaceId;
}

const rejectUnsupportedMesoscaleCloudHandoff = (userId: string | null | undefined, addToast: AddToastFn): boolean => {
  const scope = { userId, workspaceId: 'mesoscale' as const };
  const payloadKey = getCloudSessionStorageKey({ baseKey: CLOUD_CYCLE_PAYLOAD_KEY, scope });
  const metaKey = getCloudSessionStorageKey({ baseKey: CLOUD_CYCLE_META_KEY, scope });
  if (!sessionStorage.getItem(payloadKey) && !sessionStorage.getItem(metaKey)) return false;
  addToast('Cloud storage is not supported for Mesoscale forecasts.', 'error');
  return false;
};

const restoreCloudSession = ({
  dispatch,
  addToast,
  onCloudCycleLoaded,
  userId,
  workspaceId,
}: RestoreCloudSessionOptions): boolean => {
  if (workspaceId === 'mesoscale') return rejectUnsupportedMesoscaleCloudHandoff(userId, addToast);
  const payloadKey = getCloudSessionStorageKey({ baseKey: CLOUD_CYCLE_PAYLOAD_KEY, scope: { userId, workspaceId } });
  const storedValue = sessionStorage.getItem(payloadKey);
  const payload = parseStoredForecastPayload(storedValue, workspaceId);
  if (!payload) {
    // A handoff staged for another workspace stays staged for its owner: this
    // mount must not delete it or block its own local restore. A value this
    // workspace cannot read is cleared, and local restore still runs so a
    // broken handoff never hides the user's own session.
    const handoffIssue = getMismatchedCloudWorkspaceId(storedValue, workspaceId);
    if (handoffIssue === INVALID_CLOUD_HANDOFF) {
      clearStoredCloudSession(userId, workspaceId);
      addToast('The pending cloud forecast was invalid and was cleared without loading.', 'error');
      return false;
    }
    if (handoffIssue) {
      addToast('This cloud cycle belongs to a different forecast workspace and was not loaded.', 'error');
      return false;
    }
    return false;
  }

  const metaKey = getCloudSessionStorageKey({ baseKey: CLOUD_CYCLE_META_KEY, scope: { userId, workspaceId } });
  const cloudMeta = parseStoredCloudMeta(sessionStorage.getItem(metaKey));
  restoreStoredForecastPayload(payload, dispatch);
  if (onCloudCycleLoaded && hasRestorableCloudSelection(cloudMeta)) onCloudCycleLoaded({ id: cloudMeta.id, label: cloudMeta.label });
  clearStoredCloudSession(userId, workspaceId);
  addToast('Cloud forecast loaded successfully.', 'success');
  return true;
};

const shouldSkipLocalRestore = (
  forecastCycle: ReturnType<typeof selectForecastCycle>,
  discussionDraftsByScope: RootState['forecast']['discussionDraftsByScope'],
) => hasRolloverForecastData(forecastCycle) || cycleHasDiscussionContent(forecastCycle) || hasUnpublishedDiscussionDrafts(discussionDraftsByScope);

const copyLegacyAutoSaveToScopedStorage = (scopedKey: string, legacyValue: string | null): void => {
  if (legacyValue === null) return;
  if (!writeAutoSaveValue(scopedKey, legacyValue)) return;
  writeAutoSaveValue('forecastData', null);
};

interface LocalRestoreCandidate {
  scopedKey: string;
  storedValue: string | null;
  legacyValue: string | null;
  shouldMigrateLegacy: boolean;
}

const readLocalRestoreCandidate = (
  userId?: string | null,
  workspaceId: ForecastWorkspaceId = DEFAULT_FORECAST_WORKSPACE,
): LocalRestoreCandidate => {
  const scopedKey = getAutoSaveStorageKey(userId, workspaceId);
  const scopedValue = localStorage.getItem(scopedKey);
  if (!userId || workspaceId !== DEFAULT_FORECAST_WORKSPACE) {
    return { scopedKey, storedValue: scopedValue, legacyValue: null, shouldMigrateLegacy: false };
  }

  const legacyValue = localStorage.getItem('forecastData');
  const storedValue = selectPreferredAutoSaveValue(scopedValue, legacyValue);
  return {
    scopedKey,
    storedValue,
    legacyValue,
    shouldMigrateLegacy: legacyValue !== null && storedValue === legacyValue,
  };
};

interface RestoreLocalSessionOptions {
  dispatch: ShortcutDispatch;
  addToast: AddToastFn;
  currentSession: { forecastCycle: ReturnType<typeof selectForecastCycle>; discussionDraftsByScope: RootState['forecast']['discussionDraftsByScope'] };
  userId?: string | null;
  workspaceId: ForecastWorkspaceId;
}

const restoreLocalSession = ({
  dispatch,
  addToast,
  currentSession,
  userId,
  workspaceId,
}: RestoreLocalSessionOptions): boolean => {
  if (shouldSkipLocalRestore(currentSession.forecastCycle, currentSession.discussionDraftsByScope)) return false;
  const candidate = readLocalRestoreCandidate(userId, workspaceId);
  const data = parseStoredForecastPayload(candidate.storedValue, workspaceId);
  if (!data) return false;
  if (candidate.shouldMigrateLegacy) copyLegacyAutoSaveToScopedStorage(candidate.scopedKey, candidate.legacyValue);
  restoreStoredForecastPayload(data, dispatch, true);
  addToast('Session restored from auto-save.', 'success');
  return true;
};

const restoreAvailableSession = (
  dispatch: ShortcutDispatch,
  addToast: AddToastFn,
  currentSession: { forecastCycle: ReturnType<typeof selectForecastCycle>; discussionDraftsByScope: RootState['forecast']['discussionDraftsByScope']; onCloudCycleLoaded?: (cloudCycle: { id: string; label: string }) => void },
  userId?: string | null,
  workspaceId: ForecastWorkspaceId = DEFAULT_FORECAST_WORKSPACE,
): { restored: boolean; restoredStoredAutoSave: boolean } => {
  // Older builds keyed pending cloud handoffs without a workspace. Adopt them
  // before reading this workspace's slot so a pending load survives the trip.
  migrateLegacyCloudSessionStorage({ userId, workspaceId });
  if (restoreCloudSession({ dispatch, addToast, onCloudCycleLoaded: currentSession.onCloudCycleLoaded, userId, workspaceId })) {
    return { restored: true, restoredStoredAutoSave: false };
  }
  const restoredStoredAutoSave = restoreLocalSession({ dispatch, addToast, currentSession, userId, workspaceId });
  return { restored: restoredStoredAutoSave, restoredStoredAutoSave };
};

/**
 * Loads the other tab's saved version of this scope into the editor after a
 * cross-tab conflict. Returns false, and keeps the conflict, when that version
 * cannot be read.
 */
export const reloadAutoSaveFromOtherTab = ({
  dispatch,
  addToast,
  userId,
  workspaceId = DEFAULT_FORECAST_WORKSPACE,
}: {
  dispatch: ShortcutDispatch;
  addToast: AddToastFn;
  userId?: string | null;
  workspaceId?: ForecastWorkspaceId;
}): boolean => {
  const storageKey = getAutoSaveStorageKey(userId, workspaceId);
  const data = parseStoredForecastPayload(localStorage.getItem(storageKey), workspaceId);
  if (!data) {
    addToast("The other tab's version could not be loaded.", 'error');
    return false;
  }
  // Replace this tab's drafts too: the notice says loading replaces this tab's unsaved edits.
  restoreStoredForecastPayload(data, dispatch);
  // The restore is not a user edit: the debounce must not write it back and bounce the conflict (issue #2334).
  markAutoSaveLoadedFromOtherTab(userId, workspaceId);
  resolveAutoSaveConflict(storageKey);
  addToast("Loaded the other tab's version.", 'success');
  return true;
};

export const buildRestoreKey = (
  userId?: string | null,
  workspaceId: ForecastWorkspaceId = DEFAULT_FORECAST_WORKSPACE,
): string => workspaceId === DEFAULT_FORECAST_WORKSPACE
  ? userId || 'anonymous'
  : `${userId || 'anonymous'}:${workspaceId}`;

/** Restores the pending cloud or local session once per signed-in storage scope. */
export const useSessionRestore = (
  dispatch: ShortcutDispatch,
  addToast: AddToastFn,
  currentSession: {
    forecastCycle: ReturnType<typeof selectForecastCycle>;
    discussionDraftsByScope: RootState['forecast']['discussionDraftsByScope'];
    currentMapView: RootState['forecast']['currentMapView'];
    workflowMetadata: RootState['forecast']['workflowMetadata'];
    onCloudCycleLoaded?: (cloudCycle: { id: string; label: string }) => void;
  },
  userId?: string | null,
  workspaceId: ForecastWorkspaceId = DEFAULT_FORECAST_WORKSPACE,
) => {
  const onCloudCycleLoadedRef = useRef(currentSession.onCloudCycleLoaded);
  const forecastCycleRef = useRef(currentSession.forecastCycle);
  const initialDraftsRef = useRef(currentSession.discussionDraftsByScope);
  const currentMapViewRef = useRef(currentSession.currentMapView);
  const workflowMetadataRef = useRef(currentSession.workflowMetadata);
  const previousUserIdRef = useRef(userId);
  const appliedRestoreKeyRef = useRef<string | null>(null);
  const [restoreComplete, setRestoreComplete] = useState(false);
  const [restoredSession, setRestoredSession] = useState(false);
  const [restoreAttempted, setRestoreAttempted] = useState(false);

  useEffect(() => {
    onCloudCycleLoadedRef.current = currentSession.onCloudCycleLoaded;
    forecastCycleRef.current = currentSession.forecastCycle;
    currentMapViewRef.current = currentSession.currentMapView;
    workflowMetadataRef.current = currentSession.workflowMetadata;
  }, [currentSession.currentMapView, currentSession.forecastCycle, currentSession.onCloudCycleLoaded, currentSession.workflowMetadata]);

  useEffect(() => {
    try {
      const liveSession = previousUserIdRef.current == null && userId
        ? serializeForecastWorkspace(workspaceId, forecastCycleRef.current, currentMapViewRef.current, workflowMetadataRef.current)
        : undefined;
      migrateWorkspaceAutoSaves(userId, liveSession, workspaceId);
      previousUserIdRef.current = userId;
      const restoreKey = buildRestoreKey(userId, workspaceId);
      if (appliedRestoreKeyRef.current === restoreKey) {
        setRestoreAttempted(true);
        return;
      }
      appliedRestoreKeyRef.current = restoreKey;
      const restore = restoreAvailableSession(dispatch, addToast, {
        forecastCycle: forecastCycleRef.current,
        discussionDraftsByScope: initialDraftsRef.current,
        onCloudCycleLoaded: onCloudCycleLoadedRef.current,
      }, userId, workspaceId);
      setRestoredSession(restore.restored);
      // Only a loaded stored autosave makes this tab's editor match the other tab's save. A skipped
      // restore keeps the conflict open, so this tab cannot overwrite that save.
      if (restore.restoredStoredAutoSave) {
        // The restore is not a user edit: the debounce must not write it back and bounce the conflict.
        markAutoSaveLoadedFromOtherTab(userId, workspaceId);
        resolveAutoSaveConflict(getAutoSaveStorageKey(userId, workspaceId));
      }
      markAutoSaveRestored(userId, workspaceId);
    } catch {
      setRestoredSession(false);
    } finally {
      setRestoreAttempted(true);
    }
  }, [addToast, dispatch, userId, workspaceId]);

  useEffect(() => {
    if (restoreAttempted) setRestoreComplete(true);
  }, [restoreAttempted]);

  return { restoreComplete, restoredSession };
};

export const useUnsavedChangesWarning = (isSaved: boolean) => {
  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!isSaved) {
        const message = 'You have unsaved changes. Are you sure you want to leave?';
        event.returnValue = message;
        return message;
      }
      return undefined;
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isSaved]);
};

interface RolloverStorageSnapshot {
  today: string;
  workspaceId: ForecastWorkspaceId;
  scopedLastActiveKey: string;
  scopedPromptedKey: string;
  scopedLastActiveDay: string | null;
  legacyLastActiveDay: string | null;
  legacyPromptedDay: string | null;
  lastActiveDay: string | null;
  alreadyPromptedToday: boolean;
  existingPendingPrompt: DayRolloverPromptState | null;
  legacyPendingPrompt: DayRolloverPromptState | null;
}

const readRolloverStorageSnapshot = (
  userId: string | null | undefined,
  workspaceId: ForecastWorkspaceId,
  today: string,
): RolloverStorageSnapshot => {
  const scopedLastActiveKey = getRolloverStorageKey(DAY_ROLLOVER_LAST_ACTIVE_KEY, userId, workspaceId);
  const scopedPromptedKey = getRolloverStorageKey(DAY_ROLLOVER_PROMPTED_KEY, userId, workspaceId);
  // Legacy keys never named a workspace, so only the default workspace reads them.
  const legacyLastActiveDay = readLegacyRolloverDayValue(DAY_ROLLOVER_LAST_ACTIVE_KEY, userId, workspaceId);
  const legacyPromptedDay = readLegacyRolloverDayValue(DAY_ROLLOVER_PROMPTED_KEY, userId, workspaceId);
  const scopedLastActiveDay = readStoredDayValue(scopedLastActiveKey);
  const promptedDay = readStoredDayValue(scopedPromptedKey) ?? legacyPromptedDay;

  return {
    today,
    workspaceId,
    scopedLastActiveKey,
    scopedPromptedKey,
    scopedLastActiveDay,
    legacyLastActiveDay,
    legacyPromptedDay,
    lastActiveDay: scopedLastActiveDay ?? legacyLastActiveDay,
    alreadyPromptedToday: promptedDay === today,
    existingPendingPrompt: readStoredRolloverPrompt(userId, workspaceId),
    legacyPendingPrompt: readLegacyRolloverPrompt(userId, workspaceId),
  };
};

const deriveLegacyRolloverPrompt = ({ today, legacyLastActiveDay, legacyPromptedDay, legacyPendingPrompt, existingPendingPrompt }: RolloverStorageSnapshot): DayRolloverPromptState | null => {
  if (existingPendingPrompt) return existingPendingPrompt;
  if (legacyPendingPrompt) return legacyPendingPrompt;
  if (legacyPromptedDay !== today) return null;
  if (!legacyLastActiveDay) return null;
  if (legacyLastActiveDay === today) return null;
  return { previousDay: legacyLastActiveDay, currentDay: today };
};

const migrateLegacyRolloverStorage = (
  userId: string | null | undefined,
  snapshot: RolloverStorageSnapshot,
  pendingPrompt: DayRolloverPromptState | null,
): void => {
  // Copy-only migration: legacy keys stay in place so an older tab still reading them
  // keeps its value, and a failed write can never destroy the only copy.
  if (snapshot.legacyLastActiveDay !== null && snapshot.scopedLastActiveDay === null) {
    writeStoredDayValue(snapshot.scopedLastActiveKey, snapshot.legacyLastActiveDay);
  }
  if (snapshot.legacyPromptedDay !== null && readStoredDayValue(snapshot.scopedPromptedKey) === null) {
    writeStoredDayValue(snapshot.scopedPromptedKey, snapshot.legacyPromptedDay);
  }
  if (pendingPrompt && !snapshot.existingPendingPrompt) {
    writeStoredRolloverPrompt(pendingPrompt, userId, snapshot.workspaceId);
  }
};

const getDayRolloverSnapshot = (userId: string | null | undefined, workspaceId: ForecastWorkspaceId) => {
  const snapshot = readRolloverStorageSnapshot(userId, workspaceId, getLocalCalendarDate());
  const pendingPrompt = deriveLegacyRolloverPrompt(snapshot);
  migrateLegacyRolloverStorage(userId, snapshot, pendingPrompt);
  return {
    today: snapshot.today,
    lastActiveDay: snapshot.lastActiveDay,
    alreadyPromptedToday: snapshot.alreadyPromptedToday,
    pendingPrompt,
  };
};

export const shouldSkipDayRolloverPrompt = ({ restoreComplete, lastActiveDay, today, alreadyPromptedToday, promptOpen, hasUnsavedWork }: {
  restoreComplete: boolean;
  lastActiveDay: string | null;
  today: string;
  alreadyPromptedToday: boolean;
  promptOpen: boolean;
  hasUnsavedWork: boolean;
}) => !restoreComplete || !lastActiveDay || lastActiveDay === today || alreadyPromptedToday || promptOpen || !hasUnsavedWork;

interface PendingPromptForTodayInput {
  restoreComplete: boolean;
  promptOpen: boolean;
  pendingPrompt?: DayRolloverPromptState | null;
  today: string;
}

const getPendingPromptForToday = ({ restoreComplete, promptOpen, pendingPrompt, today }: PendingPromptForTodayInput): DayRolloverPromptState | null => {
  if (!restoreComplete) return null;
  if (promptOpen) return null;
  if (!pendingPrompt) return null;
  if (pendingPrompt.currentDay !== today) return null;
  return pendingPrompt;
};

export const getDayRolloverPromptState = ({ restoreComplete, lastActiveDay, today, alreadyPromptedToday, promptOpen, forecastCycle, isSaved, pendingPrompt }: {
  restoreComplete: boolean;
  lastActiveDay: string | null;
  today: string;
  alreadyPromptedToday: boolean;
  promptOpen: boolean;
  forecastCycle: ReturnType<typeof selectForecastCycle>;
  isSaved: boolean;
  pendingPrompt?: DayRolloverPromptState | null;
}): DayRolloverPromptState | null => {
  const existingPrompt = getPendingPromptForToday({ restoreComplete, promptOpen, pendingPrompt, today });
  if (existingPrompt) return existingPrompt;
  const hasUnsavedWork = hasUnsavedRolloverCandidateSession(forecastCycle, isSaved);
  const shouldSkipPrompt = shouldSkipDayRolloverPrompt({ restoreComplete, lastActiveDay, today, alreadyPromptedToday, promptOpen, hasUnsavedWork });
  if (shouldSkipPrompt) return null;
  return { previousDay: lastActiveDay as string, currentDay: today };
};

export const runDayRolloverSaveAction = ({ forecastCycle, isSaved, dispatch }: { forecastCycle: ReturnType<typeof selectForecastCycle>; isSaved: boolean; dispatch: ShortcutDispatch }): boolean => {
  const didSaveSession = hasUnsavedRolloverCandidateSession(forecastCycle, isSaved);
  if (didSaveSession) dispatch(saveCurrentCycle({ label: buildRolloverSaveLabel(forecastCycle.cycleDate) }));
  dispatch(resetForecasts());
  return didSaveSession;
};

export const runDayRolloverDownloadAction = ({ forecastCycle, mapView, dispatch, clearCurrent, workspaceId = DEFAULT_FORECAST_WORKSPACE }: { forecastCycle: ReturnType<typeof selectForecastCycle>; mapView: RootState['forecast']['currentMapView']; dispatch: ShortcutDispatch; clearCurrent?: UseCloudCyclesResult['clearCurrent']; workspaceId?: ForecastWorkspaceId }): boolean => {
  try {
    downloadWorkspaceForecastJson(workspaceId, forecastCycle, mapView);
    clearCurrent?.();
    dispatch(resetForecasts());
    return true;
  } catch {
    return false;
  }
};

export const runDayRolloverCloudSaveAction = async ({ forecastCycle, currentMapView, saveCycle, clearCurrent, dispatch, workspaceId }: { forecastCycle: ReturnType<typeof selectForecastCycle>; currentMapView: RootState['forecast']['currentMapView']; saveCycle: UseCloudCyclesResult['saveCycle']; clearCurrent: UseCloudCyclesResult['clearCurrent']; dispatch: ShortcutDispatch; workspaceId: ForecastWorkspaceId }): Promise<boolean> => {
  try {
    const success = await saveCycle(buildRolloverSaveLabel(forecastCycle.cycleDate), forecastCycle.cycleDate, countForecastMetrics(forecastCycle), serializeForecastWorkspace(workspaceId, forecastCycle, currentMapView), undefined, { saveAsNew: true, workspaceId });
    if (!success) return false;
    clearCurrent();
    dispatch(resetForecasts());
    return true;
  } catch {
    return false;
  }
};

interface DayRolloverPromptArgs {
  restoreComplete: boolean;
  restoredSession: boolean;
  dispatch: ShortcutDispatch;
  addToast: AddToastFn;
  forecastCycle: ReturnType<typeof selectForecastCycle>;
  currentMapView: RootState['forecast']['currentMapView'];
  isSaved: boolean;
  userId?: string;
  canSaveToCloud: boolean;
  saveCycle: UseCloudCyclesResult['saveCycle'];
  clearCurrent: UseCloudCyclesResult['clearCurrent'];
  workspaceId: ForecastWorkspaceId;
}

type PromptStateSetter = (value: DayRolloverPromptState | null) => void;
type ActionErrorSetter = (value: string | null) => void;
type BusyStateSetter = (value: boolean) => void;

interface DayRolloverRuntimeRefs {
  forecastCycleRef: React.MutableRefObject<ReturnType<typeof selectForecastCycle>>;
  isSavedRef: React.MutableRefObject<boolean>;
  restoredSessionRef: React.MutableRefObject<boolean>;
  promptStateRef: React.MutableRefObject<DayRolloverPromptState | null>;
}

const useDayRolloverRuntimeRefs = ({ forecastCycle, isSaved, restoredSession, promptState, userId, workspaceId, setPromptState, setActionError }: {
  forecastCycle: ReturnType<typeof selectForecastCycle>;
  isSaved: boolean;
  restoredSession: boolean;
  promptState: DayRolloverPromptState | null;
  userId?: string;
  workspaceId: ForecastWorkspaceId;
  setPromptState: PromptStateSetter;
  setActionError: ActionErrorSetter;
}): DayRolloverRuntimeRefs => {
  const forecastCycleRef = useRef(forecastCycle);
  const isSavedRef = useRef(isSaved);
  const restoredSessionRef = useRef(restoredSession);
  const promptStateRef = useRef(promptState);
  const previousUserIdRef = useRef(userId);
  const previousWorkspaceIdRef = useRef(workspaceId);

  useEffect(() => {
    if (previousUserIdRef.current === userId && previousWorkspaceIdRef.current === workspaceId) return;
    previousUserIdRef.current = userId;
    previousWorkspaceIdRef.current = workspaceId;
    setPromptState(null);
    setActionError(null);
  }, [setActionError, setPromptState, userId, workspaceId]);

  useEffect(() => {
    forecastCycleRef.current = forecastCycle;
    isSavedRef.current = isSaved;
    restoredSessionRef.current = restoredSession;
    promptStateRef.current = promptState;
  }, [forecastCycle, isSaved, promptState, restoredSession]);

  return { forecastCycleRef, isSavedRef, restoredSessionRef, promptStateRef };
};

const persistDetectedRolloverPrompt = (userId: string | undefined, workspaceId: ForecastWorkspaceId, today: string, nextPromptState: DayRolloverPromptState): void => {
  writeStoredDayValue(getRolloverStorageKey(DAY_ROLLOVER_PROMPTED_KEY, userId, workspaceId), today);
  writeStoredDayValue(getRolloverStorageKey(DAY_ROLLOVER_LAST_ACTIVE_KEY, userId, workspaceId), today);
  writeStoredRolloverPrompt(nextPromptState, userId, workspaceId);
};

const useDayRolloverDetection = ({ restoreComplete, userId, workspaceId, runtimeRefs, setPromptState, setActionError }: {
  restoreComplete: boolean;
  userId?: string;
  workspaceId: ForecastWorkspaceId;
  runtimeRefs: DayRolloverRuntimeRefs;
  setPromptState: PromptStateSetter;
  setActionError: ActionErrorSetter;
}): void => {
  const { forecastCycleRef, isSavedRef, restoredSessionRef, promptStateRef } = runtimeRefs;

  const detectDayRollover = useCallback(() => {
    const { today, lastActiveDay, alreadyPromptedToday, pendingPrompt } = getDayRolloverSnapshot(userId, workspaceId);
    const nextPromptState = getDayRolloverPromptState({ restoreComplete, lastActiveDay, today, alreadyPromptedToday, pendingPrompt, promptOpen: Boolean(promptStateRef.current), forecastCycle: forecastCycleRef.current, isSaved: isSavedRef.current && !restoredSessionRef.current });
    if (!nextPromptState) {
      if (restoreComplete) writeStoredDayValue(getRolloverStorageKey(DAY_ROLLOVER_LAST_ACTIVE_KEY, userId, workspaceId), today);
      return;
    }
    persistDetectedRolloverPrompt(userId, workspaceId, today, nextPromptState);
    setActionError(null);
    setPromptState(nextPromptState);
  }, [forecastCycleRef, isSavedRef, promptStateRef, restoreComplete, restoredSessionRef, setActionError, setPromptState, userId, workspaceId]);

  useEffect(() => {
    detectDayRollover();
    const handleVisibilityChange = () => { if (!document.hidden) detectDayRollover(); };
    const intervalId = window.setInterval(detectDayRollover, DAY_ROLLOVER_CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => { window.clearInterval(intervalId); document.removeEventListener('visibilitychange', handleVisibilityChange); };
  }, [detectDayRollover]);
};

const useDayRolloverActions = ({ addToast, clearCurrent, completeRollover, currentMapView, dispatch, forecastCycle, setActionError, setIsBusy, saveCycle, workspaceId }: Pick<DayRolloverPromptArgs, 'addToast' | 'clearCurrent' | 'currentMapView' | 'dispatch' | 'forecastCycle' | 'saveCycle' | 'workspaceId'> & {
  completeRollover: () => void;
  setActionError: ActionErrorSetter;
  setIsBusy: BusyStateSetter;
}) => {
  const handleKeepCurrentSession = useCallback(() => completeRollover(), [completeRollover]);
  const handleDownloadAndStartNewDay = useCallback(() => {
    if (!runDayRolloverDownloadAction({ forecastCycle, mapView: currentMapView, dispatch, clearCurrent, workspaceId })) {
      setActionError('Unable to download this session. Your current forecast is still open.');
      return;
    }
    addToast('Forecast downloaded and a new day started.', 'success');
    completeRollover();
  }, [addToast, clearCurrent, completeRollover, currentMapView, dispatch, forecastCycle, setActionError, workspaceId]);
  const handleSaveToCloudAndStartNewDay = useCallback(async () => {
    setIsBusy(true);
    setActionError(null);
    try {
      const success = await runDayRolloverCloudSaveAction({ forecastCycle, currentMapView, saveCycle, clearCurrent, dispatch, workspaceId });
      if (!success) {
        setActionError('Unable to save this session to the cloud. Your current forecast is still open.');
        return;
      }
      addToast('Session saved to the cloud and a new day started.', 'success');
      completeRollover();
    } finally {
      setIsBusy(false);
    }
  }, [addToast, clearCurrent, completeRollover, currentMapView, dispatch, forecastCycle, saveCycle, setActionError, setIsBusy, workspaceId]);
  const handleReplaceWithoutSaving = useCallback(() => {
    clearCurrent();
    dispatch(resetForecasts());
    addToast('Previous session replaced and a new forecast started.', 'success');
    completeRollover();
  }, [addToast, clearCurrent, completeRollover, dispatch]);

  return { handleKeepCurrentSession, handleDownloadAndStartNewDay, handleSaveToCloudAndStartNewDay, handleReplaceWithoutSaving };
};

/** Owns day-rollover detection and the save/download/replace actions for the page. */
export const useDayRolloverPrompt = ({ restoreComplete, restoredSession, dispatch, addToast, forecastCycle, currentMapView, isSaved, userId, canSaveToCloud, saveCycle, clearCurrent, workspaceId }: DayRolloverPromptArgs) => {
  const [promptState, setPromptState] = useState<DayRolloverPromptState | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const runtimeRefs = useDayRolloverRuntimeRefs({ forecastCycle, isSaved, restoredSession, promptState, userId, workspaceId, setPromptState, setActionError });
  useDayRolloverDetection({ restoreComplete, userId, workspaceId, runtimeRefs, setPromptState, setActionError });

  const completeRollover = useCallback(() => {
    clearStoredRolloverPrompt(userId, workspaceId);
    setPromptState(null);
    setActionError(null);
  }, [setActionError, setPromptState, userId, workspaceId]);
  const actions = useDayRolloverActions({ addToast, clearCurrent, completeRollover, currentMapView, dispatch, forecastCycle, saveCycle, setActionError, setIsBusy, workspaceId });

  return { promptState, canSaveToCloud, isBusy, error: actionError, ...actions };
};
