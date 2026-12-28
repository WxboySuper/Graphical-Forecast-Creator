/**
 * File: src/components/Map/openLayersForecastDrawHandlers.ts
 * Purpose: Defines OpenLayers drawing handlers for creating forecast features.
 */

import { captureException } from "@sentry/react";
import GeoJSON from "ol/format/GeoJSON";
import type OLFeature from "ol/Feature";
import type Geometry from "ol/geom/Geometry";
import type { Feature as GeoJsonFeature, GeoJsonProperties, MultiPolygon, Polygon } from "geojson";
import { v4 as uuidv4 } from "uuid";
import { addCustomFeatureForCycle, addFeature } from "../../store/forecastSlice";
import { isCustomPolygonFeature } from "../../lib/customFeatureValidation";
import type { DayType } from "../../types/outlooks";
import type { CustomCategoryTemplate, OneOffCustomLayer } from "../../types/customProducts";
import type { LandMaskStrategy } from "../../utils/outlookPolygonMasking/types";
import { isPolygonOrMultiPolygon, toDrawnCustomFeature } from "./openLayersMapStyles";

export interface DrawnFeatureHandlerOptions {
  currentDay: DayType;
  cycleDate: string;
  cycleGeneration: number;
  activeOutlookType: string;
  activeProbability: string;
  isSignificant: boolean;
  customMode: boolean;
  activeCustomLayer: OneOffCustomLayer | undefined;
  activeCustomCategory: CustomCategoryTemplate | undefined;
  trimGeometryForAutoDraw: (
    geometry: Polygon | MultiPolygon,
    strategy: LandMaskStrategy,
    autoOnDraw: boolean,
    previewOnly: boolean,
  ) => Promise<Polygon | MultiPolygon | null>;
  trimStrategy: LandMaskStrategy;
  trimAutoOnDraw: boolean;
  trimPreviewOnly: boolean;
  dispatch: (action: ReturnType<typeof addFeature> | ReturnType<typeof addCustomFeatureForCycle>) => unknown;
}

/** Persists a completed OpenLayers polygon as a custom or regular forecast feature. */
export const handleForecastDrawEnd = (
  event: { feature: OLFeature<Geometry> },
  options: DrawnFeatureHandlerOptions,
): void => {
  const { currentDay, cycleDate, cycleGeneration } = options;
  const format = new GeoJSON();
  const geometry = event.feature.getGeometry();
  if (!geometry) return;

  (async () => {
    try {
      const geometryObject: unknown = format.writeGeometryObject(geometry, {
        dataProjection: "EPSG:4326",
        featureProjection: "EPSG:3857",
      });
      if (!isPolygonOrMultiPolygon(geometryObject)) return;
      const customFeature = toDrawnCustomFeature(
        geometryObject,
        options.activeCustomLayer,
        options.activeCustomCategory,
        options.customMode,
      );
      if (customFeature) {
        const trimmedGeometry = await options.trimGeometryForAutoDraw(
          customFeature.geometry,
          options.trimStrategy,
          options.trimAutoOnDraw,
          options.trimPreviewOnly,
        );
        if (!trimmedGeometry) return;

        const trimmedFeature = { ...customFeature, geometry: trimmedGeometry };
        if (isCustomPolygonFeature(trimmedFeature, customFeature.properties.customLayerId)) {
          options.dispatch(addCustomFeatureForCycle({ feature: trimmedFeature, day: currentDay, cycleDate, cycleGeneration }));
        } else {
          captureException(new Error("Custom polygon trim output failed validation; the original geometry was kept."), {
            tags: { featureOperation: "trim-custom-draw" },
            extra: { failedCount: 1 },
          });
          options.dispatch(addCustomFeatureForCycle({ feature: customFeature, day: currentDay, cycleDate, cycleGeneration }));
        }
        return;
      }

      let outlookGeometry: Polygon | MultiPolygon | null = geometryObject;
      outlookGeometry = await options.trimGeometryForAutoDraw(
        outlookGeometry,
        options.trimStrategy,
        options.trimAutoOnDraw,
        options.trimPreviewOnly,
      );
      if (!outlookGeometry) return;
      const feature: GeoJsonFeature<Polygon | MultiPolygon, GeoJsonProperties> = {
        type: "Feature",
        id: uuidv4(),
        geometry: outlookGeometry,
        properties: {
          outlookType: options.activeOutlookType,
          probability: options.activeProbability,
          isSignificant: options.isSignificant,
        },
      };
      options.dispatch(addFeature({
        feature,
        day: currentDay,
        isSignificant: options.isSignificant,
      }));
    } catch (error) {
      captureException(error, { tags: { featureOperation: "draw-outlook" } });
    }
  })();
};
