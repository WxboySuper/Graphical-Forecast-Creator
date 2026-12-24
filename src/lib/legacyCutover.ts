/**
 * Please-update prompt for 2.x clients that are still open during or after the
 * v3 cutover. Ordinary outages and refusals never prompt: it takes the VPS
 * `write_freeze` code, or a published v3 build behind the same origin.
 */
let hasPrompted = false;
let pendingCheck: Promise<void> | null = null;

/** Identifies the explicit VPS write-freeze response without treating outages as a cutover. */
export const isWriteFreeze = (status: number, payload: unknown): boolean =>
  status === 503 && (payload as { code?: unknown } | null)?.code === 'write_freeze';

/** Asks once per page load, so repeated autosave failures do not stack dialogs. */
const promptForClientReload = (): void => {
  if (hasPrompted) return;
  hasPrompted = true;
  if (window.confirm('GFC has been updated, reload the page?')) window.location.reload();
};

/**
 * The freeze check runs before auth, so an empty POST writes nothing and tells
 * whether writes are frozen. Once the old API is gone, version.json shows v3.
 */
const hasCutOver = async (): Promise<boolean> => {
  try {
    const probe = await fetch('/api/cloud-cycles', { method: 'POST' });
    if (isWriteFreeze(probe.status, await probe.json().catch(() => null))) return true;
    const build = await fetch('/version.json', { cache: 'no-store' });
    const { version } = await build.json() as { version?: string };
    return Number.parseInt(version ?? '', 10) >= 3;
  } catch {
    return false;
  }
};

/** Confirms a cutover after a failure that does not say so itself. Concurrent failures share one check. */
const checkForCutover = (): Promise<void> => {
  pendingCheck ??= hasCutOver()
    .then((cutOver) => { if (cutOver) promptForClientReload(); })
    .finally(() => { pendingCheck = null; });
  return pendingCheck;
};

/** Inspects a rejected API request. The new API refuses old sign-in tokens (401) or lacks the route (404). */
export const noteRejectedApiResponse = (status: number, payload: unknown): void => {
  if (isWriteFreeze(status, payload)) promptForClientReload();
  else if (status === 401 || status === 404) void checkForCutover();
};

/**
 * Watches a direct Firestore write, which the frozen rules reject as
 * permission-denied. Returns the same promise, so callers keep their timing.
 */
export const guardCloudWrite = <T>(write: Promise<T>): Promise<T> => {
  Promise.resolve(write).catch((error: { code?: unknown } | null) => {
    if (error?.code === 'permission-denied') void checkForCutover();
  });
  return write;
};
