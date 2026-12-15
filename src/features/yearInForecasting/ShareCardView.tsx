/**
 * Pixel-identical 2D Canvas Share Card live preview.
 */
import React, { useEffect, useRef } from 'react';
import { renderShareCardToCanvas, type ShareCardRenderParams } from './ShareCardRenderer';

/** Renders the Share Card canvas preview at exact Story/Post export fidelity. */
export const ShareCardPreview: React.FC<{ card: ShareCardRenderParams }> = ({ card }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (canvasRef.current) {
      renderShareCardToCanvas(canvasRef.current, card);
    }
  }, [card]);

  return (
    <article
      aria-label={`Share card preview (${card.format})`}
      data-testid="yif-share-card-preview"
      data-card-format={card.format}
      className="yif-sca"
    >
      <canvas ref={canvasRef} className="yif-scc" />
      <span className="yif-sr-only">{card.titleResult.title}</span>
      <span className="yif-sr-only">gfcweather.com</span>
    </article>
  );
};
