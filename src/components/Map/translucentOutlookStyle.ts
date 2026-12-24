/** Outlook paint for read-only maps: verification and shared forecasts. */
import { Fill, Stroke, Style } from 'ol/style';
import type { OutlookType } from '../../types/outlooks';
import { computeZIndex, getFeatureStyle } from '../../utils/mapStyleUtils';
import { createHatchPattern, resolveFillOpacity, resolveStrokeWidth, toRgbaColor } from './openLayersMapStyles';

interface OutlookStyleDescriptor {
  outlookType: OutlookType;
  probability: string;
}
const CIG_PREFIX = "CIG";
const CIG_STROKE_COLOR = "#111111";
const CIG_HATCH_STROKE_WIDTH = 1.1;
const CIG_OUTLINE_WIDTH = 1.2;
const CIG_Z_INDEX_BASE = 1000;
const FALLBACK_FILL_COLOR = "#999999";
const FALLBACK_STROKE_COLOR = "#000000";

/** Keeps outlook paint translucent so reports and geographic outlines remain visible. */
export const buildTranslucentOutlookStyle = ({ outlookType, probability }: OutlookStyleDescriptor) => {
  const style = getFeatureStyle(outlookType, probability);
  const isCig = probability.startsWith(CIG_PREFIX);
  const fillOpacity = Math.min(resolveFillOpacity({ fillOpacity: style.fillOpacity }), 0.42);
  const fillColor = toRgbaColor({ color: String(style.fillColor || FALLBACK_FILL_COLOR), alpha: fillOpacity });
  const strokeColor = toRgbaColor({
    color: String(style.color || FALLBACK_STROKE_COLOR),
    alpha: typeof style.opacity === "number" ? style.opacity : 1,
  });
  return new Style({
    fill: new Fill({
      color: isCig
        ? createHatchPattern({ cigLevel: probability, strokeColor: CIG_STROKE_COLOR, strokeWidth: CIG_HATCH_STROKE_WIDTH }) ?? "rgba(0, 0, 0, 0)"
        : fillColor,
    }),
    stroke: new Stroke({
      color: isCig ? CIG_STROKE_COLOR : strokeColor,
      width: isCig ? CIG_OUTLINE_WIDTH : resolveStrokeWidth({ weight: style.weight, isTopLayer: false }),
    }),
    zIndex: isCig ? CIG_Z_INDEX_BASE + (parseInt(probability.slice(CIG_PREFIX.length), 10) || 0) : computeZIndex(outlookType, probability),
  });
};
