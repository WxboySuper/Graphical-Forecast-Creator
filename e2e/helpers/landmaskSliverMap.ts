import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import {
  LANDMASK_SLIVER_MAP_VIEW,
  LANDMASK_SLIVER_SEED_RING,
  LANDMASK_SLIVER_VERTEX_DRAG_PIXEL_OFFSET,
  LANDMASK_SLIVER_VERTEX_INDEX,
} from '../fixtures/landmaskSliverOutlook';
import type { E2eForecastMap } from './e2eForecastMap';
import { readTornadoRingFromOpenLayers } from './landmaskSliverOlRead';
import { LANDMASK_SLIVER_FORECAST_STORAGE_KEY } from './landmaskSliverPersistence';

export {
  assertValidPersistedOutlook,
  readPersistedOutlookRings,
  readTornadoRing,
} from './landmaskSliverPersistence';
export { readTornadoRingFromOpenLayers } from './landmaskSliverOlRead';

const buildSeededForecast = () => {
  const today = '2026-05-20T12:00:00.000Z';
  const forecast = {
    version: '1.0.0',
    type: 'forecast-cycle' as const,
    timestamp: today,
    forecastCycle: {
      days: {
        1: {
          day: 1,
          metadata: {
            issueDate: today,
            validDate: today,
            issuanceTime: '1200',
            createdAt: today,
            lastModified: today,
            lowProbabilityOutlooks: [],
            outlookOpacities: { tornado: 0.55 },
          },
          data: {
            tornado: [
              [
                '2%',
                [
                  {
                    type: 'Feature',
                    id: 'landmask-sliver-e2e',
                    properties: {
                      outlookType: 'tornado',
                      probability: '2%',
                      isSignificant: false,
                    },
                    geometry: {
                      type: 'Polygon',
                      coordinates: [LANDMASK_SLIVER_SEED_RING],
                    },
                  },
                ],
              ],
            ],
          },
        },
      },
      currentDay: 1,
      cycleDate: today.slice(0, 10),
    },
    mapView: LANDMASK_SLIVER_MAP_VIEW,
  };

  return {
    schemaVersion: 1,
    workspaceId: 'severe',
    forecast,
  };
};

export const installLandmaskSliverObservers = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    type E2eForecastMap = {
      getPixelFromCoordinate: (coordinate: number[]) => number[] | undefined;
      getTargetElement: () => HTMLElement;
      getLayers: () => { getArray: () => Array<{ getSource?: () => { getFeatures?: () => Array<{
        get?: (key: string) => unknown;
        getGeometry?: () => { getType?: () => string; getCoordinates?: () => number[][][] | number[][][][] } | undefined;
      }> } | undefined }> };
    };

    interface WindowWithE2eLandmask extends Window {
      __gfcE2eLandmask?: { consoleErrors: string[] };
      __gfcE2eFindForecastMap?: () => E2eForecastMap;
    }

    const recordObserverMessage = (globalWindow: WindowWithE2eLandmask, message: string): void => {
      if (!globalWindow.__gfcE2eLandmask) globalWindow.__gfcE2eLandmask = { consoleErrors: [] };
      globalWindow.__gfcE2eLandmask.consoleErrors.push(message);
    };

    const serializeConsoleArg = (arg: unknown): string => {
      if (typeof arg === 'string') return arg;
      try {
        return JSON.stringify(arg);
      } catch {
        return String(arg);
      }
    };

    const globalWindow = window as WindowWithE2eLandmask;
    if (globalWindow.__gfcE2eFindForecastMap) return;
    globalWindow.__gfcE2eLandmask = { consoleErrors: [] };
    window.addEventListener('error', (event) => {
      recordObserverMessage(globalWindow, event.message);
    });
    window.addEventListener('unhandledrejection', (event) => {
      const reason = event.reason instanceof Error ? event.reason.message : String(event.reason);
      recordObserverMessage(globalWindow, reason);
    });
    const originalConsoleError = console.error.bind(console);
    console.error = (...args: unknown[]) => {
      recordObserverMessage(globalWindow, args.map(serializeConsoleArg).join(' '));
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

export const seedLandmaskSliverForecast = async (page: Page): Promise<void> => {
  const forecastData = buildSeededForecast();
  await page.addInitScript(({ payload, storageKey }) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('gfc-local-beta-bypass', 'true');
    localStorage.setItem('gfc-tos-accepted', '4');
    localStorage.setItem('gfc-privacy-policy-accepted', '4');
    localStorage.setItem('gfc-telemetry-consent', 'denied');
    const serialized = JSON.stringify(payload);
    localStorage.setItem('forecastData', serialized);
    localStorage.setItem(storageKey, serialized);
  }, { payload: forecastData, storageKey: LANDMASK_SLIVER_FORECAST_STORAGE_KEY });
};

