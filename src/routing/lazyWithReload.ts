import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

const RELOAD_GUARD_PREFIX = 'gfc-chunk-reload:';

/**
 * Error text produced when a hashed lazy chunk or its CSS is gone or
 * unreachable. Covers Vite ("Unable to preload CSS for ...", "Failed to
 * fetch dynamically imported module"), browsers returning HTML for a stale
 * chunk ("is not a valid JavaScript MIME type"), webpack ("Loading chunk ...
 * failed", "ChunkLoadError"), and plain dynamic-import failures.
 */
const CHUNK_LOAD_PATTERN =
  /Unable to preload CSS|Failed to fetch dynamically imported module|Importing a module script failed|is not a valid JavaScript MIME type|Loading chunk \d+ failed|ChunkLoadError/i;

/** Reports whether an error looks like a stale-asset or transient chunk load failure. */
export const isChunkLoadError = (error: unknown): boolean => {
  if (!error) {
    return false;
  }
  if (error instanceof Error && error.name === 'ChunkLoadError') {
    return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  return CHUNK_LOAD_PATTERN.test(message);
};

/** Reports whether this chunk already used its one reload this session. */
const hasReloadedFor = (chunkKey: string): boolean => {
  try {
    return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(RELOAD_GUARD_PREFIX + chunkKey) === '1';
  } catch {
    return false;
  }
};

/**
 * Records that this chunk used its one reload this session. Returns false when
 * storage is unavailable or blocked, in which case the caller must not reload.
 */
const markReloadedFor = (chunkKey: string): boolean => {
  try {
    if (typeof sessionStorage === 'undefined') {
      return false;
    }
    sessionStorage.setItem(RELOAD_GUARD_PREFIX + chunkKey, '1');
    return true;
  } catch {
    return false;
  }
};

/**
 * Wraps a lazy route or nested component import so a stale hashed asset self-heals. When a deploy
 * replaces or deletes the hashed JS/CSS a running tab references, the first
 * load fails; one reload pulls fresh index.html with current hashes. The
 * sessionStorage guard keeps this to a single reload per chunk, and any
 * non-chunk error (or a repeat failure) still throws to the nearest boundary.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- mirrors React.lazy's own generic constraint.
export const lazyWithReload = <T extends ComponentType<any>>(
  chunkKey: string,
  load: () => Promise<{ default: T }>,
  reload: () => void = () => window.location.reload()
): LazyExoticComponent<T> =>
  lazy(() =>
    load().catch((error: unknown): Promise<{ default: T }> => {
      if (!isChunkLoadError(error) || hasReloadedFor(chunkKey)) {
        throw error;
      }
      // Without a persisted guard a persistently failing chunk would reload on
      // every page load (notably when storage is blocked), so surface the error
      // to the boundary instead.
      if (!markReloadedFor(chunkKey)) {
        throw error;
      }
      reload();
      // Suspend on this attempt; the reloaded page takes over from here.
      // The executor intentionally never settles the promise.
      return new Promise<{ default: T }>(() => undefined);
    })
  );
