import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import {
  LANDMASK_SLIVER_MAP_VIEW,
  LANDMASK_SLIVER_SEED_RING,
  LANDMASK_SLIVER_VERTEX_DRAG_PIXEL_OFFSET,
  LANDMASK_SLIVER_VERTEX_INDEX,
} from '../fixtures/landmaskSliverOutlook';
import { RING_MIN_POSITIONS, allOutlookRingsValid, ringIsValid } from './landmaskSliverGeometry';

const FORECAST_STORAGE_KEY = 'forecastData:user-local-test-premium';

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
        getGeometry?: () => { getCoordinates?: () => number[][][] | number[][][][] } | undefined;
      }> } | undefined }> };
    };

    interface WindowWithE2eLandmask extends Window {
      __gfcE2eLandmask?: { consoleErrors: string[] };
      __gfcE2eFindForecastMap?: () => E2eForecastMap;
    }

    const recordObserverMessage = (globalWindow: WindowWithE2eLandmask, message: string): void => {
      globalWindow.__gfcE2eLandmask?.consoleErrors.push(message);
    };

    const serializeConsoleArg = (arg: unknown): string => {
      if (typeof arg === 'string') return arg;
      try {
        return JSON.stringify(arg);
      } catch {
        return String(arg);
      }
    };

    const findMapViaFiber = (target: Element): E2eForecastMap => {
      const fiberKey = Object.keys(target).find((key) => key.startsWith('__reactFiber'));
      const fiber = fiberKey ? (target as unknown as Record<string, unknown>)[fiberKey] : null;
      if (!fiber || typeof fiber !== 'object') {
        throw new Error('OpenLayers map target fiber missing');
      }
      type FiberNode = { child?: FiberNode; sibling?: FiberNode; memoizedState?: unknown };
      const isForecastMap = (candidate: unknown): candidate is E2eForecastMap =>
        Boolean(
          candidate &&
            typeof candidate === 'object' &&
            'getPixelFromCoordinate' in candidate &&
            'getLayers' in candidate,
        );
      const queue: FiberNode[] = [fiber as FiberNode];
      const seen = new Set<FiberNode>();
      while (queue.length) {
        const node = queue.shift();
        if (!node || seen.has(node)) continue;
        seen.add(node);
        let state = node.memoizedState;
        while (state && typeof state === 'object') {
          const memo = (state as { memoizedState?: unknown }).memoizedState;
          const mapCandidate = isForecastMap(memo) ? memo : (memo as { current?: unknown } | null)?.current;
          if (isForecastMap(mapCandidate)) return mapCandidate;
          state = (state as { next?: unknown }).next;
        }
        if (node.child) queue.push(node.child);
        if (node.sibling) queue.push(node.sibling);
      }
      throw new Error('OpenLayers forecast map ref not found');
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
    const originalConsoleWarn = console.warn.bind(console);
    console.warn = (...args: unknown[]) => {
      recordObserverMessage(globalWindow, args.map(serializeConsoleArg).join(' '));
      originalConsoleWarn(...args);
    };

    globalWindow.__gfcE2eFindForecastMap = () => {
      const exposed = (window as unknown as { __gfcForecastMap?: E2eForecastMap }).__gfcForecastMap;
      if (exposed) return exposed;
      const target =
        document.querySelector('[data-testid="forecast-map"] > div') ??
        document.querySelector('.map-container > div');
      if (!target) throw new Error('Forecast map container missing');
      return findMapViaFiber(target);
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

  const ring = await readTornadoRing(page);
  if (!ring) throw new Error('Seed ring missing');
  const vertex = ring[LANDMASK_SLIVER_VERTEX_INDEX];
  if (!vertex) throw new Error('Seed ring vertex missing');

  const [pixelDx, pixelDy] = LANDMASK_SLIVER_VERTEX_DRAG_PIXEL_OFFSET;

  const { start, end } = await page.evaluate(
    ({ lon, lat, pixelDx: dx, pixelDy: dy }) => {
      const map = (window as { __gfcE2eFindForecastMap?: () => {
        getPixelFromCoordinate: (coordinate: number[]) => number[] | undefined;
        getTargetElement: () => HTMLElement;
      } }).__gfcE2eFindForecastMap?.();
      if (!map) throw new Error('E2e map finder not installed');
      const earthRadiusMeters = 6378137;
      const toPageCoordinate = (lonDeg: number, latDeg: number) => {
        const x = earthRadiusMeters * ((lonDeg * Math.PI) / 180);
        const y = earthRadiusMeters * Math.log(Math.tan(Math.PI / 4 + ((latDeg * Math.PI) / 180) / 2));
        const pixel = map.getPixelFromCoordinate([x, y]);
        if (!pixel) throw new Error('Vertex is off-screen');
        const rect = map.getTargetElement().getBoundingClientRect();
        return { x: rect.left + pixel[0], y: rect.top + pixel[1] };
      };
      const startPoint = toPageCoordinate(lon, lat);
      return { start: startPoint, end: { x: startPoint.x + dx, y: startPoint.y + dy } };
    },
    {
      lon: vertex[0],
      lat: vertex[1],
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
    const map = (window as { __gfcE2eFindForecastMap?: () => {
      getLayers: () => { getArray: () => Array<{ getSource?: () => { getFeatures?: () => Array<{
        get?: (key: string) => unknown;
        getGeometry?: () => { getCoordinates?: () => number[][][] | number[][][][] } | undefined;
      }> } | undefined }> };
    } }).__gfcE2eFindForecastMap?.();
    if (!map) return null;
    for (const layer of map.getLayers().getArray()) {
      const features = layer.getSource?.()?.getFeatures?.() ?? [];
      for (const feature of features) {
        if (feature.get?.('probability') !== '2%' || feature.get?.('outlookType') !== 'tornado') continue;
        const coordinates = feature.getGeometry?.()?.getCoordinates?.();
        if (!coordinates) continue;
        const isPolygon =
          Array.isArray(coordinates[0]) &&
          Array.isArray((coordinates[0] as number[][])[0]) &&
          typeof (coordinates[0] as number[][])[0][0] === 'number';
        const firstRing = isPolygon
          ? (coordinates as number[][][])[0]
          : (coordinates as number[][][][])[0]?.[0];
        if (!firstRing?.length) continue;
        return firstRing;
      }
    }
    return null;
  });

/** Reads all outer rings for the seeded tornado feature from autosave (WGS84 lon/lat degrees). */
export const readPersistedOutlookRings = async (page: Page): Promise<number[][][]> =>
  page.evaluate((storageKey) => {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [] as number[][][];
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return [] as number[][][];
    }
    const nested = parsed.forecast as Record<string, unknown> | undefined;
    const forecastCycle = (nested?.forecastCycle ?? parsed.forecastCycle) as Record<string, unknown> | null;
    if (!forecastCycle) return [] as number[][][];
    const days = forecastCycle.days as Record<string, { data?: { tornado?: [string, { geometry?: { type: string; coordinates?: unknown } }[]][] } }> | undefined;
    const features = days?.['1']?.data?.tornado?.[0]?.[1];
    const geometry = features?.[0]?.geometry;
    if (!geometry) return [] as number[][][];
    if (geometry.type === 'Polygon') {
      return (geometry.coordinates as number[][][]).filter((ring) => ring.length > 0);
    }
    if (geometry.type === 'MultiPolygon') {
      return (geometry.coordinates as number[][][][])
        .map((polygon) => polygon[0])
        .filter((ring): ring is number[][] => Array.isArray(ring) && ring.length > 0);
    }
    return [] as number[][][];
  }, FORECAST_STORAGE_KEY);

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
    const rings = await readPersistedOutlookRings(page);
    return allOutlookRingsValid(rings);
  }, { timeout: 15_000 }).toBe(true);
  const rings = await readPersistedOutlookRings(page);
  expect(rings.length).toBeGreaterThan(0);
  for (const ring of rings) {
    expect(ring.length).toBeGreaterThanOrEqual(RING_MIN_POSITIONS);
    expect(ringIsValid(ring)).toBe(true);
  }
};

export const assertNoInvalidPolygonSignals = (consoleErrors: string[]): void => {
  const invalidPolygonPattern =
    /invalid polygon|fewer than 4 points|non-finite coordinat|topologyexception|self-intersection|ring.*not.*closed/i;
  expect(consoleErrors.some((message) => invalidPolygonPattern.test(message))).toBe(false);
};