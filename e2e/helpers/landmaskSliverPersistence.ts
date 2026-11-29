import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import {
  RING_MIN_POSITIONS,
  extractRingsFromOutlookGeometry,
  pickLargestOuterRingFromOutlookGeometry,
} from './landmaskSliverGeometry';
import { getScopedStorageKey, getStorageScope } from '../../src/utils/storageScope';
import {
  geometryIsValidOutlook,
  LandmaskSliverAutosaveParseError,
  parsePersistedTornadoAutosave,
} from './landmaskSliverAutosave';

/** Same uid as `createLocalTestUser('premium')`; kept in sync by `useAutoSave.test.tsx`. */
export const LANDMASK_SLIVER_USER_ID = 'local-test-premium';
/** Matches `getAutoSaveStorageKey(LANDMASK_SLIVER_USER_ID, 'severe')` without importing useAutoSave (Playwright bundle). */
export const LANDMASK_SLIVER_FORECAST_STORAGE_KEY = getScopedStorageKey(
  'forecastData',
  getStorageScope(LANDMASK_SLIVER_USER_ID),
);

const readPersistedTornadoAutosaveSnapshot = async (page: Page) => {
  const raw = await page.evaluate((storageKey) => {
    try {
      return localStorage.getItem(storageKey);
    } catch {
      return null;
    }
  }, LANDMASK_SLIVER_FORECAST_STORAGE_KEY);
  return parsePersistedTornadoAutosave(raw);
};

type OutlookGeometry = ReturnType<typeof parsePersistedTornadoAutosave>['geometries'][number];

export const readPersistedTornadoGeometries = async (page: Page): Promise<OutlookGeometry[]> =>
  (await readPersistedTornadoAutosaveSnapshot(page)).geometries;

export const readPersistedOutlookGeometry = async (page: Page): Promise<OutlookGeometry | null> =>
  (await readPersistedTornadoAutosaveSnapshot(page)).primary;

export const readPersistedOutlookRings = async (page: Page): Promise<number[][][]> => {
  const geometry = await readPersistedOutlookGeometry(page);
  return extractRingsFromOutlookGeometry(geometry);
};

/** Reads the same outer ring OpenLayers drag uses (largest piece after trim). */
export const readTornadoOuterRing = async (page: Page): Promise<number[][] | null> => {
  const geometry = await readPersistedOutlookGeometry(page);
  return pickLargestOuterRingFromOutlookGeometry(geometry);
};

export const assertValidPersistedOutlook = async (page: Page): Promise<void> => {
  let snapshot = await readPersistedTornadoAutosaveSnapshot(page);
  await expect.poll(async () => {
    try {
      snapshot = await readPersistedTornadoAutosaveSnapshot(page);
      return (
        snapshot.geometries.length > 0
        && snapshot.geometries.every((geometry) => {
          try {
            return geometryIsValidOutlook(geometry);
          } catch {
            return false;
          }
        })
      );
    } catch (error) {
      if (error instanceof LandmaskSliverAutosaveParseError) throw error;
      return false;
    }
  }, { timeout: 15_000 }).toBe(true);
  const { geometries } = snapshot;
  expect(geometries.length).toBeGreaterThan(0);
  for (const geometry of geometries) {
    expect(geometryIsValidOutlook(geometry)).toBe(true);
    for (const ring of extractRingsFromOutlookGeometry(geometry)) {
      expect(ring.length).toBeGreaterThanOrEqual(RING_MIN_POSITIONS);
    }
  }
};
