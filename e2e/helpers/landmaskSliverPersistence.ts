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
  parsePersistedTornadoAutosave,
} from './landmaskSliverAutosave';
import type { OutlookGeometry } from './landmaskSliverAutosaveTypes';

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
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`localStorage.getItem failed: ${detail}`);
    }
  }, LANDMASK_SLIVER_FORECAST_STORAGE_KEY);
  return parsePersistedTornadoAutosave(raw);
};

export const readPersistedTornadoGeometries = async (page: Page): Promise<OutlookGeometry[]> =>
  (await readPersistedTornadoAutosaveSnapshot(page)).geometries;

export const readPersistedOutlookGeometry = async (page: Page): Promise<OutlookGeometry | null> =>
  (await readPersistedTornadoAutosaveSnapshot(page)).primary;

export const readPersistedOutlookRings = async (page: Page): Promise<number[][][]> => {
  const geometry = await readPersistedOutlookGeometry(page);
  if (!geometry) return [];
  return extractRingsFromOutlookGeometry(geometry);
};

/** Reads the same outer ring OpenLayers drag uses (largest piece after trim). */
export const readTornadoOuterRing = async (page: Page): Promise<number[][] | null> => {
  const geometry = await readPersistedOutlookGeometry(page);
  if (!geometry) return null;
  return pickLargestOuterRingFromOutlookGeometry(geometry);
};

export const assertValidPersistedOutlook = async (page: Page): Promise<void> => {
  let lastFailure: string | undefined;
  await expect.poll(async () => {
    try {
      const snapshot = await readPersistedTornadoAutosaveSnapshot(page);
      if (snapshot.geometries.length === 0) {
        lastFailure = 'persisted autosave has no tornado geometries';
        return false;
      }
      const invalidIndex = snapshot.geometries.findIndex((geometry) => !geometryIsValidOutlook(geometry));
      if (invalidIndex >= 0) {
        lastFailure = `persisted geometry at index ${invalidIndex} failed validation`;
        return false;
      }
      lastFailure = undefined;
      return true;
    } catch (error) {
      lastFailure = error instanceof Error ? error.message : String(error);
      return false;
    }
  }, {
    timeout: 15_000,
    message: lastFailure ?? 'persisted outlook not valid',
  }).toBe(true);
  const { geometries } = await readPersistedTornadoAutosaveSnapshot(page);
  expect(geometries.length).toBeGreaterThan(0);
  for (const geometry of geometries) {
    expect(geometryIsValidOutlook(geometry)).toBe(true);
    for (const ring of extractRingsFromOutlookGeometry(geometry)) {
      expect(ring.length).toBeGreaterThanOrEqual(RING_MIN_POSITIONS);
    }
  }
};
