/**
 * Cloud-cycle persistence and selection state for the forecast workspace.
 *
 * This hook owns the current cycle reference, list subscription, save/load/
 * rename/delete commands, and their user-visible sync status. It keeps hosted
 * service calls behind the cloud-cycle service and leaves forecast mutations
 * to the page/store consumers.
 */
import { useEffect, useLayoutEffect, useState, useCallback, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { useEntitlement } from '../billing/EntitlementProvider';
import { CloudCycleMetadata, CloudCycleContext, CloudOperationResult, CloudSyncState } from '../types/cloudCycles';
import {
  saveCloudCycle,
  loadCloudCycle,
  deleteCloudCycle,
  renameCloudCycle,
  listCloudCycles,
  subscribeToCloudCycles,
} from '../lib/cloudCyclesService';
import { GFCForecastSaveData } from '../types/outlooks';
import type { CycleMetadata } from '../types/workflow';
import { SavedCycleStats } from '../store/forecastSlice';
import { queueProductMetric } from '../utils/productMetrics';
import { getForecastDataFromWorkspacePayload, isRecord, isWorkspaceSaveEnvelope, type CloudCyclePayload } from '../utils/forecastWorkspaceEnvelope';
import { isWinterWorkspaceSave } from '../utils/forecastWorkspacePersistence';
import { readLocalTestAccount } from '../lib/localTestAccount';
import { trackEvent } from '../lib/telemetry';
import { DEFAULT_FORECAST_WORKSPACE, type ForecastWorkspaceId } from '../config/forecastWorkspaces';
import { writeOpenCloudCopy } from '../utils/cloudSessionStorage';

export interface UseCloudCyclesResult {
  cycles: CloudCycleMetadata[];
  currentCloud: CloudCycleContext | null;
  loading: boolean;
  error: string | null;
  /**
   * Saves the requested snapshot. Current-cycle failures resolve false and update
   * sync state; a stale failed save rejects with its original Error so explicit
   * callers can surface the failure without assigning it to the new selection.
   */
  saveCycle: (
    label: string,
    cycleDate: string,
    stats: SavedCycleStats,
    payload: CloudCyclePayload,
    workflowMetadata?: CycleMetadata,
    options?: { saveAsNew?: boolean; workspaceId?: ForecastWorkspaceId },
  ) => Promise<boolean>;
  /**
   * Loads one cycle's payload. Winter copies are refused unless the caller passes
   * `allowWinter`, which only the Cloud Library does: Severe consumers such as
   * Monitor and the Grade picker read a Severe forecast from the payload.
   */
  loadCycle: (cycleId: string, options?: { allowWinter?: boolean }) => Promise<CloudCyclePayload | null>;
  deleteCycle: (cycleId: string) => Promise<boolean>;
  renameCycle: (cycleId: string, newLabel: string) => Promise<boolean>;
  markAsCurrent: (cycleId: string, label: string) => void;
  clearCurrent: () => void;
  refreshCycles: () => Promise<void>;
  updateSyncState: (state: CloudSyncState, error?: string, cycleId?: string) => void;
}

interface CloudAccessContext {
  userId?: string;
  canWrite: boolean;
  localFixtureActive: boolean;
}

interface CloudStateContext {
  cycles: CloudCycleMetadata[];
  currentCloudRef: MutableRefObject<CloudCycleContext | null>;
  currentUserIdRef: MutableRefObject<string | undefined>;
  saveQueueRef: MutableRefObject<Promise<void>>;
  loadRequestRef: MutableRefObject<number>;
  setCurrentCloud: Dispatch<SetStateAction<CloudCycleContext | null>>;
  setCycles: Dispatch<SetStateAction<CloudCycleMetadata[]>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  updateSyncState: (state: CloudSyncState, error?: string, cycleId?: string) => void;
}

/** Serializes cloud writes so an older payload cannot finish after a newer one. */
export function enqueueCloudSave<T>(
  saveQueueRef: MutableRefObject<Promise<void>>,
  save: () => Promise<T>,
): Promise<T> {
  const saveRequest = saveQueueRef.current.then(save);
  saveQueueRef.current = saveRequest.then(() => undefined, () => undefined);
  return saveRequest;
}

/** Returns the shared error message for cloud write actions when the user cannot save. */
function getCloudWriteBlockedMessage({ userId, canWrite, localFixtureActive }: CloudAccessContext): string {
  if (localFixtureActive) {
    return 'Cloud cycles are unavailable for local test accounts';
  }
  if (!userId) {
    return 'Not signed in';
  }

  return canWrite ? 'Action not allowed' : 'Premium subscription required to save cloud cycles';
}

/** Returns whether a hosted cloud mutation is allowed for the current access context. */
function isCloudMutationAllowed({ userId, canWrite, localFixtureActive }: CloudAccessContext): boolean {
  return Boolean(userId && canWrite && !localFixtureActive);
}

/** Returns true when the requested sync state already matches the current cloud context. */
function hasMatchingSyncState({
  currentCloud,
  state,
  syncError,
}: {
  currentCloud: CloudCycleContext;
  state: CloudSyncState;
  syncError?: string;
}): boolean {
  return currentCloud.syncState === state && currentCloud.lastSyncError === syncError;
}

/** Updates the current cloud context when a sync state change actually changed something. */
function applySyncStateUpdate({
  setCurrentCloud,
  state,
  syncError,
  cycleId,
}: {
  setCurrentCloud: Dispatch<SetStateAction<CloudCycleContext | null>>;
  state: CloudSyncState;
  syncError?: string;
  cycleId?: string;
}): void {
  setCurrentCloud((prev) => {
    if (!prev) {
      return null;
    }

    if (cycleId && prev.id !== cycleId) {
      return prev;
    }

    if (hasMatchingSyncState({ currentCloud: prev, state, syncError })) {
      return prev;
    }

    return {
      ...prev,
      syncState: state,
      lastSyncError: syncError,
    };
  });
}

/** Creates the current-cloud context stored for the active forecast session. */
function createCurrentCloudContext({
  id,
  label,
  syncState,
}: {
  id: string;
  label: string;
  syncState: CloudSyncState;
}): CloudCycleContext {
  return { id, label, syncState };
}

/** Returns true when the requested cycle is already the active idle cloud selection. */
function isMatchingIdleSelection({
  currentCloud,
  cycleId,
  label,
}: {
  currentCloud: CloudCycleContext;
  cycleId: string;
  label: string;
}): boolean {
  return currentCloud.id === cycleId
    && currentCloud.label === label
    && currentCloud.syncState === 'idle'
    && !currentCloud.lastSyncError;
}

/** Updates the current cloud context when one cloud cycle is loaded. */
function syncLoadedCloudSelection({
  cycles,
  cycleId,
  setCurrentCloud,
}: {
  cycles: CloudCycleMetadata[];
  cycleId: string;
  setCurrentCloud: Dispatch<SetStateAction<CloudCycleContext | null>>;
}): void {
  const cycle = cycles.find((item) => item.id === cycleId);
  if (!cycle) {
    return;
  }

  setCurrentCloud(createCurrentCloudContext({ id: cycleId, label: cycle.label, syncState: 'saved' }));
}

/** Updates the current cloud label after a successful rename when the renamed cycle is active. */
function syncRenamedCloudSelection({
  currentCloudRef,
  setCurrentCloud,
  cycleId,
  newLabel,
}: {
  currentCloudRef: MutableRefObject<CloudCycleContext | null>;
  setCurrentCloud: Dispatch<SetStateAction<CloudCycleContext | null>>;
  cycleId: string;
  newLabel: string;
}): void {
  if (currentCloudRef.current?.id !== cycleId || currentCloudRef.current.label === newLabel) {
    return;
  }

  setCurrentCloud({ ...currentCloudRef.current, label: newLabel });
}

/** Clears the current cloud selection after a delete when the deleted cycle was active. */
function clearDeletedCloudSelection({
  currentCloudRef,
  setCurrentCloud,
  cycleId,
}: {
  currentCloudRef: MutableRefObject<CloudCycleContext | null>;
  setCurrentCloud: Dispatch<SetStateAction<CloudCycleContext | null>>;
  cycleId: string;
}): void {
  if (currentCloudRef.current?.id === cycleId) {
    setCurrentCloud(null);
  }
}

/** Starts the realtime hosted-cycle subscription for the signed-in user. */
function useCloudCycleSubscription({
  userId,
  setCycles,
  setLoading,
  setError,
  unsubscribeRef,
}: {
  userId?: string;
  setCycles: Dispatch<SetStateAction<CloudCycleMetadata[]>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  unsubscribeRef: MutableRefObject<(() => void) | null>;
}): void {
  useEffect(() => {
    // Local account fixtures exercise entitlement and UI access without touching
    // a developer's Firebase project or requiring seeded cloud data.
    if (readLocalTestAccount()) {
      setCycles([]);
      setLoading(false);
      setError(null);
      unsubscribeRef.current?.();
      unsubscribeRef.current = null;
      return;
    }

    if (!userId) {
      setCycles([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    let listError: string | null = null;
    unsubscribeRef.current = subscribeToCloudCycles({
      userId,
      onUpdate: (nextCycles) => {
        setCycles(nextCycles);
        setLoading(false);
        // A later good list clears the list failure, but leaves errors from save or delete alone.
        const recovered = listError;
        if (recovered) setError((current) => (current === recovered ? null : current));
        listError = null;
      },
      onError: (nextError) => {
        console.error('Cloud cycles subscribe error:', nextError);
        listError = nextError.message;
        setError(nextError.message);
        setLoading(false);
      },
    });

    // skipcq: JS-0045 React effects intentionally return cleanup callbacks.
    return function cleanupCloudCycleSubscription() {
      unsubscribeRef.current?.();
    };
  }, [userId, setCycles, setError, setLoading, unsubscribeRef]);
}

/** Shared mutation hook for guarded cloud-cycle write actions like rename and delete. */
function useCloudCycleMutation<TArgs extends unknown[]>({
  userId,
  canWrite,
  localFixtureActive,
  setError,
  action,
  onSuccess,
  blockedMessage = 'Action not allowed',
  fallbackError,
}: CloudAccessContext & Pick<CloudStateContext, 'setError'> & {
  action: (...args: TArgs) => Promise<CloudOperationResult>;
  onSuccess?: (...args: TArgs) => void;
  blockedMessage?: string;
  fallbackError: string;
}) {
  return useCallback(
    async (...args: TArgs): Promise<boolean> => {
      if (!isCloudMutationAllowed({ userId, canWrite, localFixtureActive })) {
        setError(blockedMessage);
        return Promise.resolve(false);
      }

      setError(null);
      const result = await action(...args);
      if (!result.success) {
        setError(result.error || fallbackError);
        return false;
      }

      onSuccess?.(...args);
      return true;
    },
    [action, blockedMessage, canWrite, fallbackError, localFixtureActive, onSuccess, setError, userId]
  );
}

/** Returns true when a cloud save can proceed for the current access context. */
function canSaveCloudCycle({ userId, canWrite, localFixtureActive }: CloudAccessContext): boolean {
  return Boolean(userId && canWrite && !localFixtureActive);
}

/** Handles a failed cloud save and updates the active sync state. */
function handleCloudSaveFailure<T>({
  result,
  setError,
  updateSyncState,
  cycleId,
}: {
  result: CloudOperationResult<T>;
  setError: Dispatch<SetStateAction<string | null>>;
  updateSyncState: (state: CloudSyncState, error?: string, cycleId?: string) => void;
  cycleId?: string;
}): false {
  setError(result.error || 'Failed to save cloud cycle');
  updateSyncState('error', result.error, cycleId);
  return false;
}

/** Marks an existing cloud cycle as saving without adding branching to the save callback. */
function markExistingCloudCycleSaving(
  currentCloudRef: CloudStateContext['currentCloudRef'],
  updateSyncState: CloudStateContext['updateSyncState'],
): void {
  if (currentCloudRef.current) updateSyncState('saving', undefined, currentCloudRef.current.id);
}

/** Returns whether a save may replace the selected cloud context. */
export function canApplyCloudSaveSelection(expectedCycleId: string | null, currentCycleId: string | undefined): boolean {
  return expectedCycleId === (currentCycleId ?? null);
}

/** Returns whether a save completion still belongs to the signed-in user and selection. */
export function canApplyCloudSaveResult({
  expectedCycleId,
  currentCycleId,
  expectedUserId,
  currentUserId,
}: {
  expectedCycleId: string | null;
  currentCycleId: string | undefined;
  expectedUserId: string;
  currentUserId: string | undefined;
}): boolean {
  return expectedUserId === currentUserId && canApplyCloudSaveSelection(expectedCycleId, currentCycleId);
}

/** Returns whether a load completion still belongs to the signed-in user and selection. */
function canApplyCloudLoadResult({
  requestedCycleId,
  startSelectionId,
  currentSelectionId,
  expectedUserId,
  currentUserId,
  requestId,
  latestRequestId,
}: {
  requestedCycleId: string;
  startSelectionId: string | null;
  currentSelectionId: string | null;
  expectedUserId: string;
  currentUserId: string | undefined;
  requestId: number;
  latestRequestId: number;
}): boolean {
  if (requestId !== latestRequestId) {
    return false;
  }
  if (expectedUserId !== currentUserId) {
    return false;
  }
  if (currentSelectionId !== startSelectionId && currentSelectionId !== requestedCycleId) {
    return false;
  }
  return true;
}

/** Applies a successful save with a single state update so batching cannot split selection and sync state. */
function applyCloudSaveSuccess({
  result,
  savedCycleId,
  label,
  user,
  setCurrentCloud,
  updateSyncState,
}: {
  result: CloudOperationResult<string>;
  savedCycleId?: string;
  label: string;
  user: ReturnType<typeof useAuth>['user'];
  setCurrentCloud: Dispatch<SetStateAction<CloudCycleContext | null>>;
  updateSyncState: CloudStateContext['updateSyncState'];
}): true {
  if (result.data) {
    setCurrentCloud(createCurrentCloudContext({ id: result.data, label, syncState: 'saved' }));
  } else {
    updateSyncState('saved', undefined, savedCycleId);
  }
  queueProductMetric({ event: 'cloud_cycle_saved', user });
  trackEvent('forecast_saved_cloud');
  trackEvent('premium_feature_used', 'cloud_storage');
  return true;
}

interface CloudSaveRequest {
  userId: string;
  label: string;
  cycleDate: string;
  stats: SavedCycleStats;
  payload: CloudCyclePayload;
  workflowMetadata?: CycleMetadata;
  workspaceId: ForecastWorkspaceId;
  savedCycleId?: string;
}

/** Sends one hosted save request without touching selection state. */
function requestCloudCycleSave({
  userId,
  label,
  cycleDate,
  stats,
  payload,
  workflowMetadata,
  workspaceId,
  savedCycleId,
}: CloudSaveRequest): Promise<CloudOperationResult<string>> {
  return saveCloudCycle({
    userId,
    label,
    cycleDate,
    stats,
    payload,
    workspaceId,
    workflowMetadata,
    existingId: savedCycleId,
  });
}

interface CloudSaveFreshness {
  expectedCycleId: string | null;
  currentCycleId: string | undefined;
  expectedUserId: string;
  currentUserId: string | undefined;
}

/** Returns true when a save completion no longer belongs to the current selection. */
function isStaleCloudSaveCompletion(freshness: CloudSaveFreshness): boolean {
  return !canApplyCloudSaveResult(freshness);
}

/** Reports a stale completion without touching selection-scoped state. */
function resolveStaleCloudSaveResult(result: CloudOperationResult<string>): true {
  if (!result.success) {
    throw new Error(result.error || 'Failed to save cloud cycle');
  }
  return true;
}

/** Maps a current save result to sync state for the active selection. */
function resolveCurrentCloudSaveResult({
  result,
  savedCycleId,
  label,
  user,
  setError,
  updateSyncState,
  setCurrentCloud,
}: {
  result: CloudOperationResult<string>;
  savedCycleId?: string;
  label: string;
  user: ReturnType<typeof useAuth>['user'];
  setError: Dispatch<SetStateAction<string | null>>;
  updateSyncState: CloudStateContext['updateSyncState'];
  setCurrentCloud: Dispatch<SetStateAction<CloudCycleContext | null>>;
}): boolean {
  if (!result.success) {
    return handleCloudSaveFailure({ result, setError, updateSyncState, cycleId: savedCycleId });
  }
  return applyCloudSaveSuccess({ result, savedCycleId, label, user, setCurrentCloud, updateSyncState });
}

/** Reads the current selection freshness for one save completion. */
function readCloudSaveFreshness({
  expectedCurrentCycleId,
  expectedUserId,
  currentCloudRef,
  currentUserIdRef,
}: Pick<CloudStateContext, 'currentCloudRef' | 'currentUserIdRef'> & {
  expectedCurrentCycleId: string | null;
  expectedUserId: string;
}): CloudSaveFreshness {
  return {
    expectedCycleId: expectedCurrentCycleId,
    currentCycleId: currentCloudRef.current?.id,
    expectedUserId,
    currentUserId: currentUserIdRef.current,
  };
}

/** Executes one hosted save request and maps its result to sync state. */
async function executeCloudSave({
  userId,
  label,
  cycleDate,
  stats,
  payload,
  workflowMetadata,
  workspaceId,
  savedCycleId,
  expectedCurrentCycleId,
  expectedUserId,
  setError,
  updateSyncState,
  user,
  currentCloudRef,
  currentUserIdRef,
  setCurrentCloud,
}: CloudSaveRequest & {
  expectedCurrentCycleId: string | null;
  expectedUserId: string;
  setError: Dispatch<SetStateAction<string | null>>;
  updateSyncState: CloudStateContext['updateSyncState'];
  user: ReturnType<typeof useAuth>['user'];
  currentCloudRef: CloudStateContext['currentCloudRef'];
  currentUserIdRef: CloudStateContext['currentUserIdRef'];
  setCurrentCloud: Dispatch<SetStateAction<CloudCycleContext | null>>;
}): Promise<boolean> {
  // Saves may wait behind another write. Do not start a queued request for an
  // account that signed out while it was waiting.
  if (currentUserIdRef.current !== expectedUserId) {
    return false;
  }

  const result = await requestCloudCycleSave({
    userId,
    label,
    cycleDate,
    stats,
    payload,
    workflowMetadata,
    workspaceId,
    savedCycleId,
  });
  const freshness = readCloudSaveFreshness({ expectedCurrentCycleId, expectedUserId, currentCloudRef, currentUserIdRef });
  if (isStaleCloudSaveCompletion(freshness)) {
    return resolveStaleCloudSaveResult(result);
  }
  // Record a newly created copy here, not only in component state, so a save that finishes
  // after its workspace unmounts still leaves the next save pointing at this copy.
  if (result.success && result.data) {
    writeOpenCloudCopy({ userId, workspaceId }, { id: result.data, label });
  }
  return resolveCurrentCloudSaveResult({ result, savedCycleId, label, user, setError, updateSyncState, setCurrentCloud });
}

/** Returns the save callback for hosted cloud cycles. */
function useCloudSaveCycle({
  userId,
  canWrite,
  localFixtureActive,
  user,
  currentCloudRef,
  currentUserIdRef,
  saveQueueRef,
  setCurrentCloud,
  setError,
  updateSyncState,
}: CloudAccessContext &
  Pick<CloudStateContext, 'currentCloudRef' | 'currentUserIdRef' | 'saveQueueRef' | 'setCurrentCloud' | 'setError' | 'updateSyncState'> & {
    user: ReturnType<typeof useAuth>['user'];
  }) {
  return useCallback(
    (
      label: string,
      cycleDate: string,
      stats: SavedCycleStats,
      payload: CloudCyclePayload,
      workflowMetadata?: CycleMetadata,
      options?: { saveAsNew?: boolean; workspaceId?: ForecastWorkspaceId },
    ): Promise<boolean> => {
      if (!canSaveCloudCycle({ userId, canWrite, localFixtureActive })) {
        setError(getCloudWriteBlockedMessage({ userId, canWrite, localFixtureActive }));
        return Promise.resolve(false);
      }
      const authenticatedUserId = userId as string;
      const expectedCurrentCycleId = currentCloudRef.current?.id ?? null;
      const expectedUserId = authenticatedUserId;
      const savedCycleId = options?.saveAsNew ? undefined : expectedCurrentCycleId ?? undefined;
      const workspaceId = options?.workspaceId ?? DEFAULT_FORECAST_WORKSPACE;

      setError(null);
      markExistingCloudCycleSaving(currentCloudRef, updateSyncState);

      return enqueueCloudSave(saveQueueRef, () => executeCloudSave({
        userId: authenticatedUserId,
        label,
        cycleDate,
        stats,
        payload,
        workflowMetadata,
        workspaceId,
        savedCycleId,
        expectedCurrentCycleId,
        expectedUserId,
        setError,
        updateSyncState,
        user,
        currentCloudRef,
        currentUserIdRef,
        setCurrentCloud,
      }));
    },
    [canWrite, currentCloudRef, currentUserIdRef, localFixtureActive, saveQueueRef, setCurrentCloud, setError, updateSyncState, user, userId]
  );
}

/**
 * Builds the forecast payload handed to the editor after a cloud load.
 *
 * Only the inner forecast is merged with the record's workflow metadata. An
 * enveloped record keeps its envelope so the caller can still prove which
 * workspace the forecast belongs to instead of receiving an untagged copy.
 */
export const buildLoadedCloudForecastPayload = (
  record: Pick<import('../types/cloudCycles').CloudCycle, 'payload' | 'workflowMetadata'>,
): CloudCyclePayload => {
  const stored = record.payload;
  if (isRecord(stored) && stored.workspaceId === 'mesoscale') {
    throw new Error('Cloud storage is not supported for Mesoscale forecasts.');
  }
  // Winter envelopes carry their own forecast and have no Severe data to merge.
  if (isWinterWorkspaceSave(stored)) return stored;
  const inner = getForecastDataFromWorkspacePayload(stored);
  let merged: GFCForecastSaveData;
  if (record.workflowMetadata) {
    merged = { ...inner, cycleMetadata: record.workflowMetadata };
  } else {
    const { cycleMetadata: _staleEmbedded, ...plainPayload } = inner;
    merged = { ...plainPayload, cycleMetadata: null };
  }
  return isWorkspaceSaveEnvelope(stored) ? { ...stored, forecast: merged } : merged;
};

/** Returns the sign-in error that blocks a cloud load, or null when the load may proceed. */
function getCloudLoadBlockedError({ userId, localFixtureActive }: Pick<CloudAccessContext, 'userId' | 'localFixtureActive'>): string | null {
  if (!userId) {
    return 'Not signed in';
  }
  if (localFixtureActive) {
    return 'Cloud cycles are unavailable for local test accounts';
  }
  return null;
}

/** Captures the selection and request id for one cloud load so stale completions can be ignored. */
function beginCloudLoadRequest(
  currentCloudRef: CloudStateContext['currentCloudRef'],
  loadRequestRef: CloudStateContext['loadRequestRef'],
): { startSelectionId: string | null; requestId: number } {
  const startSelectionId = currentCloudRef.current?.id ?? null;
  const requestId = loadRequestRef.current + 1;
  loadRequestRef.current = requestId;
  return { startSelectionId, requestId };
}

/** Records a failed cloud load only when the request is still applicable. */
function applyCloudLoadFailure({
  resultError,
  cycleId,
  canApply,
  setError,
  updateSyncState,
}: {
  resultError?: string;
  cycleId: string;
  canApply: boolean;
  setError: Dispatch<SetStateAction<string | null>>;
  updateSyncState: CloudStateContext['updateSyncState'];
}): null {
  if (!canApply) {
    return null;
  }
  setError(resultError || 'Failed to load cloud cycle');
  updateSyncState('error', resultError, cycleId);
  return null;
}

/** Records a successful cloud load when its completion still belongs to the current selection. */
function applyCloudLoadSuccess({
  cycles,
  cycleId,
  setCurrentCloud,
  updateSyncState,
  user,
  data,
}: Pick<CloudStateContext, 'cycles' | 'setCurrentCloud' | 'updateSyncState'> & {
  cycleId: string;
  user: ReturnType<typeof useAuth>['user'];
  data: Pick<import('../types/cloudCycles').CloudCycle, 'payload' | 'workflowMetadata'>;
}): CloudCyclePayload {
  syncLoadedCloudSelection({ cycles, cycleId, setCurrentCloud });
  queueProductMetric({ event: 'cloud_cycle_loaded', user });
  updateSyncState('saved', undefined, cycleId);
  return buildLoadedCloudForecastPayload(data);
}

const isMesoscaleCloudPayload = (payload: unknown): boolean =>
  isRecord(payload) && payload.workspaceId === 'mesoscale';

/** Resolves one finished load request into selection-scoped state updates and payload. */
function finishCloudLoadRequest({
  result,
  cycleId,
  requestedCycleId,
  startSelectionId,
  requestId,
  expectedUserId,
  cycles,
  currentCloudRef,
  currentUserIdRef,
  loadRequestRef,
  setCurrentCloud,
  setError,
  updateSyncState,
  user,
}: Pick<CloudStateContext, 'cycles' | 'currentCloudRef' | 'currentUserIdRef' | 'loadRequestRef' | 'setCurrentCloud' | 'setError' | 'updateSyncState'> & {
  result: Awaited<ReturnType<typeof loadCloudCycle>>;
  cycleId: string;
  requestedCycleId: string;
  startSelectionId: string | null;
  requestId: number;
  expectedUserId: string;
  user: ReturnType<typeof useAuth>['user'];
}): CloudCyclePayload | null {
  const canApply = canApplyCloudLoadResult({
    requestedCycleId,
    startSelectionId,
    currentSelectionId: currentCloudRef.current?.id ?? null,
    expectedUserId,
    currentUserId: currentUserIdRef.current,
    requestId,
    latestRequestId: loadRequestRef.current,
  });
  if (!result.success || !result.data) {
    return applyCloudLoadFailure({ resultError: result.error, cycleId, canApply, setError, updateSyncState });
  }
  if (!canApply) {
    return null;
  }
  if (isMesoscaleCloudPayload(result.data.payload)) {
    return applyCloudLoadFailure({
      resultError: 'Cloud storage is not supported for Mesoscale forecasts.',
      cycleId,
      canApply,
      setError,
      updateSyncState,
    });
  }
  return applyCloudLoadSuccess({ cycles, cycleId, setCurrentCloud, updateSyncState, user, data: result.data });
}

const WINTER_COPY_ERROR = 'That cloud copy belongs to the Winter workspace.';

/** True when the loaded library list already shows this cycle as a Winter copy. */
const isListedWinterCopy = (cycles: CloudCycleMetadata[], cycleId: string): boolean =>
  cycles.some((cycle) => cycle.id === cycleId && cycle.workspaceId === 'winter');

/** Turns a loaded Winter copy into a failed load, so Severe consumers never receive it. */
const refuseWinterResult = (
  result: Awaited<ReturnType<typeof loadCloudCycle>>,
): Awaited<ReturnType<typeof loadCloudCycle>> =>
  isWinterWorkspaceSave(result.data?.payload) ? { success: false, error: WINTER_COPY_ERROR } : result;

/** Returns the load callback for hosted cloud cycles. */
function useCloudLoadCycle({
  userId,
  localFixtureActive,
  user,
  cycles,
  currentCloudRef,
  currentUserIdRef,
  loadRequestRef,
  setCurrentCloud,
  setError,
  updateSyncState,
}: Pick<CloudStateContext, 'cycles' | 'currentCloudRef' | 'currentUserIdRef' | 'loadRequestRef' | 'setCurrentCloud' | 'setError' | 'updateSyncState'> &
  Pick<CloudAccessContext, 'userId' | 'localFixtureActive'> & {
    user: ReturnType<typeof useAuth>['user'];
  }) {
  return useCallback(
    async (cycleId: string, options?: { allowWinter?: boolean }): Promise<CloudCyclePayload | null> => {
      const blockedError = getCloudLoadBlockedError({ userId, localFixtureActive });
      if (blockedError) {
        setError(blockedError);
        return null;
      }
      // A listed Winter copy is refused without a request. This instance may not have the list yet,
      // so the loaded payload is checked again below.
      if (!options?.allowWinter && isListedWinterCopy(cycles, cycleId)) {
        setError(WINTER_COPY_ERROR);
        return null;
      }

      const authenticatedUserId = userId as string;
      const { startSelectionId, requestId } = beginCloudLoadRequest(currentCloudRef, loadRequestRef);

      setError(null);
      // Scope the loading flag to the requested cycle so starting a load never
      // marks a newly selected cycle as loading.
      updateSyncState('loading', undefined, cycleId);

      const result = await loadCloudCycle({ userId: authenticatedUserId, cycleId });
      return finishCloudLoadRequest({
        result: options?.allowWinter ? result : refuseWinterResult(result),
        cycleId,
        requestedCycleId: cycleId,
        startSelectionId,
        requestId,
        expectedUserId: authenticatedUserId,
        cycles,
        currentCloudRef,
        currentUserIdRef,
        loadRequestRef,
        setCurrentCloud,
        setError,
        updateSyncState,
        user,
      });
    },
    [cycles, currentCloudRef, currentUserIdRef, loadRequestRef, localFixtureActive, setCurrentCloud, setError, updateSyncState, user, userId]
  );
}

/** Returns the delete callback for hosted cloud cycles. */
function useCloudDeleteCycle({
  userId,
  localFixtureActive,
  currentCloudRef,
  setCurrentCloud,
  setCycles,
  setError,
}: Pick<CloudStateContext, 'currentCloudRef' | 'setCurrentCloud' | 'setCycles' | 'setError'> & Pick<CloudAccessContext, 'userId' | 'localFixtureActive'>) {
  return useCloudCycleMutation<[string]>({
    userId,
    // Delete is not a premium write: lapsed accounts keep it, as the server and
    // Firestore rules do. Save and rename still require premium.
    canWrite: true,
    localFixtureActive,
    setError,
    fallbackError: 'Failed to delete cloud cycle',
    action: (cycleId) => {
      if (!userId) {
        return Promise.resolve({ success: false, error: 'Not signed in' });
      }

      return deleteCloudCycle({ userId, cycleId });
    },
    onSuccess: (cycleId) => {
      // Legacy deletes update the user-settings document, which the list subscription does not watch,
      // so drop the row here instead of waiting for a snapshot that never comes.
      setCycles((previous) => previous.filter((cycle) => cycle.id !== cycleId));
      clearDeletedCloudSelection({ currentCloudRef, setCurrentCloud, cycleId });
    },
  });
}

/** Returns the rename callback for hosted cloud cycles. */
function useCloudRenameCycle({
  userId,
  canWrite,
  localFixtureActive,
  currentCloudRef,
  setCurrentCloud,
  setError,
}: Pick<CloudStateContext, 'currentCloudRef' | 'setCurrentCloud' | 'setError'> & CloudAccessContext) {
  return useCloudCycleMutation<[string, string]>({
    userId,
    canWrite,
    localFixtureActive,
    setError,
    fallbackError: 'Failed to rename cloud cycle',
    action: (cycleId, newLabel) => {
      if (!userId) {
        return Promise.resolve({ success: false, error: 'Not signed in' });
      }

      return renameCloudCycle({ userId, cycleId, newLabel });
    },
    onSuccess: (cycleId, newLabel) => {
      syncRenamedCloudSelection({ currentCloudRef, setCurrentCloud, cycleId, newLabel });
    },
  });
}

/** Returns the explicit refresh callback for cloud-cycle metadata. */
function useCloudRefreshCycles({
  userId,
  localFixtureActive,
  setCycles,
  setError,
  setLoading,
}: Pick<CloudStateContext, 'setCycles' | 'setError' | 'setLoading'> & Pick<CloudAccessContext, 'userId' | 'localFixtureActive'>) {
  return useCallback(async (): Promise<void> => {
    if (!userId || localFixtureActive) {
      return;
    }

    setLoading(true);
    const result = await listCloudCycles({ userId });
    if (result.success && result.data) {
      setCycles(result.data);
    } else {
      setError(result.error || 'Failed to refresh cloud cycles');
    }
    setLoading(false);
  }, [localFixtureActive, setCycles, setError, setLoading, userId]);
}

/** Creates the hosted cloud-cycle CRUD callbacks used by the forecast and library pages. */
function useCloudCycleOperations(context: CloudAccessContext & CloudStateContext & { user: ReturnType<typeof useAuth>['user'] }) {
  const saveCycle = useCloudSaveCycle(context);
  const loadCycle = useCloudLoadCycle(context);
  const deleteCycle = useCloudDeleteCycle(context);
  const renameCycle = useCloudRenameCycle(context);
  const refreshCycles = useCloudRefreshCycles(context);

  return {
    saveCycle,
    loadCycle,
    deleteCycle,
    renameCycle,
    refreshCycles,
  };
}

/** Keeps the current-cloud ref in sync with state so callbacks can read the latest selection. */
function useCurrentCloudRef(currentCloud: CloudCycleContext | null): MutableRefObject<CloudCycleContext | null> {
  const currentCloudRef = useRef<CloudCycleContext | null>(currentCloud);

  useLayoutEffect(() => {
    currentCloudRef.current = currentCloud;
  }, [currentCloud]);

  return currentCloudRef;
}

/** Clears cloud-library state when the user signs out so stale data never leaks across sessions. */
function useResetCloudStateOnSignOut({
  userId,
  setCycles,
  setCurrentCloud,
  setError,
  currentCloudRef,
}: {
  userId?: string;
  setCycles: Dispatch<SetStateAction<CloudCycleMetadata[]>>;
  setCurrentCloud: Dispatch<SetStateAction<CloudCycleContext | null>>;
  setError: Dispatch<SetStateAction<string | null>>;
  currentCloudRef: MutableRefObject<CloudCycleContext | null>;
}) {
  useEffect(() => {
    if (userId) {
      return;
    }

    setCycles([]);
    setCurrentCloud(null);
    setError(null);
    currentCloudRef.current = null;
  }, [currentCloudRef, setCurrentCloud, setCycles, setError, userId]);
}

/** Returns the mark/clear callbacks for the currently active cloud cycle. */
function useCurrentCloudSelectionControls(
  setCurrentCloud: Dispatch<SetStateAction<CloudCycleContext | null>>,
  currentCloudRef?: MutableRefObject<CloudCycleContext | null>,
) {
  const markAsCurrent = useCallback((cycleId: string, label: string) => {
    const currentSelection = currentCloudRef?.current;
    if (currentSelection && isMatchingIdleSelection({ currentCloud: currentSelection, cycleId, label })) {
      return;
    }

    const nextValue = createCurrentCloudContext({ id: cycleId, label, syncState: 'idle' });
    if (currentCloudRef) {
      currentCloudRef.current = nextValue;
    }
    setCurrentCloud(nextValue);
  }, [currentCloudRef, setCurrentCloud]);

  const clearCurrent = useCallback(() => {
    if (currentCloudRef) {
      currentCloudRef.current = null;
    }
    setCurrentCloud(null);
  }, [currentCloudRef, setCurrentCloud]);

  return {
    markAsCurrent,
    clearCurrent,
  };
}

/**
 * Hook for managing cloud-backed cycles
 * Handles subscription, CRUD operations, and sync state
 */
export const useCloudCycles = (): UseCloudCyclesResult => {
  const { user } = useAuth();
  const { premiumActive } = useEntitlement();
  const [cycles, setCycles] = useState<CloudCycleMetadata[]>([]);
  const [currentCloud, setCurrentCloud] = useState<CloudCycleContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const unsubscribeRef = useRef<(() => void) | null>(null);
  const saveQueueRef = useRef(Promise.resolve());
  const loadRequestRef = useRef(0);
  const currentCloudRef = useCurrentCloudRef(currentCloud);
  const currentUserIdRef = useRef<string | undefined>(user?.uid);
  useLayoutEffect(() => {
    currentUserIdRef.current = user?.uid;
  }, [user?.uid]);
  const canWrite = premiumActive;
  const localFixtureActive = Boolean(readLocalTestAccount());

  useResetCloudStateOnSignOut({
    userId: user?.uid,
    setCycles,
    setCurrentCloud,
    setError,
    currentCloudRef,
  });

  const updateSyncState = useCallback((state: CloudSyncState, syncError?: string, cycleId?: string) => {
    applySyncStateUpdate({ setCurrentCloud, state, syncError, cycleId });
  }, [setCurrentCloud]);

  useCloudCycleSubscription({
    userId: user?.uid,
    setCycles,
    setLoading,
    setError,
    unsubscribeRef,
  });

  const operations = useCloudCycleOperations({
    userId: user?.uid,
    canWrite,
    localFixtureActive,
    user,
    cycles,
    currentCloudRef,
    currentUserIdRef,
    saveQueueRef,
    loadRequestRef,
    setCurrentCloud,
    setCycles,
    setError,
    setLoading,
    updateSyncState,
  });

  const { markAsCurrent, clearCurrent } = useCurrentCloudSelectionControls(setCurrentCloud, currentCloudRef);

  return {
    cycles,
    currentCloud,
    loading,
    error,
    saveCycle: operations.saveCycle,
    loadCycle: operations.loadCycle,
    deleteCycle: operations.deleteCycle,
    renameCycle: operations.renameCycle,
    markAsCurrent,
    clearCurrent,
    refreshCycles: operations.refreshCycles,
    updateSyncState,
  };
};
