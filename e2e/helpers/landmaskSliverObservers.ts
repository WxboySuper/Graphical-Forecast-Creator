import type { Page } from '@playwright/test';

/** Installs console/unhandled observers and a map finder that reads `window.__gfcForecastMap`. */
export const installLandmaskSliverObservers = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    // Keep in sync with e2e/helpers/e2eForecastMap.ts (init scripts cannot import it).
    type E2eForecastMap = {
      getPixelFromCoordinate: (coordinate: number[]) => number[] | undefined;
      getTargetElement: () => HTMLElement;
      getLayers: () => {
        getArray: () => Array<{
          getSource?: () => {
            getFeatures?: () => Array<{
              get?: (key: string) => unknown;
              getId?: () => unknown;
              getGeometry?: () => {
                getType?: () => string;
                getCoordinates?: () => number[][][] | number[][][][];
              } | undefined;
            }>;
          } | undefined;
        }>;
      };
    };

    interface WindowWithE2eLandmask extends Window {
      __gfcE2eLandmask?: { consoleErrors: string[] };
      __gfcE2eFindForecastMap?: () => E2eForecastMap | null;
      __gfcE2eLandmaskTeardown?: () => void;
    }

    const globalWindow = window as WindowWithE2eLandmask;
    if (globalWindow.__gfcE2eFindForecastMap) return;

    globalWindow.__gfcE2eLandmask ??= { consoleErrors: [] };

    const MAX_CONSOLE_ERRORS = 200;
    const record = (message: string): void => {
      const bucket = globalWindow.__gfcE2eLandmask!.consoleErrors;
      if (bucket.length < MAX_CONSOLE_ERRORS) bucket.push(message);
    };
    const onError = (event: ErrorEvent) => record(event.message);
    const onUnhandled = (event: PromiseRejectionEvent) => {
      const reason = event.reason instanceof Error ? event.reason.message : String(event.reason);
      record(reason);
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onUnhandled);

    const originalConsoleError = console.error.bind(console);
    console.error = (...args: unknown[]) => {
      const serialized = args
        .map((arg) => {
          if (typeof arg === 'string') return arg;
          if (arg instanceof Error) return arg.message;
          try {
            return JSON.stringify(arg);
          } catch {
            return String(arg);
          }
        })
        .join(' ');
      record(serialized);
      originalConsoleError(...args);
    };

    globalWindow.__gfcE2eFindForecastMap = (): E2eForecastMap | null =>
      (window as unknown as { __gfcForecastMap?: E2eForecastMap }).__gfcForecastMap ?? null;

    globalWindow.__gfcE2eLandmaskTeardown = () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onUnhandled);
      console.error = originalConsoleError;
      delete globalWindow.__gfcE2eFindForecastMap;
      delete globalWindow.__gfcE2eLandmask;
      delete globalWindow.__gfcE2eLandmaskTeardown;
    };
  });
};

export const teardownLandmaskSliverObservers = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    const teardown = (window as Window & { __gfcE2eLandmaskTeardown?: () => void }).__gfcE2eLandmaskTeardown;
    teardown?.();
  });
};