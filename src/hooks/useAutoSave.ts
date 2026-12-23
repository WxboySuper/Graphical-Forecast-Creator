/**
 * Forecast auto-save hook. It watches the active cycle, serializes changes,
 * and schedules persistence through the configured local or cloud callback.
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useSelector } from 'react-redux';
import { RootState } from '../store';
import { selectForecastCycle } from '../store/forecastSlice';
import { getScopedStorageKey, getStorageScope } from '../utils/storageScope';
import { DEFAULT_FORECAST_WORKSPACE, type ForecastWorkspaceId } from '../config/forecastWorkspaces';
import { serializeForecastWorkspace, withDiscussionDrafts } from '../utils/forecastWorkspacePersistenceAdapter';
import { runExitPublishers } from '../utils/autoSaveExit';
import {
  observeAutoSaveStorage,
  rememberAutoSaveVersion,
  reopenAutoSaveConflict,
  resolveAutoSaveConflict,
  runAutoSaveKeyLocked,
  writeAutoSaveValue,
} from './autoSaveVersionGuard';
export {
  isAutoSaveConflicted,
  resolveAutoSaveConflict,
  subscribeAutoSaveConflicts,
} from './autoSaveVersionGuard';

const AUTOSAVE_DELAY = 5000; // 5 seconds debounce
const AUTO_SAVE_CLEARED_EVENT = 'gfc:autosave-cleared';
const AUTO_SAVE_RESUMED_EVENT = 'gfc:autosave-resumed';

interface AutoSaveClearedDetail {
  userId?: string | null;
  workspaceId: ForecastWorkspaceId;
}
const LOCAL_STORAGE_KEY = 'forecastData';

/** Storage keys whose saved draft is already back in the editor. */
const restoredScopes = new Set<string>();
/**
 * Storage keys whose editor state was just replaced by the other tab's saved version. The next
 * snapshot is that load, not a user edit, so the debounce must not write it back (issue #2334).
 */
const loadedFromOtherTabScopes = new Set<string>();

interface AutoSaveScope {
  userId?: string | null;
  workspaceId: ForecastWorkspaceId;
}

interface ForecastSnapshot {
  forecastCycle: ReturnType<typeof selectForecastCycle>;
  mapView: RootState['forecast']['currentMapView'];
  workflowMetadata: RootState['forecast']['workflowMetadata'];
  discussionDraftsByScope: RootState['forecast']['discussionDraftsByScope'];
  cycleGeneration: number;
}

interface PendingAutoSave extends AutoSaveScope, ForecastSnapshot {}

interface AutoSaveRefs {
  prevScopeRef: { current: AutoSaveScope };
  latestSnapshotRef: { current: ForecastSnapshot };
  lastScheduledSnapshotRef: { current: ForecastSnapshot };
  pendingAutoSaveRef: { current: PendingAutoSave | null };
  saveTimeoutRef: { current: ReturnType<typeof setTimeout> | null };
  saveGenerationRef: { current: number };
  currentScopeRef: { current: AutoSaveScope };
  isFirstRenderRef: { current: boolean };
}

interface SnapshotStorageState {
  scopedKey: string;
  anonymousKey: string;
  scopedValue: string | null;
  legacyValue: string | null;
}

interface LiveSessionReconciliation extends SnapshotStorageState {
  liveSession: unknown;
}

interface ScopeChangeFlushParams {
  userId: string | null | undefined;
  workspaceId: ForecastWorkspaceId;
  snapshot: ForecastSnapshot;
  refs: Pick<
    AutoSaveRefs,
    | 'prevScopeRef'
    | 'latestSnapshotRef'
    | 'lastScheduledSnapshotRef'
    | 'pendingAutoSaveRef'
    | 'saveTimeoutRef'
    | 'saveGenerationRef'
  >;
}

interface ScheduledAutoSaveCommit {
  generation: number;
  pending: PendingAutoSave;
  refs: Pick<AutoSaveRefs, 'saveGenerationRef' | 'pendingAutoSaveRef' | 'saveTimeoutRef'>;
}

interface ScheduledAutoSaveCleanup {
  pending: PendingAutoSave;
  effectScope: AutoSaveScope;
  refs: Pick<
    AutoSaveRefs,
    | 'pendingAutoSaveRef'
    | 'saveTimeoutRef'
    | 'currentScopeRef'
    | 'latestSnapshotRef'
    | 'lastScheduledSnapshotRef'
  >;
}

