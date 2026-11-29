import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { MIN_RING_POSITIONS } from '../../src/utils/outlookPolygonMasking/dropDegenerateClipRings';
import {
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
  await expect(async () => {
    const snapshot = await readPersistedTornadoAutosaveSnapshot(page);
    expect(snapshot.geometries.length, 'persisted autosave has no tornado geometries').toBeGreaterThan(0);
    for (const [index, geometry] of snapshot.geometries.entries()) {
      expect(geometryIsValidOutlook(geometry), `persisted geometry at index ${index} failed validation`).toBe(true);
      for (const ring of extractRingsFromOutlookGeometry(geometry)) {
        expect(ring.length).toBeGreaterThanOrEqual(MIN_RING_POSITIONS);
      }
    }
  }).toPass({ timeout: 15_000 });
};
