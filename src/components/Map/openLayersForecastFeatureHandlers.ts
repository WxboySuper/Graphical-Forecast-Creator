/**
 * OpenLayers forecast feature handlers. Converts edited map features into forecast
 * or custom-feature updates while delegating geometry changes to map helpers.
 */
import { captureException } from "@sentry/react";
import GeoJSON from "ol/format/GeoJSON";
import type OLFeature from "ol/Feature";
import type Geometry from "ol/geom/Geometry";
import type { Feature as GeoJsonFeature } from "geojson";
import { toUpdatedCustomFeature, toUpdatedGeoJsonFeature } from "./openLayersMapStyles";
import { removeCustomFeatureForCycle, updateCustomFeatureForCycle, updateFeature } from "../../store/forecastSlice";
import type { DayType } from "../../types/outlooks";
import { isCustomPolygonFeature } from "../../lib/customFeatureValidation";
import type { CustomPolygonFeature } from "../../types/customProducts";

type FeatureAction = ReturnType<typeof updateFeature> | ReturnType<typeof updateCustomFeatureForCycle> | ReturnType<typeof removeCustomFeatureForCycle>;

export interface ModifiedFeatureHandlerOptions {
  currentDay: DayType;
  cycleDate: string;
  cycleGeneration: number;
  dispatch: (action: FeatureAction) => unknown;
  trimStoredOutlookFeature: (feature: GeoJsonFeature) => Promise<GeoJsonFeature>;
}

const applyCustomFeatureEdit = async (
  customFeature: CustomPolygonFeature,
  { currentDay, cycleDate, cycleGeneration, dispatch, trimStoredOutlookFeature }: ModifiedFeatureHandlerOptions,
): Promise<void> => {
  const trimmedFeature = await trimStoredOutlookFeature(customFeature);
  if (trimmedFeature.geometry == null) {
    dispatch(removeCustomFeatureForCycle({
      layerId: String(customFeature.properties?.customLayerId),
      featureId: String(customFeature.id),
      day: currentDay,
      cycleDate,
      cycleGeneration,
    }));
    return;
  }

  const isValidTrimmedFeature = isCustomPolygonFeature(trimmedFeature, customFeature.properties.customLayerId);
  if (!isValidTrimmedFeature) {
    captureException(new Error("Custom polygon trim output failed validation; the edited geometry was kept."), {
      tags: { featureOperation: "trim-custom-edit" },
      extra: { failedCount: 1 },
    });
  }
  const feature = isValidTrimmedFeature
    ? trimmedFeature
    : customFeature;
  dispatch(updateCustomFeatureForCycle({ feature, day: currentDay, cycleDate, cycleGeneration }));
};

export const handleModifiedFeatures = (
  features: OLFeature<Geometry>[],
  isCategorical: boolean,
  { currentDay, cycleDate, cycleGeneration, dispatch, trimStoredOutlookFeature }: ModifiedFeatureHandlerOptions,
): void => {
  const format = new GeoJSON();
  features.forEach((feature) => {
    (async () => {
      try {
        if (isCategorical && feature.get("derivedFrom") === "auto-generated") return;

        if (!isCategorical) {
          const customFeature = toUpdatedCustomFeature(feature, format);
          if (customFeature) {
            await applyCustomFeatureEdit(customFeature, {
              currentDay,
              cycleDate,
              cycleGeneration,
              dispatch,
              trimStoredOutlookFeature,
            });
            return;
          }
        }

        const updatedFeature = toUpdatedGeoJsonFeature(feature, format, isCategorical);
        if (!updatedFeature) return;

        const trimmedFeature = await trimStoredOutlookFeature(updatedFeature);
        dispatch(updateFeature({ feature: trimmedFeature, day: currentDay }));
      } catch (error) {
        captureException(error, { tags: { featureOperation: "modify-outlook" } });
      }
    })();
  });
};