interface DebouncedAutoSaveParams {
  forecastCycle: ForecastSnapshot['forecastCycle'];
  mapView: ForecastSnapshot['mapView'];
  workflowMetadata: ForecastSnapshot['workflowMetadata'];
  discussionDraftsByScope: ForecastSnapshot['discussionDraftsByScope'];
  cycleGeneration: ForecastSnapshot['cycleGeneration'];
  userId: string | null | undefined;
  workspaceId: ForecastWorkspaceId;
  enabled: boolean;
  refs: Pick<
    AutoSaveRefs,
    | 'isFirstRenderRef'
    | 'saveGenerationRef'
    | 'saveTimeoutRef'
    | 'pendingAutoSaveRef'
    | 'currentScopeRef'
    | 'lastScheduledSnapshotRef'
    | 'latestSnapshotRef'
  >;
}

const persistAutoSave = ({ userId, workspaceId, forecastCycle, mapView, workflowMetadata, discussionDraftsByScope }: PendingAutoSave): boolean => {
  try {
    const data = withDiscussionDrafts(
      serializeForecastWorkspace(workspaceId, forecastCycle, mapView, workflowMetadata),
      discussionDraftsByScope,
    );
    return writeAutoSaveValue(getAutoSaveStorageKey(userId, workspaceId), JSON.stringify(data));
  } catch {
    // Auto-save silently fails to avoid disrupting editing.
    return false;
  }
};

/** Returns the autosave key for an account scope, or the workspace key anonymously. */
const getWorkspaceAutoSaveBaseKey = (workspaceId: ForecastWorkspaceId): string =>
  workspaceId === DEFAULT_FORECAST_WORKSPACE ? LOCAL_STORAGE_KEY : `${LOCAL_STORAGE_KEY}:${workspaceId}`;

export const getAutoSaveStorageKey = (
  userId?: string | null,
  workspaceId: ForecastWorkspaceId = DEFAULT_FORECAST_WORKSPACE,
): string => {
  const baseKey = getWorkspaceAutoSaveBaseKey(workspaceId);
  return userId ? getScopedStorageKey(baseKey, getStorageScope(userId)) : baseKey;
};

/**
 * Records that the editor holds this scope's restored draft. Until then it may still be blank, and
 * flushing it on exit would replace the draft.
 */
export const markAutoSaveRestored = (
  userId?: string | null,
  workspaceId: ForecastWorkspaceId = DEFAULT_FORECAST_WORKSPACE,
): void => {
  const key = getAutoSaveStorageKey(userId, workspaceId);
  restoredScopes.add(key);
  rememberAutoSaveVersion(key);
};

/**
 * Records that the editor now holds the other tab's saved version for this scope. The debounce
 * treats the resulting snapshot as its baseline, so accepting that version does not rewrite it.
 */
export const markAutoSaveLoadedFromOtherTab = (
  userId?: string | null,
  workspaceId: ForecastWorkspaceId = DEFAULT_FORECAST_WORKSPACE,
): void => {
  loadedFromOtherTabScopes.add(getAutoSaveStorageKey(userId, workspaceId));
};

/** Scope of a keep request, plus whether the hook managed to save this tab's version. */
interface AutoSaveResume extends AutoSaveScope {
  saved: boolean;
}

/**
 * Resumes this tab's autosave after the user keeps this tab's version and saves it now.
 * Returns false, and keeps the conflict open, when the save fails.
 */
export const keepThisTabAutoSave = (
  userId?: string | null,
  workspaceId: ForecastWorkspaceId = DEFAULT_FORECAST_WORKSPACE,
): boolean => {
  const storageKey = getAutoSaveStorageKey(userId, workspaceId);
  resolveAutoSaveConflict(storageKey);
  const resume: AutoSaveResume = { userId, workspaceId, saved: false };
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<AutoSaveResume>(AUTO_SAVE_RESUMED_EVENT, { detail: resume }));
  }
  if (!resume.saved) reopenAutoSaveConflict(storageKey);
  return resume.saved;
};

