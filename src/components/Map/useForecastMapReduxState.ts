/**
 * Forecast-map Redux selector hook. It gathers active forecast, overlay, and
 * custom-layer state into the map props consumed by the rendering components.
 */
import { useMemo } from "react";
import { useDispatch, useSelector } from "react-redux";
import type { Feature as GeoJsonFeature } from "geojson";
import type { AppDispatch, RootState } from "../../store";
import {
  selectCanRedo,
  selectCanUndo,
  selectCurrentCustomLayers,
  selectCurrentOutlookOpacity,
  selectCurrentOutlooks,
} from "../../store/forecastSlice";
import { flag } from "../../config/flags";
import { isCustomWorkspaceActive } from "../../config/forecastWorkspaces";
import { computeZIndex } from "../../utils/mapStyleUtils";
import type { EditableOutlookType, OutlookMapLike } from "./openLayersMapStyles";

/** The Redux-owned data projection consumed by the OpenLayers map renderer. */
const useForecastMapSelections = () => {
  const dispatch = useDispatch<AppDispatch>();
  const drawingState = useSelector((state: RootState) => state.forecast.drawingState);
  const canUndo = useSelector(selectCanUndo);
  const canRedo = useSelector(selectCanRedo);
  const customEditor = useSelector((state: RootState) => state.forecast.customEditor);
  const workspaceId = useSelector((state: RootState) => state.forecast.workspaceId);
  const customLayers = useSelector(selectCurrentCustomLayers);
  const customProductsExposed = flag("customProducts");
  const customMode = isCustomWorkspaceActive(
    workspaceId,
    customProductsExposed,
    flag("customWorkspace"),
  );
  const showCustomLayers = customProductsExposed
    && (customMode || customLayers.layers.length > 0);
  const activeCustomLayer = customLayers.layers.find(({ id }) => id === customEditor.activeLayerId) ?? customLayers.layers[0];
  const activeCustomCategory = activeCustomLayer?.categories.find(({ id }) => id === customEditor.activeCategoryId) ?? activeCustomLayer?.categories[0];
  const currentMapView = useSelector((state: RootState) => state.forecast.currentMapView);
  const currentDay = useSelector((state: RootState) => state.forecast.forecastCycle.currentDay);
  const cycleDate = useSelector((state: RootState) => state.forecast.forecastCycle.cycleDate);
  const cycleGeneration = useSelector((state: RootState) => state.forecast.cycleGeneration);
  const outlooks = useSelector(selectCurrentOutlooks) as OutlookMapLike;
  const outlookOpacity = useSelector((state: RootState) => selectCurrentOutlookOpacity(state, drawingState.activeOutlookType));
  const baseMapStyle = useSelector((state: RootState) => state.overlays.baseMapStyle);
  const ghostOutlooks = useSelector((state: RootState) => state.overlays.ghostOutlooks);
  const outlookTrimStrategy = useSelector((state: RootState) => state.overlays.outlookTrimStrategy);
  const outlookTrimAutoOnDraw = useSelector((state: RootState) => state.overlays.outlookTrimAutoOnDraw);
  const outlookTrimPreviewOnly = useSelector((state: RootState) => state.overlays.outlookTrimPreviewOnly);

  return {
    dispatch,
    drawingState,
    canUndo,
    canRedo,
    customEditor,
    customLayers,
    customMode,
    showCustomLayers,
    activeCustomLayer,
    activeCustomCategory,
    currentMapView,
    outlooks,
    currentDay,
    cycleDate,
    cycleGeneration,
    outlookOpacity,
    baseMapStyle,
    ghostOutlooks,
    outlookTrimStrategy,
    outlookTrimAutoOnDraw,
    outlookTrimPreviewOnly,
  };
};

type ForecastMapSelections = ReturnType<typeof useForecastMapSelections>;

const projectActiveOutlookFeatures = (
  outlooks: OutlookMapLike,
  activeOutlookType: string,
  customMode: boolean,
): Array<{
  outlookType: string;
  probability: string;
  feature: GeoJsonFeature;
  zIndex: number;
}> => {
  if (customMode) return [];
  const probabilities = outlooks[activeOutlookType];
  if (!(probabilities instanceof Map)) return [];
  return Array.from(probabilities.entries()).flatMap(([probability, features]) =>
    features.map((feature) => ({
      outlookType: activeOutlookType,
      probability,
      feature,
      zIndex: computeZIndex(activeOutlookType as EditableOutlookType, probability),
    })),
  );
};

const projectCustomLayerFeatures = (layer: ForecastMapSelections["customLayers"]["layers"][number]) => {
  const categories = new Map(layer.categories.map((category) => [category.id, category]));
  return layer.features.flatMap((feature) => {
    const category = categories.get(feature.properties.categoryId);
    return category ? [{ feature, category, layer }] : [];
  });
};

const projectCustomFeatures = (customLayers: ForecastMapSelections["customLayers"]) =>
  customLayers.layers.flatMap(projectCustomLayerFeatures);

const useForecastMapFeatureProjection = ({ customMode, showCustomLayers, drawingState, outlooks, customLayers }: Pick<ForecastMapSelections, "customMode" | "showCustomLayers" | "drawingState" | "outlooks" | "customLayers">) => {
  const serializedFeatures = projectActiveOutlookFeatures(
    outlooks,
    drawingState.activeOutlookType,
    customMode,
  );

  const serializedCustomFeatures = useMemo(
    () => showCustomLayers ? projectCustomFeatures(customLayers) : [],
    [customLayers, showCustomLayers],
  );

  return {
    serializedFeatures,
    serializedCustomFeatures,
  };
};

export const useForecastMapReduxState = () => {
  const selections = useForecastMapSelections();
  const projection = useForecastMapFeatureProjection(selections);
  return { ...selections, ...projection };
};
