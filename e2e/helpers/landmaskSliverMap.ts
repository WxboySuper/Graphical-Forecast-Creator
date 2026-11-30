import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

const SEVERE_FORECAST_PATH = '/forecast/severe';
const SEVERE_FORECAST_QUERY = 'localBetaBypass=true&localTestAccount=premium';
const FORECAST_CONTROLS = {
  layersTab: 'Layers',
  trimOutlooksButton: 'Trim outlooks to land',
  autoTrimCheckbox: 'Auto-trim while drawing',
  previewTrimCheckbox: 'Preview trim only',
  drawTab: 'Draw',
  tornadoButton: 'Tor',
  tornadoProbabilityButton: '2%',
  restoreToast: 'Dismiss notification Session restored from auto-save.',
} as const;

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
  await page.goto(`${SEVERE_FORECAST_PATH}?${SEVERE_FORECAST_QUERY}`, {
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

  await page.getByRole('tab', { name: FORECAST_CONTROLS.layersTab, exact: true }).click();
  await page.getByRole('button', { name: FORECAST_CONTROLS.trimOutlooksButton }).click();
  await page.getByLabel(FORECAST_CONTROLS.autoTrimCheckbox).check();
  await expect(page.getByLabel(FORECAST_CONTROLS.previewTrimCheckbox)).not.toBeChecked();
  await expect(page.getByLabel(FORECAST_CONTROLS.autoTrimCheckbox)).toBeChecked();

  await page.getByRole('tab', { name: FORECAST_CONTROLS.drawTab, exact: true }).click();
  await page.getByRole('button', { name: FORECAST_CONTROLS.tornadoButton, exact: true }).click();
  await page.getByRole('button', { name: FORECAST_CONTROLS.tornadoProbabilityButton, exact: true }).click();

  const restoreToast = page.getByRole('button', { name: FORECAST_CONTROLS.restoreToast });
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
  expect(consoleErrors.some((message) => /invalid polygon/i.test(message))).toBe(false);
};