/** Clears autosave snapshots before starting a deliberately fresh forecast workflow. */
export const clearAutoSave = (
  userId?: string | null,
  workspaceId: ForecastWorkspaceId = DEFAULT_FORECAST_WORKSPACE,
): void => {
  try {
    // Starting a fresh workflow deliberately discards this tab's version, so drop any open conflict on every key first.
    const storageKey = getAutoSaveStorageKey(userId, workspaceId);
    const baseKey = getWorkspaceAutoSaveBaseKey(workspaceId);
    resolveAutoSaveConflict(storageKey);
    if (userId) resolveAutoSaveConflict(baseKey);
    const removed = writeAutoSaveValue(storageKey, null);
    if (userId) {
      writeAutoSaveValue(baseKey, null);
    }
    // A refused removal leaves the stored draft in place, so listeners must not reset as if it were gone.
    if (!removed) return;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent<AutoSaveClearedDetail>(AUTO_SAVE_CLEARED_EVENT, {
        detail: { userId, workspaceId },
      }));
    }
  } catch {
    // Ignore storage failures so starting a workflow remains usable.
  }
};

/** Returns the persisted autosave timestamp, or 0 when missing or malformed. */
export const getAutoSaveTimestamp = (storedValue: string | null): number => {
  if (!storedValue) return 0;

  try {
    const parsed = JSON.parse(storedValue) as { timestamp?: string };
    if (!parsed.timestamp) return 0;
    const timestamp = Date.parse(parsed.timestamp);
    return Number.isFinite(timestamp) ? timestamp : 0;
  } catch {
    return 0;
  }
};

/** Returns whether a stored autosave has a usable timestamp or legacy shape. */
const isValidAutoSaveCandidate = (value: string | null): value is string => {
  if (value === null) return false;
  try {
    const parsed = JSON.parse(value) as { timestamp?: unknown };
    if (parsed.timestamp === undefined) return true;
    return typeof parsed.timestamp === 'string' && Number.isFinite(Date.parse(parsed.timestamp));
  } catch {
    return false;
  }
};

/** Picks the newest autosave snapshot when multiple scoped copies exist. */
export const pickNewestAutoSaveValue = (...values: (string | null)[]): string | null => {
  const candidates = values.filter(isValidAutoSaveCandidate);
  if (candidates.length === 0) return null;

  return candidates.reduce((best, current) => (
    getAutoSaveTimestamp(current) > getAutoSaveTimestamp(best) ? current : best
  ));
};

/** Picks the autosave snapshot for restore without crossing account boundaries. */
export const selectPreferredAutoSaveValue = (
  scopedValue: string | null,
  legacyValue: string | null,
): string | null => scopedValue ?? legacyValue;

/** Promotes an anonymous snapshot into the account scope only when the account scope is empty. */
const promoteAnonymousSnapshot = ({
  scopedKey,
  anonymousKey,
  scopedValue,
  legacyValue,
}: SnapshotStorageState): void => {
  if (scopedValue !== null) return;
  if (legacyValue === null) return;
  if (!writeAutoSaveValue(scopedKey, legacyValue)) return;
  writeAutoSaveValue(anonymousKey, null);
};

/** Reconciles live editor state with scoped storage without overwriting existing account data. */
const reconcileLiveSessionSnapshot = ({
  scopedKey,
  anonymousKey,
  scopedValue,
  legacyValue,
  liveSession,
}: LiveSessionReconciliation): void => {
  if (scopedValue !== null) return;
  const liveValue = liveSession == null ? null : JSON.stringify(liveSession) ?? null;
  const preferred = pickNewestAutoSaveValue(legacyValue, liveValue);
  if (preferred !== null && !writeAutoSaveValue(scopedKey, preferred)) return;
  if (legacyValue !== null) {
    writeAutoSaveValue(anonymousKey, null);
  }
};

/** Moves an anonymous autosave into the signed-in account scope once, without overwriting account data.
 * On sign-in, reconcile live editor state with scoped storage, but never promote unscoped legacy over an
 * existing account autosave on shared browsers.
 */
