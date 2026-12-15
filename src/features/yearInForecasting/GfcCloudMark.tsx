/**
 * Reuses the real top-bar GFC cloud mark (`BrandMark` from NavbarSections)
 * and renders its exact Lucide Cloud geometry on 2D Canvas PNG exports.
 */
import React from 'react';
import { BrandMark } from '../../components/Layout/NavbarSections';

const LUCIDE_CLOUD_PATH = 'M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9';

/** Renders GFC's real top-bar cloud mark (`app-navbar__brandMark` + Lucide `Cloud`). */
export const GfcCloudMark: React.FC<{
  tone?: 'app' | 'dark' | 'paper';
  compact?: boolean;
}> = ({ tone = 'app', compact = false }) => (
  <BrandMark className={`yif-bm${tone !== 'app' ? ` yif-bm${tone[0]}` : ''}${compact ? ' yif-bmc' : ''}`} />
);

/**
 * Draws the exact `app-navbar__brandMark` rounded square and Lucide `Cloud` icon
 * onto a 2D Canvas context for PNG Share Card exports.
 */
export function drawGfcCloudMarkOnCanvas(
  ctx: CanvasRenderingContext2D,
  posX: number,
  posY: number,
  size: number,
): void {
  const s = size / 38;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(posX, posY, size, size, s * 12);
  ctx.fillStyle = 'rgba(45,212,191,.14)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(45,212,191,.4)';
  ctx.lineWidth = Math.max(1.5, s);
  ctx.stroke();

  const off = s * 10;
  ctx.translate(posX + off, posY + off);
  ctx.scale(s * 0.75, s * 0.75);
  ctx.strokeStyle = '#5EEAD4';
  ctx.lineWidth = 2;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.stroke(new Path2D(LUCIDE_CLOUD_PATH));
  ctx.restore();
}
