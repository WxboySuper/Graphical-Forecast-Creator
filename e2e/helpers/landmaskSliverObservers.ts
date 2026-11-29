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
      __gfcE2eFindForecastMap?: () => E2eForecastMap;
    }

    const globalWindow = window as WindowWithE2eLandmask;
    if (globalWindow.__gfcE2eFindForecastMap) return;

    globalWindow.__gfcE2eLandmask ??= { consoleErrors: [] };

    const record = (message: string): void => {
      globalWindow.__gfcE2eLandmask!.consoleErrors.push(message);
    };
    window.addEventListener('error', (event) => record(event.message));
    window.addEventListener('unhandledrejection', (event) => {
      const reason = event.reason instanceof Error ? event.reason.message : String(event.reason);
      record(reason);
    });

    const originalConsoleError = console.error.bind(console);
    console.error = (...args: unknown[]) => {
      const serialized = args
        .map((arg) => {
          if (typeof arg === 'string') return arg;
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

    globalWindow.__gfcE2eFindForecastMap = () => {
      const map = (window as unknown as { __gfcForecastMap?: E2eForecastMap }).__gfcForecastMap;
      if (!map) {
        throw new Error('window.__gfcForecastMap is unavailable; Severe forecast map did not mount');
      }
      return map;
    };
  });
};
