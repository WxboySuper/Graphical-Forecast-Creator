/**
 * Debounced cloud synchronization for the active forecast cycle.
 *
 * The hook serializes the current Redux forecast, schedules saves only when
 * the user is allowed to sync, and exposes manual save/scheduling operations.
 * Account and cycle identity checks belong at this boundary so late work from
 * an earlier selection cannot update the current cycle's state.
 */
import { useEffect, useRef, useCallback, useMemo, useState, type MutableRefObject } from 'react';
import { useSelector } from 'react-redux';
import { RootState } from '../store';
import { serializeForecastWorkspace } from '../utils/forecastWorkspacePersistenceAdapter';
import { getForecastDataFromWorkspacePayload, isWorkspaceSaveEnvelope, type ForecastWorkspacePayload } from '../utils/forecastWorkspaceEnvelope';
import { countForecastMetrics } from '../utils/forecastMetrics';
import { useEntitlement } from '../billing/EntitlementProvider';
import type { UseCloudCyclesResult } from './useCloudCycles';
import { DEFAULT_FORECAST_WORKSPACE, type ForecastWorkspaceId } from '../config/forecastWorkspaces';

const SYNC_DEBOUNCE_MS = 5000; // 5 second debounce

/** Clears a pending cloud-sync timer when one is currently scheduled. */
const clearSyncTimeout = (syncTimeoutRef: MutableRefObject<ReturnType<typeof setTimeout> | null>) => {
  if (!syncTimeoutRef.current) {
    return;
  }

  clearTimeout(syncTimeoutRef.current);
  syncTimeoutRef.current = null;
};

/** Builds the current sync hash from all persisted forecast state, excluding volatile timestamp fields. */
const buildCloudSyncHash = (serializedPayload: ForecastWorkspacePayload | null) => {
  if (!serializedPayload) return '';
  const inner = getForecastDataFromWorkspacePayload(serializedPayload);
  return JSON.stringify({
    workspaceId: isWorkspaceSaveEnvelope(serializedPayload) ? serializedPayload.workspaceId : null,
    forecastCycle: inner.forecastCycle,
    mapView: inner.mapView,
    cycleMetadata: inner.cycleMetadata,
  });
};

/** Returns true when the current forecast state has not changed since the last successful sync. */
const isCurrentStateSynced = (lastSyncedHash: string | null, currentHash: string): boolean =>
  lastSyncedHash === currentHash;

/** Records a successful sync only when its request is still current. */
function applyCloudSyncSuccess({
  isLatestRequest,
  updateSyncState,
  setLastSyncedHash,
  currentCloud,
  currentHash,
}: {
  isLatestRequest: () => boolean;
  updateSyncState: Pick<UseCloudCyclesResult, 'updateSyncState'>['updateSyncState'];
  setLastSyncedHash: (cloudId: string, hash: string) => void;
  currentCloud: NonNullable<Pick<UseCloudCyclesResult, 'currentCloud'>['currentCloud']>;
  currentHash: string;
}): void {
  if (!isLatestRequest()) return;
  updateSyncState('saved', undefined, currentCloud.id);
  setLastSyncedHash(currentCloud.id, currentHash);
}

/** Records a failed sync only when its request is still current. */
function applyCloudSyncFailure({
  isLatestRequest,
  updateSyncState,
  currentCloud,
  message,
}: {
  isLatestRequest: () => boolean;
  updateSyncState: Pick<UseCloudCyclesResult, 'updateSyncState'>['updateSyncState'];
  currentCloud: NonNullable<Pick<UseCloudCyclesResult, 'currentCloud'>['currentCloud']>;
  message: string;
}): void {
  if (isLatestRequest()) updateSyncState('error', message, currentCloud.id);
}

/** Runs one hosted cloud save and scopes completion state to the cycle that started it. */
const syncCurrentCloudCycle = async ({
  canSync,
  currentCloud,
  saveCycle,
  updateSyncState,
  payload,
  cycleDate,
  forecastCycle,
  workflowMetadata,
  setLastSyncedHash,
  currentHash,
  workspaceId,
  isLatestRequest,
}: {
  canSync: boolean;
  currentCloud: Pick<UseCloudCyclesResult, 'currentCloud'>['currentCloud'];
  saveCycle: Pick<UseCloudCyclesResult, 'saveCycle'>['saveCycle'];
  updateSyncState: Pick<UseCloudCyclesResult, 'updateSyncState'>['updateSyncState'];
  payload: ForecastWorkspacePayload;
  cycleDate: RootState['forecast']['forecastCycle']['cycleDate'];
  forecastCycle: RootState['forecast']['forecastCycle'];
  workflowMetadata: RootState['forecast']['workflowMetadata'];
  setLastSyncedHash: (cloudId: string, hash: string) => void;
  currentHash: string;
  workspaceId: ForecastWorkspaceId;
  isLatestRequest: () => boolean;
}) => {
  if (!canSync || !currentCloud) {
    return;
  }

  try {
    updateSyncState('saving', undefined, currentCloud.id);

    const stats = countForecastMetrics(forecastCycle);
    const success = await saveCycle(currentCloud.label, cycleDate, stats, payload, workflowMetadata, { workspaceId });

    if (!success) {
      applyCloudSyncFailure({ isLatestRequest, updateSyncState, currentCloud, message: 'Failed to sync to cloud' });
      return;
    }

    applyCloudSyncSuccess({ isLatestRequest, updateSyncState, setLastSyncedHash, currentCloud, currentHash });
  } catch (error) {
    console.error('Error syncing to cloud:', error);
    applyCloudSyncFailure({
      isLatestRequest,
      updateSyncState,
      currentCloud,
      message: error instanceof Error ? error.message : 'Unknown error',
    });
  }
};

