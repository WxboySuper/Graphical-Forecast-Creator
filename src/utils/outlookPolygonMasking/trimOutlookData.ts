/**
 * Outlook polygon trimming helpers. It removes empty or out-of-scope geometry
 * from outlook features according to the selected land-mask strategy.
 */
import type { Feature, Polygon, MultiPolygon } from 'geojson';
import type { OutlookData, OutlookType } from '../../types/outlooks';
import type { CustomLayerCollection } from '../../types/customProducts';
import { isCustomPolygonFeature } from '../../lib/customFeatureValidation';
import type { LandMaskFeature, LandMaskStrategy } from './types';
import { isTrimmedGeometryEmpty, trimOutlookGeometry } from './trimOutlookGeometry';

export interface TrimOutlookDataResult {
  trimmedCount: number;
  removedCount: number;
  failedCount: number;
  skippedCount: number;
  errors: string[];
}

const shouldSkipOutlookFeature = (feature: Feature): boolean => {
  const outlookType = feature.properties?.outlookType as OutlookType | undefined;
  const derivedFrom = feature.properties?.derivedFrom;
  return outlookType === 'categorical' && derivedFrom === 'auto-generated';
};

const createTrimResult = (): TrimOutlookDataResult => ({
  trimmedCount: 0,
  removedCount: 0,
  failedCount: 0,
  skippedCount: 0,
  errors: [],
});

interface TrimContext {
  landMask: LandMaskFeature;
  strategy: LandMaskStrategy;
  result: TrimOutlookDataResult;
  /** Rejects a trimmed feature that could not be saved. */
  isStorable?: (trimmed: Feature) => boolean;
}

/** Records a failed trim, keeping at most five messages. */
const recordFailure = (result: TrimOutlookDataResult, error: string): void => {
  result.failedCount += 1;
  if (result.errors.length < 5) {
    result.errors.push(error);
  }
};

/** Trims one feature. Returns null when nothing of it is left on the mask. */
const trimFeature = <T extends Feature>(feature: T, context: TrimContext): T | null => {
  const { landMask, strategy, result, isStorable } = context;
  if (shouldSkipOutlookFeature(feature)) {
    result.skippedCount += 1;
    return feature;
  }

  const geometry = feature.geometry as Polygon | MultiPolygon;
  if (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') {
    return feature;
  }

  const trimmed = trimOutlookGeometry(geometry, landMask, strategy);
  if (trimmed.error) {
    recordFailure(result, trimmed.error);
    return feature;
  }

  if (isTrimmedGeometryEmpty(trimmed.geometry)) {
    result.removedCount += 1;
    return null;
  }

  const nextFeature = { ...feature, geometry: trimmed.geometry! } as T;
  if (isStorable && !isStorable(nextFeature)) {
    recordFailure(result, 'A trimmed polygon was too complex to save, so it was left unchanged.');
    return feature;
  }

  if (trimmed.removedAreaRatio > 0.001) {
    result.trimmedCount += 1;
  }
  return nextFeature;
};

/**
 * Trims one feature list and returns the features that survive. Shared by
 * standard outlook maps and custom layers so both follow the same rules.
 */
const trimFeatureList = <T extends Feature>(features: T[], context: TrimContext): T[] => (
  features.flatMap((feature) => trimFeature(feature, context) ?? [])
);

/**
 * Mutates outlook maps in place for one day's data.
 * Skips auto-generated categorical polygons. Pass a shared `result` to
 * accumulate counts across the standard maps and custom layers.
 */
export const trimOutlookDataInPlace = (
  outlookData: OutlookData,
  landMask: LandMaskFeature,
  strategy: LandMaskStrategy,
  result: TrimOutlookDataResult = createTrimResult(),
): TrimOutlookDataResult => {
  (Object.keys(outlookData) as OutlookType[]).forEach((outlookType) => {
    const outlookMap = outlookData[outlookType];
    if (!outlookMap) {
      return;
    }

    outlookMap.forEach((features, probability) => {
      const nextFeatures = trimFeatureList(features, { landMask, strategy, result });

      if (nextFeatures.length > 0) {
        outlookMap.set(probability, nextFeatures);
      } else {
        outlookMap.delete(probability);
      }
    });
  });

  return result;
};