const migrateWorkspaceAutoSave = (
  userId?: string | null,
  liveSession?: unknown,
  workspaceId: ForecastWorkspaceId = DEFAULT_FORECAST_WORKSPACE,
): void => {
  if (!userId) return;

  try {
    const scopedKey = getAutoSaveStorageKey(userId, workspaceId);
    const scopedValue = localStorage.getItem(scopedKey);
    const anonymousKey = getWorkspaceAutoSaveBaseKey(workspaceId);
    const legacyValue = localStorage.getItem(anonymousKey);

    if (liveSession !== undefined) {
      reconcileLiveSessionSnapshot({ scopedKey, anonymousKey, scopedValue, legacyValue, liveSession });
      return;
    }

    promoteAnonymousSnapshot({ scopedKey, anonymousKey, scopedValue, legacyValue });
  } catch {
    // Ignore storage failures so sign-in never disrupts editing.
  }
};

/**
 * Migrates the anonymous workspace snapshot into the account scope.
 * Each workspace migrates only its own anonymous key into its own account
 * scope, so a non-Severe draft is never promoted into the Severe scope.
 */
export const migrateLegacyAutoSave = (
  userId?: string | null,
  liveSession?: unknown,
  workspaceId: ForecastWorkspaceId = DEFAULT_FORECAST_WORKSPACE,
): void => {
  migrateWorkspaceAutoSave(userId, liveSession, workspaceId);
};

/** Migrates only the mounted workspace so another workspace's anonymous draft stays private. */
export const migrateWorkspaceAutoSaves = (
  userId?: string | null,
  liveSession?: unknown,
  mountedWorkspaceId: ForecastWorkspaceId = DEFAULT_FORECAST_WORKSPACE,
): void => {
  migrateWorkspaceAutoSave(userId, liveSession, mountedWorkspaceId);
};

/** Returns whether two autosave scopes resolve to the same storage destination. */
const isSameScope = (previous: AutoSaveScope, next: AutoSaveScope): boolean => {
  if (previous.userId !== next.userId) return false;
  return previous.workspaceId === next.workspaceId;
};

/** Returns whether two snapshots reference the same committed Redux objects. */
const isSameSnapshot = (previous: ForecastSnapshot, next: ForecastSnapshot): boolean => {
  if (previous.forecastCycle !== next.forecastCycle) return false;
  if (previous.mapView !== next.mapView) return false;
  if (previous.workflowMetadata !== next.workflowMetadata) return false;
  if (previous.discussionDraftsByScope !== next.discussionDraftsByScope) return false;
  return previous.cycleGeneration === next.cycleGeneration;
};

/** Combines a storage scope with a committed snapshot into a persistable edit. */
const createPendingAutoSave = (scope: AutoSaveScope, snapshot: ForecastSnapshot): PendingAutoSave => ({
  userId: scope.userId,
  workspaceId: scope.workspaceId,
  forecastCycle: snapshot.forecastCycle,
  mapView: snapshot.mapView,
  workflowMetadata: snapshot.workflowMetadata,
  discussionDraftsByScope: snapshot.discussionDraftsByScope,
  cycleGeneration: snapshot.cycleGeneration,
});

/** Returns whether a scope-change flush has nothing new to persist. */
const shouldSkipScopeFlush = (
  pending: PendingAutoSave | null,
  latest: ForecastSnapshot,
  lastScheduled: ForecastSnapshot,
): boolean => {
  // A pending value has not reached storage yet. Flush it synchronously before
  // the old effect cleanup can write against a snapshot from the new workspace.
  if (pending !== null) return false;
  return isSameSnapshot(latest, lastScheduled);
};

/**
 * Flushes a dirty edit on workspace switch. This covers both a debounced edit
 * that never ran because React batched the document change and the switch
 * into one commit, and a newer batched edit that landed on top of an older
 * pending snapshot. In the latter case the latest snapshot wins for the old
 * scope, and the stale pending timer is suppressed so its cleanup cannot
 * overwrite the newer document. This runs before AppHooks resets the
 * document for the new workspace, so latestSnapshot still holds the old
 * workspace document.
 */