type CloudSyncInput = Pick<UseCloudCyclesResult, 'currentCloud' | 'updateSyncState' | 'saveCycle'>;

type LastSyncedState = { cloudId: string; hash: string } | null;

/** Returns true when the selected cycle matches the last synced cycle and hash. */
const isSelectedCloudSynced = (
  currentCloud: CloudSyncInput['currentCloud'],
  lastSyncedState: LastSyncedState,
  currentHash: string,
): boolean =>
  Boolean(currentCloud && lastSyncedState?.cloudId === currentCloud.id && isCurrentStateSynced(lastSyncedState.hash, currentHash));

/** Tracks sync request generations so stale completions can be ignored after selection changes. */
function useSyncRequestGeneration(canSync: boolean, currentCloudId: string | null) {
  const syncGenerationRef = useRef(0);
  useEffect(() => {
    syncGenerationRef.current += 1;
  }, [canSync, currentCloudId]);
  return syncGenerationRef;
}

/** Defers a loaded-cycle sync marker until that cycle becomes the selected one. */
function useDeferredCloudSyncMarker({
  canSync,
  currentCloud,
  currentHash,
  setLastSyncedState,
}: {
  canSync: boolean;
  currentCloud: CloudSyncInput['currentCloud'];
  currentHash: string;
  setLastSyncedState: (state: { cloudId: string; hash: string }) => void;
}) {
  // Stores the cloud id together with the content hash captured when the marker
  // ran, so later content changes cannot be marked as synced on activation.
  const pendingSyncedCloudRef = useRef<{ cloudId: string; hash: string } | null>(null);

  const markCurrentStateSynced = useCallback((cloudId?: string) => {
    if (!canSync) return;
    if (cloudId && currentCloud?.id !== cloudId) {
      pendingSyncedCloudRef.current = { cloudId, hash: currentHash };
      return;
    }
    if (currentCloud) setLastSyncedState({ cloudId: currentCloud.id, hash: currentHash });
  }, [canSync, currentCloud, currentHash, setLastSyncedState]);

  useEffect(() => {
    const pending = pendingSyncedCloudRef.current;
    if (!canSync || !currentCloud) {
      pendingSyncedCloudRef.current = null;
      return;
    }
    if (!pending || currentCloud.id !== pending.cloudId) return;
    pendingSyncedCloudRef.current = null;
    setLastSyncedState({ cloudId: pending.cloudId, hash: pending.hash });
  }, [canSync, currentCloud, setLastSyncedState]);

  return markCurrentStateSynced;
}

/**
 * Takes the content of a just-loaded cycle as its sync baseline, so opening a
 * cycle does not save it back. The loading caller's closure is older than the
 * restored content, so the baseline is read on the first render that selects the
 * cycle. It does not depend on entitlement: edits made before Premium resolves
 * still differ from the baseline and save.
 */
function useLoadedCloudSyncMarker({
  currentCloudId,
  currentHash,
  setLastSyncedState,
}: {
  currentCloudId: string | null;
  currentHash: string;
  setLastSyncedState: (state: LastSyncedState) => void;
}) {
  // State, not a ref: each mark must run the effect even if the selection and
  // content are unchanged, or a later edit would be taken as the baseline.
  const [loadedCloudId, setLoadedCloudId] = useState<string | null>(null);

  useEffect(() => {
    if (loadedCloudId === null || currentCloudId === null) return;
    setLoadedCloudId(null);
    if (currentCloudId === loadedCloudId) setLastSyncedState({ cloudId: currentCloudId, hash: currentHash });
  }, [loadedCloudId, currentCloudId, currentHash, setLastSyncedState]);

  return setLoadedCloudId;
}

/** Combines the markers for content that was just saved and content that was just loaded. */
function useCloudSyncMarkers(input: {
  canSync: boolean;
  currentCloud: CloudSyncInput['currentCloud'];
  currentHash: string;
  setLastSyncedState: (state: LastSyncedState) => void;
}) {
  return {
    markCurrentStateSynced: useDeferredCloudSyncMarker(input),
    markLoadedCloudSynced: useLoadedCloudSyncMarker({ ...input, currentCloudId: input.currentCloud?.id ?? null }),
  };
}

