import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import {
  LANDMASK_SLIVER_MAP_VIEW,
  LANDMASK_SLIVER_SEED_RING,
  LANDMASK_SLIVER_VERTEX_DRAG_METERS,
  LANDMASK_SLIVER_VERTEX_INDEX,
} from '../fixtures/landmaskSliverOutlook';

const RING_MIN_POSITIONS = 4;

export type SentryCapture = { message: string; tag?: string };

const buildSeededForecast = () => {
  const today = new Date().toISOString();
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
  interface WindowWithE2eLandmask extends Window {
    __gfcE2eLandmask?: { consoleErrors: string[]; sentryEvents: { message: string; tag?: string }[] };
  }
  const globalWindow = window as WindowWithE2eLandmask;
    globalWindow.__gfcE2eLandmask = { consoleErrors: [], sentryEvents: [] };
    window.addEventListener('error', (event) => {
      globalWindow.__gfcE2eLandmask?.consoleErrors.push(event.message);
    });
    window.addEventListener('unhandledrejection', (event) => {
      const reason = event.reason instanceof Error ? event.reason.message : String(event.reason);
      globalWindow.__gfcE2eLandmask?.consoleErrors.push(reason);
    });
    const originalConsoleError = console.error.bind(console);
    console.error = (...args: unknown[]) => {
      globalWindow.__gfcE2eLandmask?.consoleErrors.push(
        args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '),
      );
      originalConsoleError(...args);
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
    localStorage.setItem('forecastData', serialized);
    localStorage.setItem('forecastData:user-local-test-premium', serialized);
    localStorage.setItem('forecastData:anonymous', serialized);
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

  await page.getByRole('tab', { name: 'Draw', exact: true }).click();
  await page.getByRole('button', { name: 'Tor', exact: true }).click();
  await page.getByRole('button', { name: '2%', exact: true }).click();
  await hookSentryCapture(page);
  await page.getByRole('button', { name: 'Dismiss notification Session restored from auto-save.' }).click({
    timeout: 3_000,
  }).catch(() => undefined);
};

const earthRadius = 6378137;

export const hookSentryCapture = async (page: Page): Promise<void> => {
  await page.evaluate(async () => {
    const bucket = (window as unknown as { __gfcE2eLandmask?: { sentryEvents: { message: string; tag?: string }[] } })
      .__gfcE2eLandmask;
    if (!bucket) return;
    try {
      const sentry = await import('@sentry/react');
      const original = sentry.captureException;
      sentry.captureException = (exception, captureContext) => {
        const tags =
          captureContext && typeof captureContext === 'object' && 'tags' in captureContext
            ? (captureContext as { tags?: Record<string, string> }).tags
            : undefined;
        bucket.sentryEvents.push({
          message: exception instanceof Error ? exception.message : String(exception),
          tag: tags?.featureOperation,
        });
        return original(exception, captureContext);
      };
    } catch {
      // Local dev may not initialize Sentry; console/unhandled observers still apply.
    }
  });
};

export const dragLandmaskSliverVertex = async (page: Page): Promise<void> => {
  await page.getByRole('button', { name: 'Pan map' }).click();

  const ring = await readTornadoRing(page);
  const vertex = ring[LANDMASK_SLIVER_VERTEX_INDEX];
  if (!vertex) throw new Error('Seed ring vertex missing');

  const [dragX, dragY] = LANDMASK_SLIVER_VERTEX_DRAG_METERS;
  const deltaDegrees = [
    (dragX / earthRadius) * (180 / Math.PI),
    (dragY / earthRadius) * (180 / Math.PI),
  ] as const;

  const [start, end] = await page.evaluate(
    ({ lon, lat, lon2, lat2 }) => {
      const helpers = (() => {
        type OlMap = {
          getPixelFromCoordinate: (coordinate: number[]) => number[] | undefined;
          getTargetElement: () => HTMLElement;
        };
        const isMap = (candidate: unknown): candidate is OlMap =>
          Boolean(
            candidate &&
              typeof candidate === 'object' &&
              'getPixelFromCoordinate' in candidate &&
              typeof (candidate as OlMap).getPixelFromCoordinate === 'function',
          );
        const findForecastMap = (): OlMap => {
          const target = document.querySelector('.map-container > div');
          const fiberKey = target && Object.keys(target).find((key) => key.startsWith('__reactFiber'));
          const fiber = fiberKey ? (target as unknown as Record<string, unknown>)[fiberKey] : null;
          if (!fiber || typeof fiber !== 'object') throw new Error('OpenLayers map target fiber missing');
          type FiberNode = {
            child?: FiberNode;
            sibling?: FiberNode;
            return?: FiberNode;
            memoizedState?: unknown;
            stateNode?: unknown;
          };
          const queue: FiberNode[] = [fiber as FiberNode];
          const seen = new Set<FiberNode>();
          while (queue.length) {
            const node = queue.shift();
            if (!node || seen.has(node)) continue;
            seen.add(node);
            let state = node.memoizedState;
            while (state && typeof state === 'object') {
              const memo = (state as { memoizedState?: unknown }).memoizedState;
              if (isMap(memo) || isMap((memo as { current?: unknown } | null)?.current)) {
                return (isMap(memo) ? memo : (memo as { current: OlMap }).current) as OlMap;
              }
              state = (state as { next?: unknown }).next;
            }
            if (node.child) queue.push(node.child);
            if (node.sibling) queue.push(node.sibling);
            if (node.return) queue.push(node.return);
          }
          throw new Error('OpenLayers forecast map ref not found');
        };
        const earthRadiusMeters = 6378137;
        const toPageCoordinate = (lonDeg: number, latDeg: number) => {
          const map = findForecastMap();
          const x = earthRadiusMeters * ((lonDeg * Math.PI) / 180);
          const y = earthRadiusMeters * Math.log(Math.tan(Math.PI / 4 + ((latDeg * Math.PI) / 180) / 2));
          const pixel = map.getPixelFromCoordinate([x, y]);
          if (!pixel) throw new Error('Vertex is off-screen');
          const rect = map.getTargetElement().getBoundingClientRect();
          return { x: rect.left + pixel[0], y: rect.top + pixel[1] };
        };
        return { toPageCoordinate };
      })();
      return [helpers.toPageCoordinate(lon, lat), helpers.toPageCoordinate(lon2, lat2)];
    },
  {
    lon: vertex[0],
    lat: vertex[1],
    lon2: vertex[0] + deltaDegrees[0],
    lat2: vertex[1] + deltaDegrees[1],
  },
);

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 20 });
  await page.mouse.up();
};

