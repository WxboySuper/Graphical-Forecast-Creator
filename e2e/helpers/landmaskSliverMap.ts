import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import type { MultiPolygon, Polygon } from 'geojson';
import { geometryHasOnlyValidRings } from '../../src/utils/outlookPolygonMasking/dropDegenerateClipRings';
import {
  LANDMASK_SLIVER_MAP_VIEW,
  LANDMASK_SLIVER_SEED_RING,
  LANDMASK_SLIVER_VERTEX_DRAG_PIXEL_OFFSET,
  LANDMASK_SLIVER_VERTEX_INDEX,
} from '../fixtures/landmaskSliverOutlook';
import type { E2eForecastMap } from './e2eForecastMap';
import { RING_MIN_POSITIONS, extractRingsFromOutlookGeometry } from './landmaskSliverGeometry';

/** Matches `getAutoSaveStorageKey` for `localTestAccount=premium` on workspace `severe` (see useAutoSave.test). */
const FORECAST_STORAGE_KEY = 'forecastData:user-local-test-premium';
const LANDMASK_SLIVER_PROBABILITY = '2%';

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
  await page.addInitScript(({ payload }) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('gfc-local-beta-bypass', 'true');
    localStorage.setItem('gfc-tos-accepted', '4');
    localStorage.setItem('gfc-privacy-policy-accepted', '4');
    localStorage.setItem('gfc-telemetry-consent', 'denied');
    const serialized = JSON.stringify(payload);
    // Bare key matches anonymous autosave scope; scoped key matches premium local test account.
    localStorage.setItem('forecastData', serialized);
    localStorage.setItem('forecastData:user-local-test-premium', serialized);
  }, { payload: forecastData });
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
  if ((await restoreToast.count()) > 0) {
    await restoreToast.click({ timeout: 5_000 });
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

/** Reads the tornado ring from the map layer (EPSG:3857 map coordinates), not lon/lat degrees. */
export const readTornadoRingFromOpenLayers = async (page: Page): Promise<number[][] | null> =>
  page.evaluate(() => {
    const map = (window as { __gfcE2eFindForecastMap?: () => E2eForecastMap }).__gfcE2eFindForecastMap?.();
    if (!map) return null;
    for (const layer of map.getLayers().getArray()) {
      const features = layer.getSource?.()?.getFeatures?.() ?? [];
      for (const feature of features) {
        if (feature.get?.('probability') !== '2%' || feature.get?.('outlookType') !== 'tornado') continue;
        const geometry = feature.getGeometry?.();
        if (!geometry) continue;
        const geomType = geometry.getType?.();
        const coordinates = geometry.getCoordinates?.();
        if (!coordinates) continue;
        const firstRing =
          geomType === 'Polygon'
            ? (coordinates as number[][][])[0]
            : geomType === 'MultiPolygon'
              ? (coordinates as number[][][][])[0]?.[0]
              : undefined;
        if (!firstRing?.length) continue;
        // Single seeded tornado feature expected; first matching 2% polygon outer ring.
        return firstRing;
      }
    }
    return null;
  });

const readPersistedOutlookGeometry = async (
  page: Page,
): Promise<{ type?: string; coordinates?: unknown } | null> =>
  page.evaluate(
    ({ storageKey, probability }) => {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return null;
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        throw new Error(`Autosave JSON invalid at ${storageKey}`);
      }
      const nested = parsed.forecast as Record<string, unknown> | undefined;
      const forecastCycle = (nested?.forecastCycle ?? parsed.forecastCycle) as Record<string, unknown> | null;
      if (!forecastCycle) return null;
      const days = forecastCycle.days as Record<string, { data?: { tornado?: [string, { geometry?: { type: string; coordinates?: unknown } }[]][] } }> | undefined;
      const day = days?.['1'];
      const tornadoBucket = day?.data?.tornado?.find(([bucketProbability]) => bucketProbability === probability);
      const features = tornadoBucket?.[1];
      if (!day || !Array.isArray(features) || features.length === 0) return null;
      return features[0]?.geometry ?? null;
    },
    { storageKey: FORECAST_STORAGE_KEY, probability: LANDMASK_SLIVER_PROBABILITY },
  );

/** Reads all outer rings for the seeded tornado feature from autosave (WGS84 lon/lat degrees). */
export const readPersistedOutlookRings = async (page: Page): Promise<number[][][]> => {
  const geometry = await readPersistedOutlookGeometry(page);
  return extractRingsFromOutlookGeometry(geometry);
};

/** Reads the persisted tornado outer ring in WGS84 lon/lat degrees from autosave. */
export const readTornadoRing = async (page: Page): Promise<number[][] | null> => {
  const rings = await readPersistedOutlookRings(page);
  return rings[0] ?? null;
};

export const readLandmaskObservers = async (page: Page): Promise<{ consoleErrors: string[] }> =>
  page.evaluate(() => {
    const bucket = (window as unknown as { __gfcE2eLandmask?: { consoleErrors: string[] } }).__gfcE2eLandmask;
    return { consoleErrors: bucket?.consoleErrors ?? [] };
  });

export const assertValidPersistedOutlook = async (page: Page): Promise<void> => {
  await expect.poll(async () => {
    const geometry = await readPersistedOutlookGeometry(page);
    if (!geometry?.type || !geometry.coordinates) return false;
    if (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') return false;
    try {
      return geometryHasOnlyValidRings(geometry as Polygon | MultiPolygon);
    } catch {
      return false;
    }
  }, { timeout: 15_000 }).toBe(true);
  const geometry = await readPersistedOutlookGeometry(page);
  expect(geometry).not.toBeNull();
  expect(geometryHasOnlyValidRings(geometry as Polygon | MultiPolygon)).toBe(true);
  const rings = await readPersistedOutlookRings(page);
  expect(rings.length).toBeGreaterThan(0);
  for (const ring of rings) {
    expect(ring.length).toBeGreaterThanOrEqual(RING_MIN_POSITIONS);
  }
};

export const assertNoInvalidPolygonSignals = (consoleErrors: string[]): void => {
  const invalidPolygonPattern =
    /invalid polygon|fewer than 4 points|non-finite coordinat|topologyexception|self-intersection|ring.*not.*closed/i;
  expect(consoleErrors.some((message) => invalidPolygonPattern.test(message))).toBe(false);
};