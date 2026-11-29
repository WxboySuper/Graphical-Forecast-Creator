import { expect, type Page } from '@playwright/test';
import {
  LANDMASK_SLIVER_VERTEX_DRAG_PIXEL_OFFSET,
  LANDMASK_SLIVER_VERTEX_INDEX,
} from '../fixtures/landmaskSliverOutlook';
import type { E2eForecastMap } from './e2eForecastMap';
import { readTornadoRingFromOpenLayers } from './landmaskSliverOlRead';

// @codescene(disable:"Complex Method", disable:"Complex Conditional")
export const dragLandmaskSliverVertex = async (page: Page): Promise<void> => {
  await page.getByRole('button', { name: 'Pan map' }).click();

  let mapRing: number[][] | null = null;
  await expect
    .poll(async () => {
      mapRing = await readTornadoRingFromOpenLayers(page);
      if (!mapRing || mapRing.length <= LANDMASK_SLIVER_VERTEX_INDEX) return null;
      const candidate = mapRing[LANDMASK_SLIVER_VERTEX_INDEX];
      if (
        !Array.isArray(candidate)
        || candidate.length < 2
        || !Number.isFinite(candidate[0])
        || !Number.isFinite(candidate[1])
      ) {
        return null;
      }
      return mapRing;
    }, { timeout: 15_000 })
    .not.toBeNull();
  if (!mapRing) throw new Error('Map ring missing');
  const vertex = mapRing[LANDMASK_SLIVER_VERTEX_INDEX]!;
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
  let dragPoints: DragPoints | null = null;
  await expect
    .poll(async () => {
      dragPoints = await page.evaluate(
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
      return dragPoints;
    }, { timeout: 15_000 })
    .not.toBeNull();
  if (!dragPoints) throw new Error('Vertex is off-screen');
  const { start, end } = dragPoints;

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 20 });
  await page.mouse.up();
};