type OlFeatureLike = {
  get?: (key: string) => unknown;
  getGeometry?: () => { getCoordinates?: () => number[][][] } | undefined;
};

type OlLayerLike = { getSource?: () => { getFeatures?: () => OlFeatureLike[] } | undefined };

type OlMapLike = { getLayers: () => { getArray: () => OlLayerLike[] } };

export const readTornadoRingFromOpenLayers = async (page: Page): Promise<number[][] | null> =>
  page.evaluate(() => {
    const target = document.querySelector('.map-container > div');
    const fiberKey = target && Object.keys(target).find((key) => key.startsWith('__reactFiber'));
    const fiber = fiberKey ? (target as unknown as Record<string, unknown>)[fiberKey] : null;
    if (!fiber || typeof fiber !== 'object') return null;
    type FiberNode = { child?: FiberNode; sibling?: FiberNode; return?: FiberNode; memoizedState?: unknown };
    const queue: FiberNode[] = [fiber as FiberNode];
    const seen = new Set<FiberNode>();
    const isMap = (candidate: unknown): candidate is OlMapLike =>
      Boolean(candidate && typeof candidate === 'object' && 'getLayers' in candidate);
    const readRing = (map: OlMapLike): number[][] | null => {
      for (const layer of map.getLayers().getArray()) {
        const features = layer.getSource?.()?.getFeatures?.() ?? [];
        for (const feature of features) {
          if (feature.get?.('probability') !== '2%' || feature.get?.('outlookType') !== 'tornado') continue;
          const coordinates = feature.getGeometry?.()?.getCoordinates?.();
          if (!coordinates?.[0]) continue;
          return coordinates[0];
        }
      }
      return null;
    };
    while (queue.length) {
      const node = queue.shift();
      if (!node || seen.has(node)) continue;
      seen.add(node);
      let state = node.memoizedState;
      while (state && typeof state === 'object') {
        const memo = (state as { memoizedState?: unknown }).memoizedState;
        const mapCandidate = isMap(memo) ? memo : (memo as { current?: unknown } | null)?.current;
        if (isMap(mapCandidate)) {
          const ring = readRing(mapCandidate);
          if (ring) return ring;
        }
        state = (state as { next?: unknown }).next;
      }
      if (node.child) queue.push(node.child);
      if (node.sibling) queue.push(node.sibling);
      if (node.return) queue.push(node.return);
    }
    return null;
  });

