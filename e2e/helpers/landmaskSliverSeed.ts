import type { Page } from '@playwright/test';
import {
  LANDMASK_SLIVER_FEATURE_ID,
  LANDMASK_SLIVER_MAP_VIEW,
  LANDMASK_SLIVER_PROBABILITY,
  LANDMASK_SLIVER_SEED_RING,
} from '../fixtures/landmaskSliverOutlook';
import { LANDMASK_SLIVER_FORECAST_STORAGE_KEY } from './landmaskSliverPersistence';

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
    // Anonymous scope uses bare `forecastData`; premium local-test account uses scoped key.
    localStorage.setItem('forecastData', serialized);
    localStorage.setItem(storageKey, serialized);
  }, { payload: forecastData, storageKey: LANDMASK_SLIVER_FORECAST_STORAGE_KEY });
};