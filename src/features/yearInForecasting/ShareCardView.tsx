/**
 * Pixel-identical 2D Canvas Share Card live preview.
 */
import React, { useEffect, useRef } from 'react';
import type { ProjectedBoundaries } from './geoMap';
import { renderShareCardToCanvas } from './ShareCardRenderer';
import type { ForecasterTitleResult, RecapDerivedMetrics, ShareCardFormat, YearInForecastingData, YearRecapVoice } from './types';

/** Renders the Share Card canvas preview at exact Story/Post export fidelity. */
export const ShareCardPreview: React.FC<{
  format: ShareCardFormat;
  data: YearInForecastingData;
  metrics: RecapDerivedMetrics;
  titleResult: ForecasterTitleResult;
  voice: YearRecapVoice;
  boundaries: ProjectedBoundaries | null;
}> = ({ format, data, metrics, titleResult, voice, boundaries }) => {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (ref.current) renderShareCardToCanvas(ref.current, { format, data, metrics, titleResult, voice, boundaries });
  }, [format, data, metrics, titleResult, voice, boundaries]);

  return (
    <article
      aria-label={`Share card preview (${format})`}
      data-testid="yif-share-card-preview"
      data-card-format={format}
      className="yif-sc-article"
    >
      <canvas ref={ref} className="yif-sc-canvas" />
      <span className="yif-sr-only">{titleResult.title}</span>
      <span className="yif-sr-only">gfcweather.com</span>
    </article>
  );
};