export const openSevereForecastWithLandMaskTrim = async (page: Page): Promise<void> => {
  await page.goto('/forecast/severe?localBetaBypass=true&localTestAccount=premium', {
    waitUntil: 'domcontentloaded',
  });
  await expect(page.locator('.map-container .ol-viewport')).toBeVisible({ timeout: 20_000 });

  await page.getByRole('tab', { name: 'Layers', exact: true }).click();
  await page.getByRole('button', { name: 'Trim outlooks to land' }).click();
  await page.getByLabel('Auto-trim while drawing').check();
  await expect(page.getByLabel('Preview trim only')).not.toBeChecked();
  await expect(page.getByLabel('Auto-trim while drawing')).toBeChecked();

  await page.getByRole('tab', { name: 'Draw', exact: true }).click();
  await page.getByRole('button', { name: 'Tor', exact: true }).click();
  await page.getByRole('button', { name: '2%', exact: true }).click();

  const restoreToast = page.getByRole('button', { name: 'Dismiss notification Session restored from auto-save.' });
  try {
    await restoreToast.waitFor({ state: 'visible', timeout: 5_000 });
    await restoreToast.click();
  } catch {
    // No session-restore toast for this run.
  }
};

export const dragLandmaskSliverVertex = async (page: Page): Promise<void> => {
  await page.getByRole('button', { name: 'Pan map' }).click();

  const mapRing = await readTornadoRingFromOpenLayers(page);
  if (!mapRing) throw new Error('Map ring missing');
  const vertex = mapRing[LANDMASK_SLIVER_VERTEX_INDEX];
  if (!vertex) throw new Error('Map ring vertex missing');

  const [pixelDx, pixelDy] = LANDMASK_SLIVER_VERTEX_DRAG_PIXEL_OFFSET;

  const { start, end } = await page.evaluate(
    ({ mercatorX: x, mercatorY: y, pixelDx: dx, pixelDy: dy }) => {
      const map = (window as { __gfcE2eFindForecastMap?: () => E2eForecastMap }).__gfcE2eFindForecastMap?.();
      if (!map) throw new Error('E2e map finder not installed');
      const pixel = map.getPixelFromCoordinate([x, y]);
      if (!pixel || pixel.length < 2 || !Number.isFinite(pixel[0]) || !Number.isFinite(pixel[1])) {
        throw new Error('Vertex is off-screen');
      }
      const rect = map.getTargetElement().getBoundingClientRect();
      const startPoint = { x: rect.left + pixel[0], y: rect.top + pixel[1] };
      return { start: startPoint, end: { x: startPoint.x + dx, y: startPoint.y + dy } };
    },
    {
      mercatorX: vertex[0],
      mercatorY: vertex[1],
      pixelDx,
      pixelDy,
    },
  );

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 20 });
  await page.mouse.up();
};

export const readLandmaskObservers = async (page: Page): Promise<{ consoleErrors: string[] }> =>
  page.evaluate(() => {
    const bucket = (window as unknown as { __gfcE2eLandmask?: { consoleErrors: string[] } }).__gfcE2eLandmask;
    return { consoleErrors: bucket?.consoleErrors ?? [] };
  });

export const assertNoInvalidPolygonSignals = (consoleErrors: string[]): void => {
  const invalidPolygonPattern =
    /invalid polygon|fewer than 4 points|non-finite coordinat|topologyexception|self-intersection|ring.*not.*closed/i;
  expect(consoleErrors.some((message) => invalidPolygonPattern.test(message))).toBe(false);
};