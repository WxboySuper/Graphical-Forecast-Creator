import { expect, type Page } from '@playwright/test';
import {
  LANDMASK_SLIVER_VERTEX_DRAG_PIXEL_OFFSET,
  LANDMASK_SLIVER_VERTEX_INDEX,
} from '../fixtures/landmaskSliverOutlook';
import { readLandmaskSliverVertexDragPoints, type LandmaskSliverVertexDragPoints } from './landmaskSliverOlRead';

const dragEndpointsAreFinite = ({ start, end }: LandmaskSliverVertexDragPoints): boolean =>
  Number.isFinite(start.x)
  && Number.isFinite(start.y)
  && Number.isFinite(end.x)
  && Number.isFinite(end.y);

const landmaskDragPollMessage = async (page: Page): Promise<string> =>
  page.evaluate(
    () => (window as Window & { __gfcE2eLastDragError?: string }).__gfcE2eLastDragError
      ?? 'map or tornado feature not ready',
  );

const readDragPoints = (
  page: Page,
  pixelDx: number,
  pixelDy: number,
) => readLandmaskSliverVertexDragPoints(page, LANDMASK_SLIVER_VERTEX_INDEX, pixelDx, pixelDy);

// @codescene(disable:"Large Method", disable:"Complex Method")
export const dragLandmaskSliverVertex = async (page: Page): Promise<void> => {
  const panButton = page.getByRole('button', { name: 'Pan map' });
  await expect(panButton).toBeVisible();
  await panButton.click();

  const [pixelDx, pixelDy] = LANDMASK_SLIVER_VERTEX_DRAG_PIXEL_OFFSET;

  let dragPoints: LandmaskSliverVertexDragPoints | null = null;
  try {
    await expect
      .poll(
        async () => {
          const points = await readDragPoints(page, pixelDx, pixelDy);
          if (points !== null && dragEndpointsAreFinite(points)) {
            dragPoints = points;
            return true;
          }
          return false;
        },
        { timeout: 15_000 },
      )
      .toBe(true);
  } catch (error) {
    throw new Error(`land-mask sliver drag points not ready (${await landmaskDragPollMessage(page)})`, {
      cause: error,
    });
  }

  if (dragPoints === null) {
    throw new Error(`Invalid drag screen coordinates (${await landmaskDragPollMessage(page)})`);
  }

  const latestPoints = await readDragPoints(page, pixelDx, pixelDy);
  if (latestPoints === null || !dragEndpointsAreFinite(latestPoints)) {
    throw new Error(`Land-mask drag points changed before input (${await landmaskDragPollMessage(page)})`);
  }
  const viewport = await page.locator('.map-container .ol-viewport').boundingBox();
  const isInsideViewport = (point: { x: number; y: number }): boolean =>
    viewport !== null
    && point.x >= viewport.x
    && point.y >= viewport.y
    && point.x <= viewport.x + viewport.width
    && point.y <= viewport.y + viewport.height;
  if (!isInsideViewport(latestPoints.start) || !isInsideViewport(latestPoints.end)) {
    throw new Error('Land-mask drag points moved outside the map viewport before input');
  }

  const { start, end }: LandmaskSliverVertexDragPoints = latestPoints;
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  try {
    await page.mouse.move(end.x, end.y, { steps: 20 });
  } finally {
    await page.mouse.up();
  }
  const tornadoTool = page.getByRole('button', { name: 'Tor', exact: true });
  await expect(tornadoTool).toBeVisible();
  await tornadoTool.click();
};
