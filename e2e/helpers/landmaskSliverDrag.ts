import { expect, type Page } from '@playwright/test';
import {
  LANDMASK_SLIVER_VERTEX_DRAG_PIXEL_OFFSET,
  LANDMASK_SLIVER_VERTEX_INDEX,
} from '../fixtures/landmaskSliverOutlook';
import type { E2eForecastMap } from './e2eForecastMap';
import { readTornadoRingFromOpenLayers } from './landmaskSliverOlRead';

type DragPoints = { start: { x: number; y: number }; end: { x: number; y: number } };

const isFiniteMercatorVertex = (value: unknown): value is number[] =>
  Array.isArray(value)
  && value.length >= 2
  && Number.isFinite(value[0])
  && Number.isFinite(value[1]);

type DragMercatorPixels = {
  mercatorX: number;
  mercatorY: number;
  pixelDx: number;
  pixelDy: number;
};

// @codescene(disable:"Complex Conditional")
const computeDragPoints = (
  page: Page,
  drag: DragMercatorPixels,
): Promise<DragPoints | null> =>
  page.evaluate(
    ({ x, y, pixelDx: dx, pixelDy: dy }) => {
      const map = (window as { __gfcE2eFindForecastMap?: () => E2eForecastMap | null }).__gfcE2eFindForecastMap?.();
      if (!map) return null;
      const pixel = map.getPixelFromCoordinate([x, y]);
      if (!pixel || pixel.length < 2) return null;
      if (!Number.isFinite(pixel[0]) || !Number.isFinite(pixel[1])) return null;
      const rect = map.getTargetElement().getBoundingClientRect();
      const startPoint = { x: rect.left + pixel[0], y: rect.top + pixel[1] };
      return { start: startPoint, end: { x: startPoint.x + dx, y: startPoint.y + dy } };
    },
    { x: drag.mercatorX, y: drag.mercatorY, pixelDx: drag.pixelDx, pixelDy: drag.pixelDy },
  );

// @codescene(disable:"Large Method", disable:"Complex Method", disable:"Complex Conditional")
export const dragLandmaskSliverVertex = async (page: Page): Promise<void> => {
  const panButton = page.getByRole('button', { name: 'Pan map' });
  await expect(panButton).toBeVisible();
  await panButton.click();

  let mapRing!: number[][];
  await expect
    .poll(async () => {
      const ring = await readTornadoRingFromOpenLayers(page);
      const vertex = ring?.[LANDMASK_SLIVER_VERTEX_INDEX];
      if (!ring || ring.length <= LANDMASK_SLIVER_VERTEX_INDEX || !isFiniteMercatorVertex(vertex)) {
        return null;
      }
      mapRing = ring;
      return ring;
    }, { timeout: 15_000 })
    .not.toBeNull();

  const vertex = mapRing[LANDMASK_SLIVER_VERTEX_INDEX];
  const [pixelDx, pixelDy] = LANDMASK_SLIVER_VERTEX_DRAG_PIXEL_OFFSET;

  let dragPoints!: DragPoints;
  await expect
    .poll(async () => {
      const next = await computeDragPoints(page, {
        mercatorX: vertex[0],
        mercatorY: vertex[1],
        pixelDx,
        pixelDy,
      });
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