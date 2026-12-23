/**
 * Worker bridge for automatic categorical derivation. It coordinates the web
 * worker, tracks requests, and exposes typed results to the hook layer.
 */
import type { OutlookData } from '../types/outlooks';
import type { AutoCategoricalWorkerResponse } from './autoCategorical.worker';
import AutoCategoricalWorker from './autoCategorical.worker?worker';

export interface DerivationResult {
  ok: boolean;
  features?: GeoJSON.Feature[];
  error?: string;
}

export interface DerivationController {
  /** Requests derivation for a payload, returning a promise resolved when the latest request settles. */
  derive: (requestId: number, day: number, outlooks: OutlookData) => Promise<DerivationResult>;
  /** Tears down the worker and rejects pending requests. */
  dispose: () => void;
}

/** Maximum time a single derivation may run before it is considered failed. */
const DERIVATION_TIMEOUT_MS = 15_000;

/**
 * Consecutive startup failures tolerated before the worker is stopped. A worker
 * that errors before ever answering is replaced at most this many times, so a
 * script that cannot load (for example an HTML response for a missing asset)
 * cannot refetch itself forever. One successful response resets the count.
 */
const MAX_CONSECUTIVE_WORKER_FAILURES = 3;

/**
 * Time a stopped worker waits before a user-triggered derive may start a fresh
 * one with a new restart budget. Transient failures (a dropped asset fetch, a
 * briefly unavailable browser resource) recover without a page reload, while the
 * cooldown keeps a persistent failure from restarting in a tight loop: each
 * cooldown window allows at most one budget of restarts.
 */
const WORKER_RETRY_COOLDOWN_MS = 30_000;

/** Minimal worker surface the controller depends on (injectable for tests). */
interface WorkerLike {
  onmessage: ((this: Worker, event: MessageEvent<AutoCategoricalWorkerResponse>) => void) | null;
  onerror: ((this: Worker, event: ErrorEvent) => void) | null;
  postMessage: (message: unknown) => void;
  terminate: () => void;
}

type WorkerFactory = () => WorkerLike;

/**
 * Runs categorical derivation behind a cancellable Web Worker when the runtime
 * supports it, falling back to a lazy-loaded synchronous derivation only in
 * test/SSR environments. Keeping this import dynamic prevents Turf from being
 * pulled into the main UI chunk. The returned controller tracks the newest request id
 * so stale worker responses can never overwrite newer edits.
 */
export const createDerivationController = (workerFactory: WorkerFactory = () => new AutoCategoricalWorker()): DerivationController => {
  let worker: WorkerLike | null = null;
  try {
    worker = workerFactory();
  } catch {
    worker = null;
  }

  if (!worker) {
    return {
      derive: async (requestId, day, outlooks) => {
        try {
          const { processDay12OutlooksToCategorical, processDay3OutlooksToCategorical } =
            await import('./autoCategoricalProcessing');
          const features = day === 3
            ? processDay3OutlooksToCategorical(outlooks)
            : processDay12OutlooksToCategorical(outlooks);
          return { ok: true, features };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : String(error) };
        }
      },
      dispose: () => undefined,
    };
  }
  const pending = new Map<number, { resolve: (r: DerivationResult) => void }>();
  const timers = new Map<number, ReturnType<typeof setTimeout>>();
  let consecutiveFailures = 0;
  /** Set when the worker is stopped; a derive after the cooldown may start a fresh one. */
  let stoppedAt: number | null = null;
  let disposed = false;

  const startWorker = (): void => {
    try {
      const replacement = workerFactory();
      worker = replacement;
      attachWorkerHandlers(replacement);
    } catch {
      worker = null;
      stoppedAt = Date.now();
    }
  };

  const replaceWorker = (failure: string, allowReplacement = true): void => {
    const failedWorker = worker;
    worker = null;
    failedWorker?.terminate();

    pending.forEach(({ resolve }) => resolve({ ok: false, error: failure }));
    pending.clear();
    timers.forEach((timer) => clearTimeout(timer));
    timers.clear();

    if (!allowReplacement) {
      stoppedAt = Date.now();
      return;
    }

    startWorker();
  };

  /** Starts a fresh worker with a new restart budget once the cooldown has passed. */
  const recoverWorkerIfCooledDown = (): void => {
    if (worker || disposed || stoppedAt === null) {
      return;
    }
    if (Date.now() - stoppedAt < WORKER_RETRY_COOLDOWN_MS) {
      return;
    }
    stoppedAt = null;
    consecutiveFailures = 0;
    startWorker();
  };

  const attachWorkerHandlers = (nextWorker: WorkerLike): void => {
    nextWorker.onmessage = (event: MessageEvent<AutoCategoricalWorkerResponse>) => {
      consecutiveFailures = 0;
      const { requestId, ok, features, error } = event.data;
      const timer = timers.get(requestId);
      if (timer) {
        clearTimeout(timer);
        timers.delete(requestId);
      }
      const entry = pending.get(requestId);
      if (entry) {
        pending.delete(requestId);
        entry.resolve({ ok, features, error });
      }
    };

    nextWorker.onerror = () => {
      // Ignore late errors from a worker that timed out and was already replaced.
      if (worker !== nextWorker) {
        return;
      }
      consecutiveFailures += 1;
      replaceWorker('Auto-categorical worker failed.', consecutiveFailures <= MAX_CONSECUTIVE_WORKER_FAILURES);
    };
  };

  attachWorkerHandlers(worker);

  return {
    derive: (requestId, day, outlooks) =>
      new Promise<DerivationResult>((resolve) => {
        recoverWorkerIfCooledDown();
        const activeWorker = worker;
        if (!activeWorker) {
          resolve({ ok: false, error: 'Auto-categorical worker unavailable.' });
          return;
        }
        pending.set(requestId, { resolve });
        const timer = setTimeout(() => {
          pending.delete(requestId);
          timers.delete(requestId);
          // A Web Worker cannot be interrupted from the outside. Terminate it
          // on timeout so an expensive derivation cannot block every later
          // request, then create a clean worker for the next edit.
          if (worker === activeWorker) {
            replaceWorker('Auto-categorical worker reset after timeout.');
          }
          resolve({ ok: false, error: 'Auto-categorical derivation timed out.' });
        }, DERIVATION_TIMEOUT_MS);
        timers.set(requestId, timer);
        activeWorker.postMessage({ requestId, day, outlooks });
      }),
    dispose: () => {
      disposed = true;
      pending.forEach(({ resolve }) => resolve({ ok: false, error: 'Auto-categorical worker disposed.' }));
      pending.clear();
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
      const disposedWorker = worker;
      worker = null;
      disposedWorker?.terminate();
    },
  };
};
