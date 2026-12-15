/**
 * Share card renderer and PNG export.
 *
 * The card is drawn directly on a 2D canvas at its final pixel size (story 1080x1920,
 * post 1080x1350). The on-screen preview and the downloaded PNG come from the same draw
 * function, and export draws synchronously from the current model, so it never waits on a
 * scene animation. Drawing blocks live in `shareCardBlocks.ts`, the map tile in
 * `shareCardTile.ts`, and the low-level paint helpers in `shareCardPaint.ts`.
 */
import { YIF_COLORS } from './brand';
import type { CardFormat } from './copyTypes';
import type { BaseMapPaths } from './mapProjection';
import {
  drawDensePanel,
  drawFooter,
  drawHeader,
  drawMonthsPanel,
  drawShiftVisual,
  drawStatsBand,
  drawTitleBlock,
} from './shareCardBlocks';
import { cardMargin, drawParagraph, paintBackground, type Ctx } from './shareCardPaint';
import { CARD_SIZES, type ShareCardModel } from './shareCardModel';

export { CARD_SIZES, buildShareCardModel } from './shareCardModel';
export type { ShareCardModel } from './shareCardModel';

interface CardContext {
  ctx: Ctx;
  model: ShareCardModel;
  width: number;
  map: BaseMapPaths | null;
}

interface SparseNoteOptions {
  ctx: Ctx;
  model: ShareCardModel;
  width: number;
  top: number;
  compact: boolean;
}

/** Draws the sparse-data disclaimer line under the months panel. */
const drawSparseNote = ({ ctx, model, width, top, compact }: SparseNoteOptions): void => {
  if (!model.deficitLine) return;
  const margin = cardMargin({ compact });
  const noteSize = compact ? 21 : 26;
  drawParagraph(ctx, {
    text: model.deficitLine,
    x: margin,
    y: top,
    maxWidth: width - margin * 2 - 20,
    lineHeight: noteSize * 1.35,
    size: noteSize,
    weight: 500,
    color: YIF_COLORS.cardMuted,
  });
};

/** Draws the dense recap panels, or the sparse months panel plus note. */
const drawRecapPanel = ({
  ctx,
  model,
  width,
  top,
  compact,
}: {
  ctx: Ctx;
  model: ShareCardModel;
  width: number;
  top: number;
  compact: boolean;
}): void => {
  if (model.hazards) {
    drawDensePanel({ ctx, model, width, top, compact });
    return;
  }
  const end = drawMonthsPanel({ ctx, model, width, top, compact, tall: true });
  drawSparseNote({ ctx, model, width, top: end + (compact ? 34 : 44), compact });
};

/** Lays out the 1080x1350 post card. */
const drawPostCard = ({ ctx, model, width, map }: CardContext): void => {
  drawHeader({ ctx, model, width, top: 44, compact: true });
  let y = drawTitleBlock({ ctx, model, width, top: 124, compact: true });
  y = drawShiftVisual({ ctx, model, width, top: y + 14, compact: true, map });
  y = drawStatsBand({ ctx, model, width, top: y + 12, compact: true });
  drawRecapPanel({ ctx, model, width, top: y + 10, compact: true });
};

/** Lays out the 1080x1920 story card. */
const drawStoryCard = ({ ctx, model, width, map }: CardContext): void => {
  drawHeader({ ctx, model, width, top: 80, compact: false });
  let y = drawTitleBlock({ ctx, model, width, top: 228, compact: false });
  y = drawShiftVisual({ ctx, model, width, top: y + 26, compact: false, map });
  y = drawStatsBand({ ctx, model, width, top: y + 14, compact: false });
  drawRecapPanel({ ctx, model, width, top: y + 16, compact: false });
};

/** Draws the full share card into a 2D context sized to the canvas. */
export const drawShareCard = (
  ctx: Ctx,
  model: ShareCardModel,
  format: CardFormat,
  map: BaseMapPaths | null,
): void => {
  const { width, height } = CARD_SIZES[format];
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  paintBackground(ctx, { width, height });
  if (format === 'post') {
    drawPostCard({ ctx, model, width, map });
    drawFooter({ ctx, width, height, compact: true });
  } else {
    drawStoryCard({ ctx, model, width, map });
    drawFooter({ ctx, width, height, compact: false });
  }
  ctx.restore();
};

/** Resizes the canvas to the format's pixel size and draws the card. */
export const renderShareCardToCanvas = (
  canvas: HTMLCanvasElement,
  model: ShareCardModel,
  format: CardFormat,
  map: BaseMapPaths | null,
): boolean => {
  const { width, height } = CARD_SIZES[format];
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  drawShareCard(ctx, model, format, map);
  return true;
};

/** File name used by the download button. */
export const shareCardFileName = (format: CardFormat, year: number): string =>
  `gfc-${year}-year-in-forecasting-${format}.png`;

/** Renders the current model to an offscreen canvas and resolves a PNG blob. Never waits on animation. */
export const exportShareCardPng = (
  model: ShareCardModel,
  format: CardFormat,
  map: BaseMapPaths | null,
): Promise<Blob | null> => {
  const canvas = document.createElement('canvas');
  if (!renderShareCardToCanvas(canvas, model, format, map)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
};