const useScopeChangeFlush = ({ userId, workspaceId, snapshot, refs }: ScopeChangeFlushParams): void => {
  const {
    prevScopeRef,
    latestSnapshotRef,
    lastScheduledSnapshotRef,
    pendingAutoSaveRef,
    saveTimeoutRef,
    saveGenerationRef,
  } = refs;
  useLayoutEffect(() => {
    const prevScope = prevScopeRef.current;
    const nextScope: AutoSaveScope = { userId, workspaceId };
    prevScopeRef.current = nextScope;
    if (isSameScope(prevScope, nextScope)) return;
    const previousSnapshot = latestSnapshotRef.current;
    // A workspace reducer reset and scope change share one commit. Preserve the
    // prior committed document when its generation changes; for scope-only
    // changes, keep edits batched into the current render.
    const latest = previousSnapshot.cycleGeneration !== snapshot.cycleGeneration
      ? previousSnapshot
      : snapshot;
    if (shouldSkipScopeFlush(pendingAutoSaveRef.current, latest, lastScheduledSnapshotRef.current)) return;
    persistAutoSave(createPendingAutoSave(prevScope, latest));
    // Drop the older pending so the debounce cleanup sees a consumed pending
    // and cannot write its stale snapshot over the newer flush, regardless of
    // whether cleanup runs before or after this effect.
    if (saveTimeoutRef.current !== null) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    pendingAutoSaveRef.current = null;
    saveGenerationRef.current += 1;
    lastScheduledSnapshotRef.current = latest;
  }, [userId, workspaceId, snapshot, prevScopeRef, latestSnapshotRef, lastScheduledSnapshotRef, pendingAutoSaveRef, saveTimeoutRef, saveGenerationRef]);
};

/** Consumes the mount render so the debounce effect skips its initial run. */
const consumeFirstRender = (
  isFirstRenderRef: { current: boolean },
  lastScheduledSnapshotRef: { current: ForecastSnapshot },
  snapshot: ForecastSnapshot,
): boolean => {
  if (!isFirstRenderRef.current) return false;
  isFirstRenderRef.current = false;
  lastScheduledSnapshotRef.current = snapshot;
  return true;
};

/** Commits a scheduled debounce only when it is still the latest generation. */
const commitScheduledAutoSave = ({ generation, pending, refs }: ScheduledAutoSaveCommit): void => {
  const { saveGenerationRef, pendingAutoSaveRef, saveTimeoutRef } = refs;
  saveTimeoutRef.current = null;
  const isCurrent = () => generation === saveGenerationRef.current && pendingAutoSaveRef.current === pending;
  if (!isCurrent()) return;
  // Stay pending until the key lock is granted, so a pagehide flush can still write it synchronously.
  // Re-check on grant: a newer edit, scope change or pagehide flush may have superseded it meanwhile.
  runAutoSaveKeyLocked(getAutoSaveStorageKey(pending.userId, pending.workspaceId), () => {
    if (!isCurrent()) return;
    pendingAutoSaveRef.current = null;
    persistAutoSave(pending);
  });
};

/** Clears a scheduled debounce, flushing it when the storage scope already moved on. */
const cleanupScheduledAutoSave = ({ pending, effectScope, refs }: ScheduledAutoSaveCleanup): void => {
  const {
    pendingAutoSaveRef,
    saveTimeoutRef,
    currentScopeRef,
    latestSnapshotRef,
    lastScheduledSnapshotRef,
  } = refs;
  // A cleared timer means the debounce already fired and this pending waits on the key lock.
  const queuedOnLock = saveTimeoutRef.current === null;
  if (saveTimeoutRef.current !== null) {
    clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = null;
  }
  if (pendingAutoSaveRef.current !== pending) return;
  // A same-scope effect re-run leaves a queued write to its lock callback, which still persists it.
  // A newer edit replaces it through the generation check, and clearAutoSave cancels it.
  if (queuedOnLock && isSameScope(currentScopeRef.current, effectScope)) return;
  // Do not lose the previous workspace's last debounced edit when a
  // route switch changes the storage destination.
  if (!isSameScope(currentScopeRef.current, effectScope)) {
    const latest = latestSnapshotRef.current;
    if (!isSameSnapshot(pending, latest)) {
      // A newer edit was batched with the switch after this pending was
      // scheduled. The newer document wins for the old scope, and marking it
      // scheduled keeps a later scope-change flush from writing it twice.
      persistAutoSave(createPendingAutoSave(effectScope, latest));
      lastScheduledSnapshotRef.current = latest;
    } else {
      persistAutoSave(pending);
    }
  }
  pendingAutoSaveRef.current = null;
};

