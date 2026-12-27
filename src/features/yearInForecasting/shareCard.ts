/**
 * Share card renderer and PNG export.
 *
 * The card is drawn directly on a 2D canvas at its final pixel size (story 1080x1920,
 * post 1080x1350) as an offset-print poster: bone paper, aubergine ink, hot magenta and
 * acid lime plates, the custom sliced SHIFT wordmark, and the lucide Cloud brand mark.
 * The on-screen preview and the downloaded PNG come from the same draw function, and
 * export draws synchronously from the current model, so it never waits on a scene animation.
 */
import { YIF_COLORS } from './brand';
import type { CardFormat } from './copyTypes';
import type { BaseMapPaths } from './mapProjection';
import {
  densePanelGap,
  densePanelHeight,
  drawDensePanel,
  drawFooter,
  drawHeader,
  drawMonthsPanel,
  drawShiftVisual,
  drawStatsBand,
  drawTitleBlock,
  footerBandHeight,
  monthsPanelHeight,
  shiftVisualHeight,
  statsBandHeight,
} from './shareCardBlocks';
import { cardMargin, drawParagraph, paintBackground, wrapLines, type Ctx } from './shareCardPaint';
import { CARD_SIZES, type ShareCardModel } from './shareCardModel';

export { CARD_SIZES, buildShareCardModel } from './shareCardModel';
export type { ShareCardModel } from './shareCardModel';

interface CardContext {
  ctx: Ctx;
  model: ShareCardModel;
  width: number;
  height: number;
  map: BaseMapPaths | null;
}

interface SparseNoteOptions {
  ctx: Ctx;
  model: ShareCardModel;
  width: number;
  top: number;
  compact: boolean;
}

/** Height of the sparse disclaimer line block. */
const sparseNoteHeight = ({ ctx, model, width, compact }: Omit<SparseNoteOptions, 'top'>): number => {
  if (!model.deficitLine) return 0;
  const margin = cardMargin({ compact });
  const noteSize = compact ? 19 : 23;
  const lines = wrapLines(ctx, {
    text: model.deficitLine,
    maxWidth: width - margin * 2 - 10,
    size: noteSize,
    weight: 500,
  });
  return noteSize + lines.length * noteSize * 1.36;
};

/** Gap between the months panel and the sparse disclaimer line. */
const sparseNoteGap = ({ compact }: { compact: boolean }): number => (compact ? 12 : 18);

/** Draws the sparse-data disclaimer line under the months panel and returns its bottom. */
const drawSparseNote = ({ ctx, model, width, top, compact }: SparseNoteOptions): number => {
  if (!model.deficitLine) return top;
  const margin = cardMargin({ compact });
  const noteSize = compact ? 19 : 23;
  return drawParagraph(ctx, {
    text: model.deficitLine,
    x: margin,
    y: top + noteSize,
    maxWidth: width - margin * 2 - 10,
    lineHeight: noteSize * 1.36,
    size: noteSize,
    weight: 500,
    color: YIF_COLORS.cardMuted,
  });
};

interface RecapInput {
  ctx: Ctx;
  model: ShareCardModel;
  width: number;
  top: number;
  compact: boolean;
}

/** A year with a hazard mix or a graded day gets the panel row above the months. */
const hasPanelRow = ({ model }: { model: ShareCardModel }): boolean => Boolean(model.hazards || model.graded || model.gradedCount);

/** Dense years get hazard and grade panels; sparse years get a tall month panel and note. */
const drawGradeOnlyPanels = ({ ctx, model, width, top, compact }: RecapInput): number => {
  if (!hasPanelRow({ model })) return drawSparseNote({ ctx, model, width, top, compact });
  const afterPanels = drawDensePanel({ ctx, model, width, top, compact });
  return drawSparseNote({ ctx, model, width, top: afterPanels + sparseNoteGap({ compact }), compact });
};

