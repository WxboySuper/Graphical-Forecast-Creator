import type { Page } from '@playwright/test';
import {
  LANDMASK_SLIVER_FEATURE_ID,
  LANDMASK_SLIVER_MAP_VIEW,
  LANDMASK_SLIVER_PROBABILITY,
  LANDMASK_SLIVER_SEED_RING,
} from '../fixtures/landmaskSliverOutlook';
import type { GFCForecastSaveData } from '../../src/types/outlooks';
import { createForecastWorkspaceSave } from '../../src/utils/forecastWorkspaceEnvelope';
import {
  MIN_RING_POSITIONS,
  RING_COORDINATE_EPSILON,
} from '../../src/utils/outlookPolygonMasking/dropDegenerateClipRings';
import { LANDMASK_SLIVER_FORECAST_STORAGE_KEY } from './landmaskSliverPersistence';

const assertSeedRingIsClosed = (ring: typeof LANDMASK_SLIVER_SEED_RING): void => {
  if (ring.length < MIN_RING_POSITIONS) {
    throw new Error('LANDMASK_SLIVER_SEED_RING must have at least four positions');
  }
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (!first || !last) {
    throw new Error('LANDMASK_SLIVER_SEED_RING must have positions');
  }
  const [fx, fy] = first;
  const [lx, ly] = last;
  if (!Number.isFinite(fx) || !Number.isFinite(fy) || !Number.isFinite(lx) || !Number.isFinite(ly)) {
    throw new Error('LANDMASK_SLIVER_SEED_RING must have finite coordinates');
  }
  if (
    Math.abs(fx - lx) > RING_COORDINATE_EPSILON
    || Math.abs(fy - ly) > RING_COORDINATE_EPSILON
  ) {
    throw new Error('LANDMASK_SLIVER_SEED_RING must be closed');
  }
};

/** Fixed so the seeded autosave does not drift with wall-clock rollover. */
const LANDMASK_SLIVER_SEED_ISO = '2026-01-15T12:00:00.000Z';

const buildSeededForecast = () => {
  assertSeedRingIsClosed(LANDMASK_SLIVER_SEED_RING);
  const today = LANDMASK_SLIVER_SEED_ISO;
  const forecast = {
    version: '1.0.0',
    type: 'forecast-cycle' as const,
    timestamp: today,
    forecastCycle: {
      days: {
        1: {
          day: 1 as const,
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
                LANDMASK_SLIVER_PROBABILITY,
                [
                  {
                    type: 'Feature',
                    id: LANDMASK_SLIVER_FEATURE_ID,
                    properties: {
                      outlookType: 'tornado',
                      probability: LANDMASK_SLIVER_PROBABILITY,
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
      currentDay: 1 as const,
      cycleDate: today.slice(0, 10),
    },
    mapView: LANDMASK_SLIVER_MAP_VIEW,
  };

  return createForecastWorkspaceSave('severe', forecast as unknown as GFCForecastSaveData);
};

export const seedLandmaskSliverForecast = async (page: Page): Promise<void> => {
  const forecastData = buildSeededForecast();
  await page.addInitScript(({ payload, storageKey }) => {
    localStorage.removeItem('forecastData');
    localStorage.removeItem(storageKey);
    localStorage.setItem('gfc-local-beta-bypass', 'true');
    localStorage.setItem('gfc-tos-accepted', '4');
    localStorage.setItem('gfc-privacy-policy-accepted', '4');
    localStorage.setItem('gfc-telemetry-consent', 'denied');
    localStorage.setItem(storageKey, JSON.stringify(payload));
  }, { payload: forecastData, storageKey: LANDMASK_SLIVER_FORECAST_STORAGE_KEY });
};