/** Flushes the latest dirty forecast snapshot before pagehide discards its debounce timer. */
const flushPendingAutoSaveOnPageHide = (refs: Pick<
  AutoSaveRefs,
  'latestSnapshotRef' | 'lastScheduledSnapshotRef' | 'pendingAutoSaveRef' | 'saveTimeoutRef' | 'saveGenerationRef'
>): void => {
  const pending = refs.pendingAutoSaveRef.current;
  if (!pending) return;
  if (!restoredScopes.has(getAutoSaveStorageKey(pending.userId, pending.workspaceId))) return;

  if (refs.saveTimeoutRef.current !== null) {
    clearTimeout(refs.saveTimeoutRef.current);
    refs.saveTimeoutRef.current = null;
  }

  const latest = refs.latestSnapshotRef.current;
  const snapshotToPersist = isSameSnapshot(pending, latest)
    ? pending
    : createPendingAutoSave(pending, latest);
  persistAutoSave(snapshotToPersist);
  refs.pendingAutoSaveRef.current = null;
  refs.saveGenerationRef.current += 1;
  refs.lastScheduledSnapshotRef.current = latest;
};

/** Cancels a pending write only when clearAutoSave removed that snapshot's storage scope. */
const cancelPendingAutoSaveOnClear = (
  detail: AutoSaveClearedDetail,
  refs: Pick<AutoSaveRefs, 'pendingAutoSaveRef' | 'saveTimeoutRef' | 'saveGenerationRef' | 'latestSnapshotRef' | 'lastScheduledSnapshotRef'>,
): void => {
  const pending = refs.pendingAutoSaveRef.current;
  if (!pending || pending.workspaceId !== detail.workspaceId) return;
  const sameAccount = (pending.userId ?? null) === (detail.userId ?? null);
  const clearRemovedAnonymousSlot = detail.userId != null && pending.userId == null;
  if (!sameAccount && !clearRemovedAnonymousSlot) return;

  if (refs.saveTimeoutRef.current !== null) {
    clearTimeout(refs.saveTimeoutRef.current);
    refs.saveTimeoutRef.current = null;
  }
  refs.pendingAutoSaveRef.current = null;
  refs.saveGenerationRef.current += 1;
  refs.lastScheduledSnapshotRef.current = refs.latestSnapshotRef.current;
};

/** Consumes a load-from-other-tab marker for this scope; returns whether it was set. */
const consumeLoadedFromOtherTab = (storageKey: string): boolean => loadedFromOtherTabScopes.delete(storageKey);

/**
 * Drops a queued write, including one waiting on the key lock, so it cannot land over the
 * editor state that replaced it. The generation bump also fails any callback already queued.
 */
const dropQueuedAutoSave = ({ pendingAutoSaveRef, saveTimeoutRef, saveGenerationRef }: Pick<
  AutoSaveRefs,
  'pendingAutoSaveRef' | 'saveTimeoutRef' | 'saveGenerationRef'
>): void => {
  if (saveTimeoutRef.current !== null) {
    clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = null;
  }
  pendingAutoSaveRef.current = null;
  saveGenerationRef.current += 1;
};

