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

  let dragPoints!: NonNullable<Awaited<ReturnType<typeof readLandmaskSliverVertexDragPoints>>>;
  await expect
    .poll(async () => {
      const next = await readLandmaskSliverVertexDragPoints(
        page,
        LANDMASK_SLIVER_VERTEX_INDEX,
        pixelDx,
        pixelDy,
      );
      if (next) dragPoints = next;
      return next;
    }, { timeout: 15_000 })
    .not.toBeNull();

  if (!dragEndpointsAreFinite(dragPoints)) {
    throw new Error('Invalid drag screen coordinates');
  }

  const { start, end } = dragPoints;
  try {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 20 });
  } finally {
    await page.mouse.up();
  }
};