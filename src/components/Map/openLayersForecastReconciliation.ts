/**
 * File: src/components/Map/openLayersForecastReconciliation.ts
 * Purpose: Reconciles application forecast state with the current OpenLayers feature collection.
 */

import { captureMessage } from "@sentry/react";
import type VectorSource from "ol/source/Vector";
import type OLFeature from "ol/Feature";
import type Geometry from "ol/geom/Geometry";
import { reconcileFeatureSource, type FeatureSyncDescriptor } from "./openLayersFeatureSync";
import { describeInvalidGeometry } from "./invalidGeometryCause";

// A skipped feature is never added to its source, so every later reconcile
// retries it. Remember what this page load already reported (GFC-WEB-1H).
const reportedCauses = new Set<string>();

/** Forgets which causes were reported. Only tests need this. */
export const resetReportedGeometryCauses = (): void => reportedCauses.clear();

/** Sends one Sentry warning for a cause this page load has not reported yet. */
const reportSkippedFeature = ({ feature }: FeatureSyncDescriptor, sourceName: string): void => {
  const { cause, geometryType } = describeInvalidGeometry(feature.geometry);
  const key = `${cause}:${geometryType}`;
  if (reportedCauses.has(key)) return;
  reportedCauses.add(key);
  captureMessage("Forecast map skipped invalid geometry", {
    level: "warning",
    tags: { source: sourceName, reason: "invalid-geometry", cause, geometryType },
  });
};

/** Reconciles a forecast source and reports each distinct invalid-geometry cause once. */
export const reconcileForecastSource = (
  targetSource: VectorSource,
  descriptors: FeatureSyncDescriptor[],
  sourceName: string,
): void => {
  reconcileFeatureSource(targetSource, descriptors, undefined, (descriptor) =>
    reportSkippedFeature(descriptor, sourceName));
};

/** Applies the shared identity and outlook metadata to a rendered feature. */
export const applyForecastFeatureMetadata = (
  item: OLFeature<Geometry>,
  metadata: {
    featureId: string;
    outlookType: string;
    probability: string;
    isSignificant: boolean;
    derivedFrom: unknown;
  },
): void => {
  item.set("featureId", metadata.featureId);
  item.set("outlookType", metadata.outlookType);
  item.set("probability", metadata.probability);
  item.set("isSignificant", metadata.isSignificant);
  item.set("derivedFrom", metadata.derivedFrom);
};

/** Applies custom-layer identity metadata to a rendered custom feature. */
export const applyCustomFeatureMetadata = (
  item: OLFeature<Geometry>,
  metadata: {
    featureId: string;
    customLayerId: string;
    customLayerTitle: string;
    categoryId: string;
    title: string;
  },
): void => {
  item.set("featureId", metadata.featureId);
  item.set("customLayerId", metadata.customLayerId);
  item.set("customLayerTitle", metadata.customLayerTitle);
  item.set("categoryId", metadata.categoryId);
  item.set("title", metadata.title);
};

type FeatureStyle = Parameters<OLFeature<Geometry>["setStyle"]>[0];

/** Builds a descriptor applier that combines an OpenLayers style with metadata. */
export const createFeatureApplier = <Metadata,>(
  createStyle: () => FeatureStyle,
  applyMetadata: (item: OLFeature<Geometry>, metadata: Metadata) => void,
  metadata: Metadata,
): ((item: OLFeature<Geometry>) => void) => (item) => {
  item.setStyle(createStyle());
  applyMetadata(item, metadata);
};