/**
 * Mutates each custom layer's features in place. Layers stay in the
 * collection even when all their features are removed.
 */
export const trimCustomLayersInPlace = (
  customLayers: CustomLayerCollection,
  landMask: LandMaskFeature,
  strategy: LandMaskStrategy,
  result: TrimOutlookDataResult = createTrimResult(),
): TrimOutlookDataResult => {
  customLayers.layers.forEach((layer) => {
    // A feature that fails custom validation would drop the whole day's layers on reload.
    layer.features = trimFeatureList(layer.features, { landMask, strategy, result, isStorable: (next) => isCustomPolygonFeature(next) });
  });

  return result;
};

/** True when a day has at least one standard or custom-layer polygon to trim. */
export const hasTrimmableOutlookPolygons = (
  outlookData: OutlookData,
  customLayers?: CustomLayerCollection,
): boolean => {
  const hasStandardPolygons = (Object.keys(outlookData) as OutlookType[]).some(
    (outlookType) => (outlookData[outlookType]?.size ?? 0) > 0,
  );
  if (hasStandardPolygons) {
    return true;
  }

  return (customLayers?.layers ?? []).some((layer) => layer.features.length > 0);
};

export { createTrimResult };

const buildCustomLayerTrimPreviewFeatures = (
  layer: CustomLayerCollection['layers'][number],
  landMask: LandMaskFeature,
  strategy: LandMaskStrategy,
  result: TrimOutlookDataResult,
): Feature[] => layer.features.flatMap((feature, index) => {
  const geometry = feature.geometry as Polygon | MultiPolygon;
  if (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') {
    return [];
  }

  const trimmed = trimOutlookGeometry(geometry, landMask, strategy);
  if (!trimmed.geometry || isTrimmedGeometryEmpty(trimmed.geometry)) {
    return [];
  }

  const trimmedFeature = { ...feature, geometry: trimmed.geometry };
  const isStorable = isCustomPolygonFeature(trimmedFeature, layer.id);
  const previewGeometry = isStorable ? trimmed.geometry : geometry;
  if (!isStorable) {
    recordFailure(result, 'A trimmed custom polygon was too complex to save, so its preview kept the original shape.');
  }

  return [{
    ...feature,
    id: `trim-preview:${String(feature.id ?? `${layer.id}:${index}`)}`,
    geometry: previewGeometry,
    properties: {
      ...feature.properties,
      trimPreview: true,
    },
  }];
});

/** Builds trimmed copies for preview rendering without mutating source data. */
export const buildTrimmedOutlookPreviewFeatures = (
  outlookData: OutlookData,
  landMask: LandMaskFeature,
  strategy: LandMaskStrategy,
  options: { customLayers?: CustomLayerCollection; result?: TrimOutlookDataResult } = {},
): Feature[] => {
  const { customLayers, result = createTrimResult() } = options;
  const previewFeatures: Feature[] = [];

  (Object.keys(outlookData) as OutlookType[]).forEach((outlookType) => {
    const outlookMap = outlookData[outlookType];
    if (!outlookMap) {
      return;
    }

    outlookMap.forEach((features) => {
      features.forEach((feature) => {
        if (shouldSkipOutlookFeature(feature)) {
          return;
        }

        const geometry = feature.geometry as Polygon | MultiPolygon;
        if (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') {
          return;
        }

        const trimmed = trimOutlookGeometry(geometry, landMask, strategy);
        if (!trimmed.geometry || isTrimmedGeometryEmpty(trimmed.geometry)) {
          return;
        }

        previewFeatures.push({
          ...feature,
          id: `trim-preview:${String(feature.id ?? outlookType)}`,
          geometry: trimmed.geometry,
          properties: {
            ...feature.properties,
            trimPreview: true,
          },
        });
      });
    });
  });

  (customLayers?.layers ?? []).forEach((layer) => {
    previewFeatures.push(...buildCustomLayerTrimPreviewFeatures(layer, landMask, strategy, result));
  });

  return previewFeatures;
};
