/**
 * Cross-tab guard for forecast autosave keys. A tab remembers the raw stored
 * value it last read or wrote for a key and writes only while storage still
 * holds that value. When another tab changed it, this tab's autosave for the
 * key pauses (a conflict) until the user picks a version in the notice. Every
 * autosave write goes through writeAutoSaveValue, so no path can bypass it.
 */

type ConflictListener = () => void;

/** Raw stored value this tab last read or wrote, per autosave key. */
const seenValues = new Map<string, string | null>();
/** Keys whose autosave is paused until the user chooses a version. */
const conflictedKeys = new Set<string>();
const conflictListeners = new Set<ConflictListener>();

const notifyConflictListeners = (): void => {
  conflictListeners.forEach((listener) => listener());
};

/** Subscribes to conflict changes; returns the unsubscribe function. */
export const subscribeAutoSaveConflicts = (listener: ConflictListener): (() => void) => {
  conflictListeners.add(listener);
  return () => {
    conflictListeners.delete(listener);
  };
};

/**
 * Test harness helper: forgets every remembered version and conflict. Suites
 * that clear localStorage between cases call this so one case's baseline
 * cannot read as another tab's write in the next.
 */
export const resetAutoSaveVersionGuard = (): void => {
  seenValues.clear();
  if (conflictedKeys.size > 0) {
    conflictedKeys.clear();
    notifyConflictListeners();
  }
};

/** Returns whether autosave for this key is paused by a cross-tab conflict. */
export const isAutoSaveConflicted = (key: string): boolean => conflictedKeys.has(key);

/** Conflict state for a key: none, the other tab changed the saved forecast, or it cleared it. */
export type AutoSaveConflictStatus = 'none' | 'changed' | 'cleared';

/** Returns the conflict status; reads storage so a removal by the other tab is distinguishable. */
export const getAutoSaveConflictStatus = (key: string): AutoSaveConflictStatus => {
  if (!conflictedKeys.has(key)) return 'none';
  return localStorage.getItem(key) === null ? 'cleared' : 'changed';
};

/** Pauses a key again after a keep-save failed, so the notice stays until the user retries. */
export const reopenAutoSaveConflict = (key: string): void => {
  if (conflictedKeys.has(key)) return;
  conflictedKeys.add(key);
  notifyConflictListeners();
};

/** Records the stored value this tab now holds for a key. Does not clear a conflict. */
export const rememberAutoSaveVersion = (key: string): void => {
  seenValues.set(key, localStorage.getItem(key));
};

/** Accepts the stored value as this tab's baseline and resumes autosave for the key. */
export const resolveAutoSaveConflict = (key: string): void => {
  rememberAutoSaveVersion(key);
  if (conflictedKeys.delete(key)) notifyConflictListeners();
};

/**
 * Re-checks a key after a `storage` event from another tab. Pauses autosave if
 * storage no longer holds the version this tab last saw.
 */
export const observeAutoSaveStorage = (key: string): void => {
  if (!seenValues.has(key)) return;
  if (!conflictedKeys.has(key) && seenValues.get(key) !== localStorage.getItem(key)) {
    conflictedKeys.add(key);
  }
  // Notify on every event for a conflicted key too, so a change between two conflicts (changed to cleared) re-renders.
  notifyConflictListeners();
};

/**
 * Runs an autosave check-and-write under a cross-tab lock for its key, so another
 * tab cannot write between the guard's compare and its write. Without Web Locks it
 * runs inline, which is the same single-tab behavior as before.
 */
export const runAutoSaveKeyLocked = (key: string, operation: () => void): void => {
  const locks = globalThis.navigator?.locks;
  // The operation runs at most once, whether it runs under the lock or after a refused request.
  let ran = false;
  const runOnce = (): void => {
    if (ran) return;
    ran = true;
    operation();
  };
  if (!locks) {
    runOnce();
    return;
  }
  let request: Promise<unknown>;
  try {
    request = locks.request(`gfc-autosave:${key}`, runOnce);
  } catch {
    runOnce();
    return;
  }
  // A refused request (SecurityError, InvalidStateError) never ran the operation, so run it unlocked.
  // A rejection after the operation ran is only the operation's own failure, so it is ignored here.
  request.catch(runOnce);
};

/**
 * Writes (or removes, for null) an autosave key only if storage still holds the
 * version this tab last saw. Returns false when the write was refused.
 */
export const writeAutoSaveValue = (key: string, value: string | null): boolean => {
  if (conflictedKeys.has(key)) return false;
  const current = localStorage.getItem(key);
  if (seenValues.has(key) && seenValues.get(key) !== current) {
    observeAutoSaveStorage(key);
    return false;
  }
  if (value === null) {
    localStorage.removeItem(key);
  } else {
    localStorage.setItem(key, value);
  }
  seenValues.set(key, value);
  return true;
};