const gradeOnlyHeight = ({ ctx, model, width, compact }: Omit<RecapInput, 'top'>): number => {
  const note = sparseNoteHeight({ ctx, model, width, compact });
  return hasPanelRow({ model }) ? densePanelHeight({ compact }) + sparseNoteGap({ compact }) + note : note;
};

const drawRecapPanels = ({ ctx, model, width, top, compact }: RecapInput): number => {
  if (model.hasForecastHistory === false) return drawGradeOnlyPanels({ ctx, model, width, top, compact });
  if (hasPanelRow({ model })) {
    const afterPanels = drawDensePanel({ ctx, model, width, top, compact });
    const monthsTop = afterPanels + densePanelGap({ compact });
    return drawMonthsPanel({ ctx, model, width, top: monthsTop, compact });
  }
  const afterMonths = drawMonthsPanel({ ctx, model, width, top, compact });
  const noteTop = afterMonths + sparseNoteGap({ compact });
  return drawSparseNote({ ctx, model, width, top: noteTop, compact });
};

/** Total height of the recap panels for the current data shape. */
const recapHeight = ({ ctx, model, width, compact }: Omit<RecapInput, 'top'>): number => {
  if (model.hasForecastHistory === false) return gradeOnlyHeight({ ctx, model, width, compact });
  const monthsHeight = monthsPanelHeight({ compact });
  if (hasPanelRow({ model })) {
    return densePanelHeight({ compact }) + densePanelGap({ compact }) + monthsHeight;
  }
  return (
    monthsHeight +
    sparseNoteGap({ compact }) +
    sparseNoteHeight({ ctx, model, width, compact })
  );
};

interface FramedCardOptions {
  ctx: Ctx;
  model: ShareCardModel;
  width: number;
  height: number;
  map: BaseMapPaths | null;
  compact: boolean;
  headerTop: number;
  titleTop: number;
}

/** Draws header, title, and the lower blocks with evenly distributed vertical gaps. */
const drawFramedCard = ({
  ctx,
  model,
  width,
  height,
  map,
  compact,
  headerTop,
  titleTop,
}: FramedCardOptions): void => {
  drawHeader({ ctx, model, width, top: headerTop, compact });
  const titleBottom = drawTitleBlock({ ctx, model, width, top: titleTop, compact });
  const footerTop = height - footerBandHeight({ compact });
  const bottomLimit = compact ? 18 : 28;
  const statsHeight = statsBandHeight({ compact });
  const shiftHeight = shiftVisualHeight({ model, width, compact });
  const recap = recapHeight({ ctx, model, width, compact });
  const lowerHeight = shiftHeight + statsHeight + recap;
  const leftover = footerTop - bottomLimit - titleBottom - lowerHeight;
  const gap = Math.max(compact ? 14 : 20, leftover / 4);
  const shiftTop = titleBottom + gap;
  const statsTop = shiftTop + shiftHeight + gap;
  const recapTop = statsTop + statsHeight + gap;
  drawShiftVisual({ ctx, model, width, top: shiftTop, compact, map });
  drawStatsBand({ ctx, model, width, top: statsTop, compact });
  drawRecapPanels({ ctx, model, width, top: recapTop, compact });
};

/** Lays out the 1080x1350 post card. */
const drawPostCard = ({ ctx, model, width, height, map }: CardContext): void => {
  drawFramedCard({ ctx, model, width, height, map, compact: true, headerTop: 28, titleTop: 100 });
};

/** Lays out the 1080x1920 story card. */
const drawStoryCard = ({ ctx, model, width, height, map }: CardContext): void => {
  drawFramedCard({ ctx, model, width, height, map, compact: false, headerTop: 56, titleTop: 154 });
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
    drawPostCard({ ctx, model, width, height, map });
    drawFooter({ ctx, width, height, compact: true });
  } else {
    drawStoryCard({ ctx, model, width, height, map });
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