/** Debounces forecast edits into the current anonymous or account-scoped autosave. */
const useDebouncedAutoSaveEffect = ({ forecastCycle, mapView, workflowMetadata, discussionDraftsByScope, cycleGeneration, userId, workspaceId, enabled, refs }: DebouncedAutoSaveParams): void => {
  const {
    isFirstRenderRef,
    saveGenerationRef,
    saveTimeoutRef,
    pendingAutoSaveRef,
    currentScopeRef,
    lastScheduledSnapshotRef,
    latestSnapshotRef,
  } = refs;
  useEffect(() => {
    const snapshot: ForecastSnapshot = { forecastCycle, mapView, workflowMetadata, discussionDraftsByScope, cycleGeneration };
    latestSnapshotRef.current = snapshot;
    // Consume the marker on every run so a stale one cannot swallow a later real edit.
    const loadedFromOtherTab = consumeLoadedFromOtherTab(getAutoSaveStorageKey(userId, workspaceId));
    // A disabled workspace owns its save slot itself. Drop any write still queued
    // behind the key lock, and track the snapshot as scheduled so a later scope
    // change does not flush it to that slot.
    if (!enabled) {
      dropQueuedAutoSave({ pendingAutoSaveRef, saveTimeoutRef, saveGenerationRef });
      lastScheduledSnapshotRef.current = snapshot;
      return;
    }
    // The first render is a baseline, not an edit.
    const firstRender = consumeFirstRender(isFirstRenderRef, lastScheduledSnapshotRef, snapshot);
    if (firstRender) {
      lastScheduledSnapshotRef.current = snapshot;
      return;
    }
    // The other tab's loaded version is a baseline too. A write queued before the load
    // holds this tab's older edit, so it is dropped rather than written over that version.
    if (loadedFromOtherTab) {
      dropQueuedAutoSave({ pendingAutoSaveRef, saveTimeoutRef, saveGenerationRef });
      lastScheduledSnapshotRef.current = snapshot;
      return;
    }

    const effectScope: AutoSaveScope = { userId, workspaceId };
    const pendingAutoSave = createPendingAutoSave(effectScope, snapshot);
    pendingAutoSaveRef.current = pendingAutoSave;
    lastScheduledSnapshotRef.current = snapshot;
    const generation = ++saveGenerationRef.current;
    saveTimeoutRef.current = setTimeout(() => {
      commitScheduledAutoSave({ generation, pending: pendingAutoSave, refs: { saveGenerationRef, pendingAutoSaveRef, saveTimeoutRef } });
    }, AUTOSAVE_DELAY);

    // skipcq: JS-0045 React effects intentionally return cleanup callbacks.
    return function cleanupAutoSaveTimeout() {
      cleanupScheduledAutoSave({
        pending: pendingAutoSave,
        effectScope,
        refs: { pendingAutoSaveRef, saveTimeoutRef, currentScopeRef, latestSnapshotRef, lastScheduledSnapshotRef },
      });
    };
  }, [
    forecastCycle,
    mapView,
    userId,
    workspaceId,
    enabled,
    workflowMetadata,
    discussionDraftsByScope,
    cycleGeneration,
    isFirstRenderRef,
    saveGenerationRef,
    saveTimeoutRef,
    pendingAutoSaveRef,
    currentScopeRef,
    lastScheduledSnapshotRef,
    latestSnapshotRef,
  ]);
};

/** Flushes a pending edit on exit, and drops it when its storage scope is cleared. */
const useAutoSaveExitHandlers = (
  userId: string | null | undefined,
  workspaceId: ForecastWorkspaceId,
  { latestSnapshotRef, lastScheduledSnapshotRef, pendingAutoSaveRef, saveTimeoutRef, saveGenerationRef }: Pick<
    AutoSaveRefs,
    'latestSnapshotRef' | 'lastScheduledSnapshotRef' | 'pendingAutoSaveRef' | 'saveTimeoutRef' | 'saveGenerationRef'
  >,
): void => {
  // Leaving a scope resets the editor, so its draft must be restored again before a flush.
  useLayoutEffect(() => {
    const scopeKey = getAutoSaveStorageKey(userId, workspaceId);
    return () => {
      restoredScopes.delete(scopeKey);
    };
  }, [userId, workspaceId]);

  useEffect(() => {
    /** Flushes a pending snapshot before reload or close discards its debounce. */
    const handlePageHide = () => {
      runExitPublishers();
      flushPendingAutoSaveOnPageHide({
        latestSnapshotRef,
        lastScheduledSnapshotRef,
        pendingAutoSaveRef,
        saveTimeoutRef,
        saveGenerationRef,
      });
    };
    /** Cancels this hook's pending snapshot after its storage scope is explicitly cleared. */
    const handleAutoSaveCleared = (event: Event) => {
      const detail = (event as CustomEvent<AutoSaveClearedDetail>).detail;
      if (detail) cancelPendingAutoSaveOnClear(detail, {
        pendingAutoSaveRef,
        saveTimeoutRef,
        saveGenerationRef,
        latestSnapshotRef,
        lastScheduledSnapshotRef,
      });
    };
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener(AUTO_SAVE_CLEARED_EVENT, handleAutoSaveCleared);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener(AUTO_SAVE_CLEARED_EVENT, handleAutoSaveCleared);
    };
  }, [latestSnapshotRef, lastScheduledSnapshotRef, pendingAutoSaveRef, saveTimeoutRef, saveGenerationRef]);
};

/** Returns whether a resume event was dispatched for this exact storage scope. */
const isResumeForScope = (
  detail: AutoSaveScope | undefined,
  userId: string | null | undefined,
  workspaceId: ForecastWorkspaceId,
): boolean => detail !== undefined
  && (detail.userId ?? null) === (userId ?? null)
  && detail.workspaceId === workspaceId;