/** Owns debounced cloud-sync execution and exposes explicit sync controls. */
const useCloudSyncOperations = ({
  canSync,
  currentCloud,
  saveCycle,
  updateSyncState,
  serializedPayload,
  forecastCycle,
  workflowMetadata,
  currentHash,
  workspaceId,
}: {
  canSync: boolean;
  currentCloud: CloudSyncInput['currentCloud'];
  saveCycle: CloudSyncInput['saveCycle'];
  updateSyncState: CloudSyncInput['updateSyncState'];
  serializedPayload: ForecastWorkspacePayload | null;
  forecastCycle: RootState['forecast']['forecastCycle'];
  workflowMetadata: RootState['forecast']['workflowMetadata'];
  currentHash: string;
  workspaceId: ForecastWorkspaceId;
}) => {
  const syncTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncGenerationRef = useSyncRequestGeneration(canSync, currentCloud?.id ?? null);
  const [lastSyncedState, setLastSyncedState] = useState<LastSyncedState>(null);
  const { markCurrentStateSynced, markLoadedCloudSynced } = useCloudSyncMarkers({
    canSync,
    currentCloud,
    currentHash,
    setLastSyncedState,
  });

  const performSync = useCallback(async () => {
    if (!serializedPayload) return;
    const requestGeneration = ++syncGenerationRef.current;
    await syncCurrentCloudCycle({
      canSync,
      currentCloud,
      saveCycle,
      updateSyncState,
      payload: serializedPayload,
      cycleDate: forecastCycle.cycleDate,
      forecastCycle,
      workflowMetadata,
      setLastSyncedHash: (cloudId, hash) => setLastSyncedState({ cloudId, hash }),
      currentHash,
      workspaceId,
      isLatestRequest: () => syncGenerationRef.current === requestGeneration,
    });
  }, [canSync, currentCloud, currentHash, forecastCycle, saveCycle, serializedPayload, syncGenerationRef, updateSyncState, workflowMetadata, workspaceId]);

  useCloudSyncScheduling({
    canSync,
    currentCloudId: currentCloud?.id ?? null,
    currentHash,
    lastSyncedState,
    performSync,
    syncTimeoutRef,
  });

  const syncNow = useCallback(async () => {
    clearSyncTimeout(syncTimeoutRef);
    await performSync();
  }, [performSync]);

  return {
    isSynced: isSelectedCloudSynced(currentCloud, lastSyncedState, currentHash),
    syncNow,
    markCurrentStateSynced,
    markLoadedCloudSynced,
  };
};

/** Schedules a debounced save whenever the selected cycle has unsynced state. */
function useCloudSyncScheduling({
  canSync,
  currentCloudId,
  currentHash,
  lastSyncedState,
  performSync,
  syncTimeoutRef,
}: {
  canSync: boolean;
  currentCloudId: string | null;
  currentHash: string;
  lastSyncedState: { cloudId: string; hash: string } | null;
  performSync: () => Promise<void>;
  syncTimeoutRef: MutableRefObject<ReturnType<typeof setTimeout> | null>;
}) {
  useEffect(() => {
    if (!canSync || !currentCloudId || (lastSyncedState?.cloudId === currentCloudId && isCurrentStateSynced(lastSyncedState.hash, currentHash))) {
      clearSyncTimeout(syncTimeoutRef);
      return;
    }

    clearSyncTimeout(syncTimeoutRef);
    syncTimeoutRef.current = setTimeout(() => {
      performSync().catch(() => undefined);
      syncTimeoutRef.current = null;
    }, SYNC_DEBOUNCE_MS);

    // skipcq: JS-0045 React effects intentionally return cleanup callbacks.
    return function cleanupPendingCloudSync() {
      clearSyncTimeout(syncTimeoutRef);
    };
  }, [canSync, currentCloudId, currentHash, lastSyncedState, performSync, syncTimeoutRef]);
}

/** Hook for managing automatic sync of the current forecast to cloud. */
export const useCloudSync = (
  cloud: CloudSyncInput,
  workspaceId: ForecastWorkspaceId = DEFAULT_FORECAST_WORKSPACE,
) => {
  const { premiumActive } = useEntitlement();
  const currentCloud = cloud.currentCloud;
  const forecastCycle = useSelector((state: RootState) => state.forecast.forecastCycle);
  const mapView = useSelector((state: RootState) => state.forecast.currentMapView);
  const workflowMetadata = useSelector((state: RootState) => state.forecast.workflowMetadata);
  const canSync = Boolean(currentCloud) && premiumActive;
  const serializedPayload = useMemo(
    // Serialized for any selected cycle so a loaded baseline exists before Premium resolves.
    () => currentCloud ? serializeForecastWorkspace(workspaceId, forecastCycle, mapView, workflowMetadata) : null,
    [currentCloud, forecastCycle, mapView, workflowMetadata, workspaceId]
  );
  const currentHash = useMemo(() => buildCloudSyncHash(serializedPayload), [serializedPayload]);
  const operations = useCloudSyncOperations({
    canSync,
    currentCloud,
    saveCycle: cloud.saveCycle,
    updateSyncState: cloud.updateSyncState,
    serializedPayload,
    forecastCycle,
    workflowMetadata,
    currentHash,
    workspaceId,
  });

  return { ...operations, currentCloud };
};
