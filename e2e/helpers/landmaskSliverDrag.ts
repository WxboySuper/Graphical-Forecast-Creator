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

// @codescene(disable:"Large Method", disable:"Complex Method")
export const dragLandmaskSliverVertex = async (page: Page): Promise<void> => {
  const panButton = page.getByRole('button', { name: 'Pan map' });
  await expect(panButton).toBeVisible();
  await panButton.click();

  const [pixelDx, pixelDy] = LANDMASK_SLIVER_VERTEX_DRAG_PIXEL_OFFSET;

  let dragPoints: LandmaskSliverVertexDragPoints | null = null;
  let dragPollHint = 'map or tornado feature not ready';
  await expect
    .poll(async () => {
      dragPoints = await readLandmaskSliverVertexDragPoints(
        page,
        LANDMASK_SLIVER_VERTEX_INDEX,
        pixelDx,
        pixelDy,
      );
      if (!dragPoints) {
        dragPollHint = await page.evaluate(
          () => (window as Window & { __gfcE2eLastDragError?: string }).__gfcE2eLastDragError
            ?? 'map or tornado feature not ready',
        );
      }
      return dragPoints;
    }, { timeout: 15_000 })
    .not.toBeNull();

  if (!dragPoints) {
    throw new Error(`Timed out waiting for land-mask sliver vertex drag points (${dragPollHint})`);
  }

  const resolvedDragPoints: LandmaskSliverVertexDragPoints = dragPoints;
  if (!dragEndpointsAreFinite(resolvedDragPoints)) {
    throw new Error('Invalid drag screen coordinates');
  }

  const { start, end } = resolvedDragPoints;
  try {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 20 });
    await page.mouse.up();
  } catch (error) {
    await page.mouse.up().catch(() => undefined);
    throw error;
  }
  await page.getByRole('button', { name: 'Tor', exact: true }).click();
};