const FORECAST_STORAGE_KEY = 'forecastData:user-local-test-premium';

export const readTornadoRing = async (page: Page): Promise<number[][]> => {
  return page.evaluate((preferredKey) => {
    const keys = [preferredKey, 'forecastData'];
    const allKeys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).filter(
      (key): key is string => Boolean(key?.startsWith('forecastData')),
    );
    const ordered = [...new Set([...keys, ...allKeys])];
    let forecastCycle: Record<string, unknown> | null = null;
    for (const key of ordered) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const nested = parsed.forecast as Record<string, unknown> | undefined;
      forecastCycle = (nested?.forecastCycle ?? parsed.forecastCycle) as Record<string, unknown> | null;
      if (forecastCycle) break;
    }
    if (!forecastCycle) throw new Error('forecastData missing');
    const days = forecastCycle.days as Record<string, { data?: { tornado?: [string, { geometry?: { type: string; coordinates?: number[][][] } }[]][] } }> | undefined;
    const features = days?.['1']?.data?.tornado?.[0]?.[1];
    const geometry = features?.[0]?.geometry;
    if (!geometry || geometry.type !== 'Polygon' || !geometry.coordinates?.[0]) {
      throw new Error('Expected seeded tornado polygon');
    }
    return geometry.coordinates[0];
  }, FORECAST_STORAGE_KEY);
};

export const readLandmaskObservers = async (page: Page): Promise<{
  consoleErrors: string[];
  sentryEvents: SentryCapture[];
}> =>
  page.evaluate(() => {
    const bucket = (window as unknown as { __gfcE2eLandmask?: { consoleErrors: string[]; sentryEvents: SentryCapture[] } }).__gfcE2eLandmask;
    return {
      consoleErrors: bucket?.consoleErrors ?? [],
      sentryEvents: bucket?.sentryEvents ?? [],
    };
  });

export const assertValidPersistedOutlook = async (page: Page): Promise<void> => {
  await expect
    .poll(async () => {
      const ring = await readTornadoRing(page);
      return ring.length >= RING_MIN_POSITIONS && ring.every((position) => position.length >= 2);
    }, { timeout: 10_000 })
    .toBe(true);
  const ring = await readTornadoRing(page);
  expect(ring.length).toBeGreaterThanOrEqual(RING_MIN_POSITIONS);
};

export const assertNoInvalidPolygonSignals = (
  consoleErrors: string[],
  sentryEvents: SentryCapture[],
): void => {
  const invalidPolygonPattern = /invalid polygon.*fewer than 4 points/i;
  expect(consoleErrors.some((message) => invalidPolygonPattern.test(message))).toBe(false);
  expect(sentryEvents.some((event) => invalidPolygonPattern.test(event.message))).toBe(false);
};