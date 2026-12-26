/** Outlook paint for read-only maps: verification and shared forecasts. */
import { Fill, Stroke, Style } from 'ol/style';
import type { OutlookType } from '../../types/outlooks';
import { computeZIndex, getFeatureStyle } from '../../utils/mapStyleUtils';
import { createHatchPattern, resolveFillOpacity, resolveStrokeWidth, toRgbaColor } from './openLayersMapStyles';

interface OutlookStyleDescriptor {
  outlookType: OutlookType;
  probability: string;
  /** The forecaster's opacity for this outlook, 0 to 1. */
  outlookOpacity?: number;
}
const CIG_PREFIX = "CIG";
const CIG_STROKE_COLOR = "#111111";
const CIG_HATCH_STROKE_WIDTH = 1.1;
const CIG_OUTLINE_WIDTH = 1.2;
const CIG_Z_INDEX_BASE = 1000;
const FALLBACK_FILL_COLOR = "#999999";
const FALLBACK_STROKE_COLOR = "#000000";

/** Hatched overlay for a conditional intensity group, stacked above the probabilities. */
const buildCigStyle = (probability: string) => new Style({
  fill: new Fill({
    color: createHatchPattern({ cigLevel: probability, strokeColor: CIG_STROKE_COLOR, strokeWidth: CIG_HATCH_STROKE_WIDTH }) ?? "rgba(0, 0, 0, 0)",
  }),
  stroke: new Stroke({ color: CIG_STROKE_COLOR, width: CIG_OUTLINE_WIDTH }),
  zIndex: CIG_Z_INDEX_BASE + (parseInt(probability.slice(CIG_PREFIX.length), 10) || 0),
});

/** Keeps outlook paint translucent so reports and geographic outlines remain visible. */
export const buildTranslucentOutlookStyle = ({ outlookType, probability, outlookOpacity = 1 }: OutlookStyleDescriptor) => {
  if (probability.startsWith(CIG_PREFIX)) return buildCigStyle(probability);
  const style = getFeatureStyle(outlookType, probability);
  const fillAlpha = Math.min(resolveFillOpacity({ fillOpacity: style.fillOpacity }), 0.42) * Math.min(1, Math.max(0, outlookOpacity));
  return new Style({
    fill: new Fill({ color: toRgbaColor({ color: String(style.fillColor || FALLBACK_FILL_COLOR), alpha: fillAlpha }) }),
    stroke: new Stroke({
      color: toRgbaColor({
        color: String(style.color || FALLBACK_STROKE_COLOR),
        alpha: typeof style.opacity === "number" ? style.opacity : 1,
      }),
      width: resolveStrokeWidth({ weight: style.weight, isTopLayer: false }),
    }),
    zIndex: computeZIndex(outlookType, probability),
  });
};