/**
 * Watches this scope's key for writes from other tabs, and saves this tab's
 * latest state when the user keeps it after a conflict.
 */
const useCrossTabAutoSaveGuard = (
  userId: string | null | undefined,
  workspaceId: ForecastWorkspaceId,
  latestSnapshotRef: { current: ForecastSnapshot },
): void => {
  useEffect(() => {
    const storageKey = getAutoSaveStorageKey(userId, workspaceId);
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === storageKey) observeAutoSaveStorage(storageKey);
    };
    const handleResumed = (event: Event) => {
      const resume = (event as CustomEvent<AutoSaveResume>).detail;
      if (!resume || !isResumeForScope(resume, userId, workspaceId)) return;
      resume.saved = persistAutoSave(createPendingAutoSave({ userId, workspaceId }, latestSnapshotRef.current));
    };
    window.addEventListener('storage', handleStorage);
    window.addEventListener(AUTO_SAVE_RESUMED_EVENT, handleResumed);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(AUTO_SAVE_RESUMED_EVENT, handleResumed);
    };
  }, [userId, workspaceId, latestSnapshotRef]);
};

/** Debounces forecast edits into the current anonymous or account-scoped autosave. */
export const useAutoSave = (
  userId?: string | null,
  workspaceId: ForecastWorkspaceId = DEFAULT_FORECAST_WORKSPACE,
  enabled = true,
) => {
  const forecastCycle = useSelector(selectForecastCycle);
  const mapView = useSelector((state: RootState) => state.forecast.currentMapView);
  const workflowMetadata = useSelector((state: RootState) => state.forecast.workflowMetadata);
  const discussionDraftsByScope = useSelector((state: RootState) => state.forecast.discussionDraftsByScope);
  const cycleGeneration = useSelector((state: RootState) => state.forecast.cycleGeneration);
  const isFirstRender = useRef(true);
  const saveGenerationRef = useRef(0);
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingAutoSaveRef = useRef<PendingAutoSave | null>(null);
  const currentScopeRef = useRef<AutoSaveScope>({ userId, workspaceId });
  const latestSnapshotRef = useRef<ForecastSnapshot>({ forecastCycle, mapView, workflowMetadata, discussionDraftsByScope, cycleGeneration });
  const prevScopeRef = useRef<AutoSaveScope>({ userId, workspaceId });
  const lastScheduledSnapshotRef = useRef<ForecastSnapshot>({ forecastCycle, mapView, workflowMetadata, discussionDraftsByScope, cycleGeneration });

  // Flush the old scope before publishing this render's selectors as latest.
  useScopeChangeFlush({
    userId,
    workspaceId,
    snapshot: { forecastCycle, mapView, workflowMetadata, discussionDraftsByScope, cycleGeneration },
    refs: { prevScopeRef, latestSnapshotRef, lastScheduledSnapshotRef, pendingAutoSaveRef, saveTimeoutRef, saveGenerationRef },
  });

  // Keep refs tied to committed renders, and run this after the old-scope flush.
  useLayoutEffect(() => {
    currentScopeRef.current = { userId, workspaceId };
    latestSnapshotRef.current = { forecastCycle, mapView, workflowMetadata, discussionDraftsByScope, cycleGeneration };
  }, [userId, workspaceId, forecastCycle, mapView, workflowMetadata, discussionDraftsByScope, cycleGeneration]);
  useDebouncedAutoSaveEffect({
    forecastCycle,
    mapView,
    workflowMetadata,
    discussionDraftsByScope,
    cycleGeneration,
    userId,
    workspaceId,
    enabled,
    refs: {
      isFirstRenderRef: isFirstRender,
      saveGenerationRef,
      saveTimeoutRef,
      pendingAutoSaveRef,
      currentScopeRef,
      lastScheduledSnapshotRef,
      latestSnapshotRef,
    },
  });
  useAutoSaveExitHandlers(userId, workspaceId, {
    latestSnapshotRef,
    lastScheduledSnapshotRef,
    pendingAutoSaveRef,
    saveTimeoutRef,
    saveGenerationRef,
  });
  useCrossTabAutoSaveGuard(userId, workspaceId, latestSnapshotRef);
};
