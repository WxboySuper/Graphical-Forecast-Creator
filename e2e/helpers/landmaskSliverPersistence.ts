import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import type { MultiPolygon, Polygon } from 'geojson';
import { geometryHasOnlyValidRings } from '../../src/utils/outlookPolygonMasking/dropDegenerateClipRings';
import {
  LANDMASK_SLIVER_FEATURE_ID,
  LANDMASK_SLIVER_PROBABILITY,
} from '../fixtures/landmaskSliverOutlook';
import { RING_MIN_POSITIONS, extractRingsFromOutlookGeometry } from './landmaskSliverGeometry';

/** Matches `getAutoSaveStorageKey` for `localTestAccount=premium` on workspace `severe` (see useAutoSave.test). */
export const LANDMASK_SLIVER_FORECAST_STORAGE_KEY = 'forecastData:user-local-test-premium';

type OutlookGeometry = { type?: string; coordinates?: unknown };

export const readPersistedOutlookGeometry = async (page: Page): Promise<OutlookGeometry | null> =>
  page.evaluate(
    ({ storageKey, probability, featureId }) => {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return null;

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        return null;
      }

      const nested = parsed.forecast as Record<string, unknown> | undefined;
      const forecastCycle = (nested?.forecastCycle ?? parsed.forecastCycle) as {
        days?: Record<string, { data?: { tornado?: [string, { geometry?: OutlookGeometry; id?: string }[]][] } }>;
      } | undefined;

      const tornadoBuckets = forecastCycle?.days?.['1']?.data?.tornado;
      if (!Array.isArray(tornadoBuckets)) return null;

      const bucket = tornadoBuckets.find(([bucketProbability]) => bucketProbability === probability);
      const features = bucket?.[1];
      if (!Array.isArray(features) || features.length === 0) return null;

      const match = features.find((feature) => feature?.id === featureId) ?? features[0];
      return match?.geometry ?? null;
    },
    {
      storageKey: LANDMASK_SLIVER_FORECAST_STORAGE_KEY,
      probability: LANDMASK_SLIVER_PROBABILITY,
      featureId: LANDMASK_SLIVER_FEATURE_ID,
    },
  );

export const readPersistedOutlookRings = async (page: Page): Promise<number[][][]> => {
  const geometry = await readPersistedOutlookGeometry(page);
  return extractRingsFromOutlookGeometry(geometry);
};

export const readTornadoRing = async (page: Page): Promise<number[][] | null> => {
  const rings = await readPersistedOutlookRings(page);
  return rings[0] ?? null;
};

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