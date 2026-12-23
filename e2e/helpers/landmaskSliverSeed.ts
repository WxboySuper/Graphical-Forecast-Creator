import { privacyPolicyAcceptedVersion } from '../testSetup';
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
  ringHasMinDistinctVertices,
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
  if (!ring.every((position) =>
    Array.isArray(position)
    && position.length >= 2
    && Number.isFinite(position[0])
    && Number.isFinite(position[1]))) {
    throw new Error('LANDMASK_SLIVER_SEED_RING must have finite coordinates');
  }
  if (!ringHasMinDistinctVertices(ring)) {
    throw new Error('LANDMASK_SLIVER_SEED_RING must have at least three distinct vertices');
  }
  const [fx, fy] = first;
  const [lx, ly] = last;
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
  const seedIso = LANDMASK_SLIVER_SEED_ISO;
  const forecast: GFCForecastSaveData = {
    version: '1.0.0',
    type: 'forecast-cycle' as const,
    timestamp: seedIso,
    forecastCycle: {
      days: {
        1: {
          day: 1 as const,
          metadata: {
            issueDate: seedIso,
            validDate: seedIso,
            issuanceTime: '1200',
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
      cycleDate: seedIso.slice(0, 10),
    },
    mapView: LANDMASK_SLIVER_MAP_VIEW,
  };

  return createForecastWorkspaceSave('severe', forecast);
};

export const seedLandmaskSliverForecast = async (page: Page): Promise<void> => {
  const forecastData = buildSeededForecast();
  await page.addInitScript(({ payload, storageKey, privacyVersion }) => {
    localStorage.removeItem('forecastData');
    localStorage.removeItem(storageKey);
    localStorage.setItem('gfc-local-beta-bypass', 'true');
    localStorage.setItem('gfc-tos-accepted', '4');
    localStorage.setItem('gfc-privacy-policy-accepted', privacyVersion);
    localStorage.setItem('gfc-telemetry-consent', 'denied');
    localStorage.setItem(storageKey, JSON.stringify(payload));
  }, { payload: forecastData, storageKey: LANDMASK_SLIVER_FORECAST_STORAGE_KEY, privacyVersion: privacyPolicyAcceptedVersion });
};

