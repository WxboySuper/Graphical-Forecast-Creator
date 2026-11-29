import { expect, type Page } from '@playwright/test';
import {
  LANDMASK_SLIVER_VERTEX_DRAG_PIXEL_OFFSET,
  LANDMASK_SLIVER_VERTEX_INDEX,
} from '../fixtures/landmaskSliverOutlook';
import type { E2eForecastMap } from './e2eForecastMap';
import { readTornadoRingFromOpenLayers } from './landmaskSliverOlRead';

// @codescene(disable:"Complex Method", disable:"Complex Conditional")
export const dragLandmaskSliverVertex = async (page: Page): Promise<void> => {
  const panButton = page.getByRole('button', { name: 'Pan map' });
  await expect(panButton).toBeVisible();
  await panButton.click();

  let mapRing!: number[][];
  await expect
    .poll(async () => {
      const ring = await readTornadoRingFromOpenLayers(page);
      if (!ring || ring.length <= LANDMASK_SLIVER_VERTEX_INDEX) return null;
      const candidate = ring[LANDMASK_SLIVER_VERTEX_INDEX];
      if (
        !Array.isArray(candidate)
        || candidate.length < 2
        || !Number.isFinite(candidate[0])
        || !Number.isFinite(candidate[1])
      ) {
        return null;
      }
      mapRing = ring;
      return ring;
    }, { timeout: 15_000 })
    .not.toBeNull();
  const vertex = mapRing[LANDMASK_SLIVER_VERTEX_INDEX];
  if (
    !Array.isArray(vertex)
    || vertex.length < 2
    || !Number.isFinite(vertex[0])
    || !Number.isFinite(vertex[1])
  ) {
    throw new Error('Map ring vertex has invalid coordinates');
  }

  const [pixelDx, pixelDy] = LANDMASK_SLIVER_VERTEX_DRAG_PIXEL_OFFSET;
  const mercatorX = vertex[0];
  const mercatorY = vertex[1];

  type DragPoints = { start: { x: number; y: number }; end: { x: number; y: number } };
  let dragPoints!: DragPoints;
  await expect
    .poll(async () => {
      const next = await page.evaluate(
        ({ x, y, pixelDx: dx, pixelDy: dy }) => {
          const map = (window as { __gfcE2eFindForecastMap?: () => E2eForecastMap }).__gfcE2eFindForecastMap?.();
          if (!map) return null;
          const pixel = map.getPixelFromCoordinate([x, y]);
          if (!pixel || pixel.length < 2 || !Number.isFinite(pixel[0]) || !Number.isFinite(pixel[1])) {
            return null;
          }
          const rect = map.getTargetElement().getBoundingClientRect();
          const startPoint = { x: rect.left + pixel[0], y: rect.top + pixel[1] };
          return { start: startPoint, end: { x: startPoint.x + dx, y: startPoint.y + dy } };
        },
        { x: mercatorX, y: mercatorY, pixelDx, pixelDy },
      );
      if (next) dragPoints = next;
      return next;
    }, { timeout: 15_000 })
    .not.toBeNull();
  const { start, end } = dragPoints;
  if (
    !Number.isFinite(start.x)
    || !Number.isFinite(start.y)
    || !Number.isFinite(end.x)
    || !Number.isFinite(end.y)
  ) {
    throw new Error('Invalid drag screen coordinates');
  }

  try {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 20 });
  } finally {
    await page.mouse.up();
  }
};
