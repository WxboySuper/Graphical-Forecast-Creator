import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import {
  LANDMASK_SLIVER_VERTEX_DRAG_PIXEL_OFFSET,
  LANDMASK_SLIVER_VERTEX_INDEX,
} from '../fixtures/landmaskSliverOutlook';
import type { E2eForecastMap } from './e2eForecastMap';
import { installLandmaskSliverObservers } from './landmaskSliverObservers';
import { readTornadoRingFromOpenLayers } from './landmaskSliverOlRead';
import { seedLandmaskSliverForecast } from './landmaskSliverSeed';

export {
  assertValidPersistedOutlook,
  readPersistedOutlookRings,
  readTornadoRing,
} from './landmaskSliverPersistence';
export { readTornadoRingFromOpenLayers } from './landmaskSliverOlRead';
export { installLandmaskSliverObservers } from './landmaskSliverObservers';
export { seedLandmaskSliverForecast } from './landmaskSliverSeed';

export const openSevereForecastWithLandMaskTrim = async (page: Page): Promise<void> => {
  await page.goto('/forecast/severe?localBetaBypass=true&localTestAccount=premium', {
    waitUntil: 'domcontentloaded',
  });
  await expect(page.locator('.map-container .ol-viewport')).toBeVisible({ timeout: 20_000 });

  await page.getByRole('tab', { name: 'Layers', exact: true }).click();
  await page.getByRole('button', { name: 'Trim outlooks to land' }).click();
  await page.getByLabel('Auto-trim while drawing').check();
  await expect(page.getByLabel('Preview trim only')).not.toBeChecked();
  await expect(page.getByLabel('Auto-trim while drawing')).toBeChecked();

  await page.getByRole('tab', { name: 'Draw', exact: true }).click();
  await page.getByRole('button', { name: 'Tor', exact: true }).click();
  await page.getByRole('button', { name: '2%', exact: true }).click();

  const restoreToast = page.getByRole('button', { name: 'Dismiss notification Session restored from auto-save.' });
  await restoreToast.click({ timeout: 5_000 }).catch(() => undefined);
};

export const dragLandmaskSliverVertex = async (page: Page): Promise<void> => {
  await page.getByRole('button', { name: 'Pan map' }).click();

  const mapRing = await readTornadoRingFromOpenLayers(page);
  if (!mapRing) throw new Error('Map ring missing');
  const vertex = mapRing[LANDMASK_SLIVER_VERTEX_INDEX];
  if (!vertex) throw new Error('Map ring vertex missing');

  const [pixelDx, pixelDy] = LANDMASK_SLIVER_VERTEX_DRAG_PIXEL_OFFSET;

  const { start, end } = await page.evaluate(
    ({ mercatorX: x, mercatorY: y, pixelDx: dx, pixelDy: dy }) => {
      const map = (window as { __gfcE2eFindForecastMap?: () => E2eForecastMap }).__gfcE2eFindForecastMap?.();
      if (!map) throw new Error('E2e map finder not installed');
      const pixel = map.getPixelFromCoordinate([x, y]);
      if (!pixel || pixel.length < 2 || !Number.isFinite(pixel[0]) || !Number.isFinite(pixel[1])) {
        throw new Error('Vertex is off-screen');
      }
      const rect = map.getTargetElement().getBoundingClientRect();
      const startPoint = { x: rect.left + pixel[0], y: rect.top + pixel[1] };
      return { start: startPoint, end: { x: startPoint.x + dx, y: startPoint.y + dy } };
    },
    {
      mercatorX: vertex[0],
      mercatorY: vertex[1],
      pixelDx,
      pixelDy,
    },
  );

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 20 });
  await page.mouse.up();
};

export const readLandmaskObservers = async (page: Page): Promise<{ consoleErrors: string[] }> =>
  page.evaluate(() => {
    const bucket = (window as unknown as { __gfcE2eLandmask?: { consoleErrors: string[] } }).__gfcE2eLandmask;
    return { consoleErrors: bucket?.consoleErrors ?? [] };
  });

export const assertNoInvalidPolygonSignals = (consoleErrors: string[]): void => {
  const invalidPolygonPattern =
    /invalid polygon|fewer than 4 points|non-finite coordinat|topologyexception|self-intersection|ring.*not.*closed/i;
  expect(consoleErrors.some((message) => invalidPolygonPattern.test(message))).toBe(false);
};