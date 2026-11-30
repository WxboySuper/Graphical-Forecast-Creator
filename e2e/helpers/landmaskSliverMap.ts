import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

export {
  assertValidPersistedOutlook,
  readPersistedOutlookRings,
  readTornadoOuterRing,
} from './landmaskSliverPersistence';
export { readTornadoRingFromOpenLayers } from './landmaskSliverOlRead';
export { installLandmaskSliverObservers, teardownLandmaskSliverObservers } from './landmaskSliverObservers';
export { seedLandmaskSliverForecast } from './landmaskSliverSeed';
export { dragLandmaskSliverVertex } from './landmaskSliverDrag';

export const openSevereForecastWithLandMaskTrim = async (page: Page): Promise<void> => {
  // Requires seedLandmaskSliverForecast() before navigation to restore the test outlook.
  await page.goto('/forecast/severe?localBetaBypass=true&localTestAccount=premium', {
    waitUntil: 'domcontentloaded',
  });
  await expect(page.locator('.map-container .ol-viewport')).toBeVisible({ timeout: 20_000 });
  await expect.poll(
    () => page.evaluate(() => {
      const find = (window as unknown as { __gfcE2eFindForecastMap?: () => unknown }).__gfcE2eFindForecastMap;
      return typeof find === 'function' && Boolean(find());
    }),
    { timeout: 20_000, message: 'land-mask e2e forecast map finder not ready' },
  ).toBe(true);

  await page.getByRole('tab', { name: 'Layers', exact: true }).click();
  await page.getByRole('button', { name: 'Trim outlooks to land' }).click();
  await page.getByLabel('Auto-trim while drawing').check();
  await expect(page.getByLabel('Preview trim only')).not.toBeChecked();
  await expect(page.getByLabel('Auto-trim while drawing')).toBeChecked();

  await page.getByRole('tab', { name: 'Draw', exact: true }).click();
  await page.getByRole('button', { name: 'Tor', exact: true }).click();
  await page.getByRole('button', { name: '2%', exact: true }).click();

  const restoreToast = page.getByRole('button', { name: 'Dismiss notification Session restored from auto-save.' });
  await expect(restoreToast).toBeVisible({ timeout: 5_000 });
  await restoreToast.click();
};

export const readLandmaskObservers = async (page: Page): Promise<{ consoleErrors: string[]; overflowed: boolean }> =>
  page.evaluate(() => {
    const bucket = (window as unknown as {
      __gfcE2eLandmask?: { consoleErrors: string[]; overflowed: boolean };
    }).__gfcE2eLandmask;
    if (!bucket) {
      throw new Error('landmask observers not installed; call installLandmaskSliverObservers first');
    }
    return { consoleErrors: bucket.consoleErrors ?? [], overflowed: bucket.overflowed };
  });

export const assertNoInvalidPolygonSignals = (consoleErrors: string[], overflowed: boolean): void => {
  expect(overflowed, 'console error buffer overflowed before assertions').toBe(false);
  expect(consoleErrors.some((message) => message.toLowerCase().includes('invalid polygon, fewer than 4 points'))).toBe(false);
};
