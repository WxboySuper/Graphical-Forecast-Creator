/**
 * OpenLayers implementation of the forecast editor map.
 *
 * The component owns the live map instance and its interaction lifecycle while
 * delegating feature conversion, source reconciliation, layer construction,
 * and interaction policies to adjacent helpers. The forwarded handle exposes
 * the small imperative surface needed by the forecast page.
 */
import {
  type Ref,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import "ol/ol.css";
import OLMap from "ol/Map";
import View from "ol/View";
import type LayerGroup from "ol/layer/Group";
import type TileLayer from "ol/layer/Tile";
import type VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import type OSM from "ol/source/OSM";
import type XYZ from "ol/source/XYZ";
import GeoJSON from "ol/format/GeoJSON";
import { Draw } from "ol/interaction";
import type { Modify, Select, Snap } from "ol/interaction";
import { fromLonLat, toLonLat } from "ol/proj";
import Overlay from "ol/Overlay";
import type OLFeature from "ol/Feature";
import type Geometry from "ol/geom/Geometry";
import { Redo2, Undo2 } from "lucide-react";
import {
  redoLastEdit,
  undoLastEdit,
} from "../../store/forecastSlice";

import type { BaseMapStyle } from "../../store/overlaysSlice";
import type { DayType } from "../../types/outlooks";
import type { MapAdapterHandle } from "../../maps/contracts";
import type {
  Feature as GeoJsonFeature,
  Polygon,
  MultiPolygon,
} from "geojson";
import Legend from "./Legend";
import StatusOverlay from "./StatusOverlay";
import CategoricalErrorBanner from "./CategoricalErrorBanner";
import UnofficialBadge from "./UnofficialBadge";
import AccessibleMapViewport from "./AccessibleMapViewport";
import { createAccessibleMapConfig } from "./accessibleMapConfig";
import { isOpenFreeMapStyle } from "../../lib/openFreeMap";
import { ToggleButton } from "../ui/toggle-button";
import "./ForecastMap.css";
import {
  isDrawableOutlookType,
  toOlStyle,
  toCustomOlStyle,
  toGhostOlStyle,
  hideOverlay,
} from "./openLayersMapStyles";
import type { EditableOutlookType } from "./openLayersMapStyles";
import {
  applyRasterBasemap,
  beginOpenFreeMapBasemapRequest,
  loadOpenFreeMapBasemap,
} from "./openLayersBasemap";
import {
  createBlankLayerConfig,
  ensureBlankLayerLoaded,
} from "./openLayersBlankBasemap";
import {
  getForecastSourceDescriptorPlan,
  type FeatureSyncDescriptor,
} from "./openLayersFeatureSync";
import { reconcileForecastSource } from "./openLayersForecastReconciliation";
import { useForecastMapReduxState } from "./useForecastMapReduxState";
import { flag } from "../../config/flags";
import { isPaintBucketOutlookType, type PaintBucketMode, type PaintBucketStepDirection } from "../../utils/paintBucket";
import { trimGeometryForAutoDraw } from "../../hooks/useTrimCurrentDayOutlooks";
import { clearLandMaskRuntimeCache, ensureLandMask } from "../../utils/outlookPolygonMasking/landMaskRuntime";
import { buildTrimmedOutlookPreviewFeatures } from "../../utils/outlookPolygonMasking/trimOutlookData";
import { getMapToolbarHelpText } from "./precisionPolygonEditing";
import { syncTrimPreviewSource, syncTstmPreviewSource } from "./openLayersForecastPreviews";
import { handleForecastMapClick } from "./openLayersForecastClickHandlers";
import { handleModifiedFeatures } from "./openLayersForecastFeatureHandlers";
import { createForecastMapLayers } from "./openLayersForecastLayerSetup";
import {
  syncMapViewFromOpenLayers,
  syncOpenLayersViewFromState,
} from "./openLayersForecastViewSync";
import {
  registerForecastEditInteractions,
  type ForecastEditInteractions,
} from "./openLayersForecastEditInteractions";
import {
  createForecastDeleteInteraction,
  setForecastDeleteMode,
} from "./openLayersForecastDeleteInteraction";
import { handleForecastDrawEnd } from "./openLayersForecastDrawHandlers";
import { getCustomStyleSignature, removeDrawInteraction } from "./openLayersForecastUtilityHelpers";
export { getCustomStyleSignature, removeDrawInteraction };

type OutlookFeatureApplierOptions = {
  getStyle: () => ReturnType<typeof toOlStyle> | ReturnType<typeof toGhostOlStyle>;
  stableId: string;
  outlookType: string;
  probability: string;
  feature: GeoJsonFeature;
};

/** Builds a feature-sync applier that styles an outlook feature and attaches its metadata. */
const createOutlookFeatureApplier = ({
  getStyle,
  stableId,
  outlookType,
  probability,
  feature,
}: OutlookFeatureApplierOptions) => (item: OLFeature<Geometry>): void => {
  item.setStyle(getStyle());
  item.set("featureId", stableId);
  item.set("outlookType", outlookType);
  item.set("probability", probability);
  item.set("isSignificant", Boolean(feature.properties?.isSignificant));
  item.set("derivedFrom", feature.properties?.derivedFrom);
};

type OpenLayersForecastMapProps = {
  tstmPreviewFeatures?: GeoJsonFeature[];
  ref?: Ref<MapAdapterHandle<OLMap> | null>;
};

// Main map component using OpenLayers, implementing the MapAdapterHandle interface for integration with the rest of the app.
// @codescene(disable:"Bumpy Road Ahead", disable:"Complex Method", disable:"Complex Conditional", disable:"Large Method")
const OpenLayersForecastMap = ({
  tstmPreviewFeatures = [],
  ref,
}: OpenLayersForecastMapProps) => {
    const {
      dispatch,
      drawingState,
      canUndo,
      canRedo,
      customMode,
      showCustomLayers,
      activeCustomLayer,
      activeCustomCategory,
      currentMapView,
      currentDay,
      cycleDate,
      cycleGeneration,
      outlooks,
      customLayers,
      outlookOpacity,
      baseMapStyle,
      ghostOutlooks,
      outlookTrimStrategy,
      outlookTrimAutoOnDraw,
      outlookTrimPreviewOnly,
      serializedFeatures,
      serializedCustomFeatures,
    } = useForecastMapReduxState();
    const paintBucketEnabled = flag("paintBucketTool");
    const paintBucketAvailable = paintBucketEnabled
      && !customMode
      && isPaintBucketOutlookType(drawingState.activeOutlookType);
    const [interactionMode, setInteractionMode] = useState<
      "pan" | "draw" | "delete" | "edit"
    >("pan");
    const [editBehavior, setEditBehavior] = useState<PaintBucketMode>("step");
    const [stepDirection, setStepDirection] = useState<PaintBucketStepDirection>("up");
    const [paintBucketFeedback, setPaintBucketFeedback] = useState<string | null>(null);

    const [popupInfo, setPopupInfo] = useState<{
      outlookType: string;
      probability: string;
      isSignificant: boolean;
    } | null>(null);
    const [showDesktopLegend, setShowDesktopLegend] = useState(true);
    const [showMobileLegend, setShowMobileLegend] = useState(false);
    const initialMapViewRef = useRef(currentMapView);
    const currentMapViewRef = useRef(currentMapView);
    const popupRef = useRef<HTMLDivElement>(null);
    const overlayRef = useRef<Overlay | null>(null);
    const interactionModeRef = useRef(interactionMode);
    const customModeRef = useRef(customMode);
      const drawingStateRef = useRef(drawingState);
      const editBehaviorRef = useRef(editBehavior);
      const stepDirectionRef = useRef(stepDirection);
      const outlookTrimStrategyRef = useRef(outlookTrimStrategy);
    const outlookTrimAutoOnDrawRef = useRef(outlookTrimAutoOnDraw);
    const outlookTrimPreviewOnlyRef = useRef(outlookTrimPreviewOnly);
      const currentDayRef = useRef<DayType>(currentDay);
      const cycleDateRef = useRef(cycleDate);
      const cycleGenerationRef = useRef(cycleGeneration);

    useEffect(() => {
      outlookTrimStrategyRef.current = outlookTrimStrategy;
    }, [outlookTrimStrategy]);

    useEffect(() => {
      outlookTrimAutoOnDrawRef.current = outlookTrimAutoOnDraw;
    }, [outlookTrimAutoOnDraw]);

    useEffect(() => {
      outlookTrimPreviewOnlyRef.current = outlookTrimPreviewOnly;
    }, [outlookTrimPreviewOnly]);

    useEffect(() => {
      currentDayRef.current = currentDay;
    }, [currentDay]);

    /** Applies the configured trim strategy to a stored outlook feature. */
    const trimStoredOutlookFeature = async (
      feature: GeoJsonFeature,
    ): Promise<GeoJsonFeature> => {
      const geometry = feature.geometry;
      if (geometry.type !== "Polygon" && geometry.type !== "MultiPolygon") {
        return feature;
      }

      const trimmedGeometry = await trimGeometryForAutoDraw(
        geometry as Polygon | MultiPolygon,
        outlookTrimStrategyRef.current,
        outlookTrimAutoOnDrawRef.current,
        outlookTrimPreviewOnlyRef.current,
      );

      return {
        ...feature,
        geometry: trimmedGeometry as unknown as GeoJsonFeature["geometry"],
      };
      };
    const activeProbabilityRef = useRef(drawingState.activeProbability);
    const activeOutlookTypeRef = useRef(drawingState.activeOutlookType);
    const activeCustomCategoryRef = useRef(activeCustomCategory);

    useEffect(() => {
      interactionModeRef.current = interactionMode;
    }, [interactionMode]);

    useEffect(() => { customModeRef.current = customMode; }, [customMode]);
    useEffect(() => { drawingStateRef.current = drawingState; }, [drawingState]);
    useEffect(() => { currentDayRef.current = currentDay; }, [currentDay]);
    useEffect(() => { cycleDateRef.current = cycleDate; }, [cycleDate]);
    useEffect(() => { cycleGenerationRef.current = cycleGeneration; }, [cycleGeneration]);
    useEffect(() => { editBehaviorRef.current = editBehavior; }, [editBehavior]);
    useEffect(() => { stepDirectionRef.current = stepDirection; }, [stepDirection]);

    useEffect(() => {
      if (
        interactionMode === "edit"
        && (!isPaintBucketOutlookType(drawingState.activeOutlookType) || customMode)
      ) {
        setInteractionMode("pan");
      }
    }, [customMode, drawingState.activeOutlookType, interactionMode]);

    useEffect(() => {
      activeProbabilityRef.current = drawingState.activeProbability;
    }, [drawingState.activeProbability]);

    useEffect(() => {
      activeOutlookTypeRef.current = drawingState.activeOutlookType;
    }, [drawingState.activeOutlookType]);

    useEffect(() => {
      activeCustomCategoryRef.current = activeCustomCategory;
    }, [activeCustomCategory]);

    // OpenLayers Modify indexes a feature for editing only when the feature is added
    // or changes, so switching tier/category must rebuild the edit interactions.
    useEffect(() => {
      const editInteractions = editInteractionsRef.current;
      if (!editInteractions) return;
      editInteractions.refreshFilters();
      modifyRef.current = editInteractions.modify;
      catModifyRef.current = editInteractions.catModify;
    }, [
      customMode,
      activeCustomCategory?.id,
      drawingState.activeOutlookType,
      drawingState.activeProbability,
    ]);

    useEffect(() => {
      currentMapViewRef.current = currentMapView;
    }, [currentMapView]);

    const mapElementRef = useRef<HTMLDivElement>(null);
    const mapRef = useRef<OLMap | null>(null);
    const tileLayerRef = useRef<TileLayer<OSM | XYZ> | null>(null);
    const vectorBaseGroupRef = useRef<LayerGroup | null>(null);
    const vectorReferenceGroupRef = useRef<LayerGroup | null>(null);
    const vectorStyleRequestRef = useRef(0);
    const worldSourceRef = useRef<VectorSource>(new VectorSource());
    const worldLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
    const lakesSourceRef = useRef<VectorSource>(new VectorSource());
    const lakesLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
    const landSourceRef = useRef<VectorSource>(new VectorSource());
    const landLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
    const landOutlineLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
    const labelLayerRef = useRef<TileLayer<XYZ> | null>(null);
    const vectorSourceRef = useRef<VectorSource>(new VectorSource());
    const catSourceRef = useRef<VectorSource>(new VectorSource());
    const ghostSourceRef = useRef<VectorSource>(new VectorSource());
    const tstmPreviewSourceRef = useRef<VectorSource>(new VectorSource());
    const trimPreviewSourceRef = useRef<VectorSource>(new VectorSource());
    const catLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
    const ghostLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
    const tstmPreviewLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
    const trimPreviewLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
    const vectorLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
    const drawRef = useRef<Draw | null>(null);
    const editInteractionsRef = useRef<ForecastEditInteractions | null>(null);
    const modifyRef = useRef<Modify | null>(null);
    const catModifyRef = useRef<Modify | null>(null);
    const snapRef = useRef<Snap | null>(null);
    const catSnapRef = useRef<Snap | null>(null);
    const ghostSnapRef = useRef<Snap | null>(null);
    const selectRef = useRef<Select | null>(null);
    const isApplyingExternalViewRef = useRef(false);

    useImperativeHandle(
      ref,
      () => ({
        getMap: () => mapRef.current,
        getEngine: () => "openlayers",
        getView: () => {
          if (!mapRef.current) {
            return { center: [39.8283, -98.5795] as [number, number], zoom: 4 };
          }
          const view = mapRef.current.getView();
          const center = view.getCenter();
          const zoom = view.getZoom() || 4;
          const lonLat = center
            ? (toLonLat(center) as [number, number])
            : ([-98.5795, 39.8283] as [number, number]);
          return { center: [lonLat[1], lonLat[0]], zoom };
        },
      }),
      [],
    );

    useEffect(() => {
      if (!mapElementRef.current || mapRef.current) return undefined;

      const {
        tileLayer,
        vectorBaseGroup,
        vectorReferenceGroup,
        worldLayer,
        lakesLayer,
        landLayer,
        landOutlineLayer,
        catLayer,
        ghostLayer,
        tstmPreviewLayer,
        trimPreviewLayer,
        vectorLayer,
        labelLayer,
      } = createForecastMapLayers({
        worldSource: worldSourceRef.current,
        lakesSource: lakesSourceRef.current,
        landSource: landSourceRef.current,
        catSource: catSourceRef.current,
        ghostSource: ghostSourceRef.current,
        tstmPreviewSource: tstmPreviewSourceRef.current,
        trimPreviewSource: trimPreviewSourceRef.current,
        vectorSource: vectorSourceRef.current,
      });
      tileLayerRef.current = tileLayer;
      vectorBaseGroupRef.current = vectorBaseGroup;
      vectorReferenceGroupRef.current = vectorReferenceGroup;
      worldLayerRef.current = worldLayer;
      lakesLayerRef.current = lakesLayer;
      landLayerRef.current = landLayer;
      landOutlineLayerRef.current = landOutlineLayer;
      catLayerRef.current = catLayer;
      ghostLayerRef.current = ghostLayer;
      tstmPreviewLayerRef.current = tstmPreviewLayer;
      trimPreviewLayerRef.current = trimPreviewLayer;
      vectorLayerRef.current = vectorLayer;
      labelLayerRef.current = labelLayer;

      // Initialize the map with all layers, but only the tile layer visible by default.
      // The blank basemap layers will be toggled on if the user selects the blank style.
      // This allows us to keep all layers in place and just switch visibility/styles
      // without needing to re-add/remove layers or features, which can be expensive.
      const map = new OLMap(
        createAccessibleMapConfig({
          target: mapElementRef.current,
          layers: [
            tileLayer,
            vectorBaseGroup,
            worldLayer,
            lakesLayer,
            landLayer,
            ghostLayer,
            catLayer,
            tstmPreviewLayer,
            trimPreviewLayer,
            vectorLayer,
            landOutlineLayer,
            vectorReferenceGroup,
            labelLayer,
          ],
          view: new View({
            center: fromLonLat([
              initialMapViewRef.current.center[1],
              initialMapViewRef.current.center[0],
            ]),
            zoom: initialMapViewRef.current.zoom,
          }),
        })
      );

      map.on("moveend", () => {
        syncMapViewFromOpenLayers({
          map,
          isApplyingExternalViewRef,
          currentMapViewRef,
          dispatch,
        });
      });

      mapRef.current = map;
      const exposeForecastMapHook =
        __GFC_DEV_MODE__ &&
        typeof window !== "undefined" &&
        window.location.search.includes("localTestAccount=");
      if (exposeForecastMapHook) {
        (window as unknown as { __gfcForecastMap?: OLMap }).__gfcForecastMap = map;
      }

      // Some browsers/devices (notably some Chromebooks) can mount the map into a container
      // that temporarily measures 0x0 due to flex/layout timing. OpenLayers logs a warning
      // and may not render until updateSize() is called after layout stabilizes.
      const targetEl = mapElementRef.current;
      // Safely update the map size when flex/layout timing occurs incorrectly
      const updateSizeSafely = () => {
        try {
          map.updateSize();
        } catch {
          // Non-fatal: map may be disposing.
        }
      };
      // Double requestAnimationFrame calls back to back for layout stabilization
      let raf2: number | null = null;
      const raf1 = window.requestAnimationFrame(() => {
        updateSizeSafely();
        raf2 = requestAnimationFrame(updateSizeSafely);
      });
      let resizeObserver: ResizeObserver | null = null;
      if (typeof ResizeObserver !== "undefined" && targetEl) {
        resizeObserver = new ResizeObserver(() => updateSizeSafely());
        resizeObserver.observe(targetEl);
      }

      // Create popup element imperatively to prevent React/OpenLayers DOM ownership conflict.
      const popupEl = document.createElement("div");
      popupEl.className = "ol-popup";
      popupEl.setAttribute("translate", "no");
      popupEl.style.display = "none";
      popupRef.current = popupEl;
      const overlay = new Overlay({
        element: popupEl,
        autoPan: {
          animation: {
            duration: 250,
          },
        },
      });
      map.addOverlay(overlay);
      overlayRef.current = overlay;

      // Add click handler for pan and paint-bucket modes.
      map.on("click", (evt) => {
        handleForecastMapClick({
          map,
          event: evt,
          mode: interactionModeRef.current,
          paintBucketEnabled,
          customMode: customModeRef.current,
          activeOutlookType: drawingStateRef.current.activeOutlookType,
          editBehavior: editBehaviorRef.current,
          stepDirection: stepDirectionRef.current,
          activeProbability: activeProbabilityRef.current,
          currentDay: currentDayRef.current,
          vectorLayer: vectorLayerRef.current,
          catLayer: catLayerRef.current,
          dispatch,
          overlay: overlayRef.current,
          setFeedback: setPaintBucketFeedback,
          setPopupInfo,
        });
      });

      const editInteractions = registerForecastEditInteractions({
          map,
          vectorSource: vectorSourceRef.current,
          catSource: catSourceRef.current,
          ghostSource: ghostSourceRef.current,
          isCustomMode: () => customModeRef.current,
          activeCustomCategoryId: () => activeCustomCategoryRef.current?.id,
          activeOutlookType: () => activeOutlookTypeRef.current,
          activeProbability: () => activeProbabilityRef.current,
          onModifyEnd: (features, isCategorical) => {
            handleModifiedFeatures(features, isCategorical, {
              currentDay: currentDayRef.current,
              cycleDate: cycleDateRef.current,
              cycleGeneration: cycleGenerationRef.current,
              dispatch,
              trimStoredOutlookFeature,
            });
          },
        });
      editInteractionsRef.current = editInteractions;
      modifyRef.current = editInteractions.modify;
      catModifyRef.current = editInteractions.catModify;
      snapRef.current = editInteractions.snap;
      catSnapRef.current = editInteractions.catSnap;
      ghostSnapRef.current = editInteractions.ghostSnap;

      // Limit delete picking to editable outlook layers so top overlays (state outlines/labels)
      // do not intercept clicks and prevent polygon deletion.
      const select = createForecastDeleteInteraction({
        vectorLayer,
        catLayer,
        dispatch,
      });
      map.addInteraction(select);
      selectRef.current = select;

      return () => {
        window.cancelAnimationFrame(raf1);
        if (raf2 !== null) window.cancelAnimationFrame(raf2);
        if (resizeObserver) {
          resizeObserver.disconnect();
        }
        editInteractionsRef.current = null;
        if (drawRef.current) {
          removeDrawInteraction(map, drawRef.current);
          drawRef.current = null;
        }
        if (modifyRef.current) {
          map.removeInteraction(modifyRef.current);
        }
        if (catModifyRef.current) {
          map.removeInteraction(catModifyRef.current);
        }
        if (snapRef.current) {
          map.removeInteraction(snapRef.current);
        }
        if (catSnapRef.current) {
          map.removeInteraction(catSnapRef.current);
        }
        if (ghostSnapRef.current) {
          map.removeInteraction(ghostSnapRef.current);
        }
        if (selectRef.current) {
          map.removeInteraction(selectRef.current);
        }
        if (overlayRef.current) {
          map.removeOverlay(overlayRef.current);
          overlayRef.current = null;
        }
        if (popupRef.current) {
          popupRef.current.remove();
          popupRef.current = null;
        }
        map.setTarget();
        if (typeof window !== "undefined") {
          const exposedMap = window as unknown as { __gfcForecastMap?: OLMap };
          if (exposedMap.__gfcForecastMap === map) delete exposedMap.__gfcForecastMap;
        }
        mapRef.current = null;
        vectorBaseGroupRef.current = null;
        vectorReferenceGroupRef.current = null;
        vectorLayerRef.current = null;
      };
    }, [dispatch, paintBucketEnabled]);

    useEffect(() => {
      if (!selectRef.current) {
        return;
      }

      setForecastDeleteMode(selectRef.current, interactionMode === "delete");

      const disableModify = interactionMode === "delete" || interactionMode === "edit";
      modifyRef.current?.setActive(!disableModify);
      catModifyRef.current?.setActive(!disableModify);

      // Hide popup when not in pan mode
      if (interactionMode !== "pan") {
        if (overlayRef.current) {
          hideOverlay(overlayRef.current);
        }
        setPopupInfo(null);
      }
    }, [interactionMode]);

    useEffect(() => {
      // Keep snapping enabled outside delete/fill modes for draw/modify workflows.
      const enableSnap = interactionMode !== "delete" && interactionMode !== "edit";
      if (snapRef.current) {
        snapRef.current.setActive(enableSnap);
      }
      if (catSnapRef.current) {
        catSnapRef.current.setActive(enableSnap);
      }
      if (ghostSnapRef.current) {
        ghostSnapRef.current.setActive(enableSnap);
      }
    }, [interactionMode]);

    useEffect(() => {
      const el = popupRef.current;
      if (!el) return;
      if (popupInfo) {
        el.style.display = "block";
        el.innerHTML = "";
        const content = document.createElement("div");
        content.className = "ol-popup-content";
        const name = document.createElement("div");
        name.className = "text-sm font-semibold capitalize";
        name.textContent = popupInfo.outlookType;
        const prob = document.createElement("div");
        prob.className = "text-xs";
        prob.textContent =
          popupInfo.probability +
          (popupInfo.isSignificant ? " (Significant)" : "");
        content.appendChild(name);
        content.appendChild(prob);
        el.appendChild(content);
      } else {
        el.style.display = "none";
        el.innerHTML = "";
      }
    }, [popupInfo]);

    useEffect(() => {
      const map = mapRef.current;
      if (!map) return;

      syncOpenLayersViewFromState({
        map,
        currentMapView: {
          center: currentMapView.center,
          zoom: currentMapView.zoom,
        },
        isApplyingExternalViewRef,
      });
    }, [currentMapView.center, currentMapView.zoom]);

    // Swap base tile source / blank land layer when style changes
    useEffect(() => {
      const tile = tileLayerRef.current;
      const vectorBaseGroup = vectorBaseGroupRef.current;
      const vectorReferenceGroup = vectorReferenceGroupRef.current;
      const world = worldLayerRef.current;
      const lakes = lakesLayerRef.current;
      const land = landLayerRef.current;
      const landOutline = landOutlineLayerRef.current;
      const labels = labelLayerRef.current;
      const el = mapElementRef.current;
      if (
        !tile ||
        !vectorBaseGroup ||
        !vectorReferenceGroup ||
        !world ||
        !lakes ||
        !land ||
        !landOutline ||
        !labels ||
        !el
      )
        return;

      // Every style change invalidates any OpenFreeMap request started by a
      // previous selection, including a switch back to a raster or blank map.
      const requestId = beginOpenFreeMapBasemapRequest(vectorStyleRequestRef);

      /** Ensure state boundaries remain available above outlook polygons in every map style. */
      const loadUsStatesBoundaries = () => {
        ensureBlankLayerLoaded(createBlankLayerConfig("usStates", landSourceRef.current)).catch(() => {
          /* US states outline fetch failed — non-fatal */
        });
      };

      // Keep state outlines available above outlook polygons in every map style.
      loadUsStatesBoundaries();

      /** Clears the split OpenFreeMap base/reference groups so raster and blank modes stay isolated. */
      const hideVectorBasemapGroups = () => {
        vectorBaseGroup.setVisible(false);
        vectorReferenceGroup.setVisible(false);
        vectorBaseGroup.getLayers().clear();
        vectorReferenceGroup.getLayers().clear();
      };

      if (baseMapStyle === "blank") {
        hideVectorBasemapGroups();
        tile.setVisible(false);
        world.setVisible(true);
        lakes.setVisible(true);
        land.setVisible(true);
        landOutline.setVisible(true);
        labels.setVisible(false);
        // Deeper ocean blue
        el.style.backgroundColor = "#7BA0C8";

        const loaders = [
          createBlankLayerConfig("worldCountries", worldSourceRef.current),
          createBlankLayerConfig("lakes", lakesSourceRef.current),
          createBlankLayerConfig("usStates", landSourceRef.current),
        ];

        loaders.forEach((loader) => {
          ensureBlankLayerLoaded(loader).catch((loadError) => {
            console.error(`Blank map layer failed to load from ${loader.url}`, loadError);
          });
        });
        return;
      }

      if (isOpenFreeMapStyle(baseMapStyle)) {
        tile.setVisible(false);
        world.setVisible(false);
        lakes.setVisible(false);
        land.setVisible(false);
        landOutline.setVisible(true);
        labels.setVisible(false);
        el.style.backgroundColor = "";
        vectorBaseGroup.setVisible(false);
        vectorReferenceGroup.setVisible(false);
        vectorBaseGroup.getLayers().clear();
        vectorReferenceGroup.getLayers().clear();

        loadOpenFreeMapBasemap({
          style: baseMapStyle,
          tile,
          labels,
          vectorBaseGroup,
          vectorReferenceGroup,
          requestRef: vectorStyleRequestRef,
          requestId,
          logPrefix: "forecast-map",
        });
      } else {
        hideVectorBasemapGroups();
        tile.setVisible(true);
        world.setVisible(false);
        lakes.setVisible(false);
        land.setVisible(false);
        landOutline.setVisible(true);
        el.style.backgroundColor = "";
        applyRasterBasemap({
          style: baseMapStyle as Exclude<BaseMapStyle, "blank">,
          tile,
          labels,
        });
      }
    }, [baseMapStyle]);

    useEffect(() => {
      const map = mapRef.current;
      if (!map) return;

      if (drawRef.current) {
        removeDrawInteraction(map, drawRef.current);
        drawRef.current = null;
      }

      if (interactionMode !== "draw") {
        return;
      }

      if (
        !customMode && !isDrawableOutlookType({ outlookType: drawingState.activeOutlookType })
      ) {
        return;
      }

      if (customMode && (!activeCustomLayer || !activeCustomCategory)) return;

      const drawSource =
        drawingState.activeOutlookType === "categorical"
          ? catSourceRef.current
          : vectorSourceRef.current;
      const draw = new Draw({ source: drawSource, type: "Polygon" });
      draw.on("drawend", (event) => {
        handleForecastDrawEnd(event, {
          currentDay: currentDayRef.current,
          cycleDate: cycleDateRef.current,
          cycleGeneration: cycleGenerationRef.current,
          activeOutlookType: drawingState.activeOutlookType,
          activeProbability: drawingState.activeProbability,
          isSignificant: drawingState.isSignificant,
          customMode,
          activeCustomLayer,
          activeCustomCategory,
          trimGeometryForAutoDraw,
          trimStrategy: outlookTrimStrategyRef.current,
          trimAutoOnDraw: outlookTrimAutoOnDrawRef.current,
          trimPreviewOnly: outlookTrimPreviewOnlyRef.current,
          dispatch,
        });
      });
      map.addInteraction(draw);
      drawRef.current = draw;

      // OpenLayers evaluates interactions in reverse insertion order.
      // Re-adding snap interactions here ensures snap runs before draw,
      // so the cursor actually snaps instead of only showing a snap hint.
      if (snapRef.current) {
        map.removeInteraction(snapRef.current);
        map.addInteraction(snapRef.current);
      }
      if (catSnapRef.current) {
        map.removeInteraction(catSnapRef.current);
        map.addInteraction(catSnapRef.current);
      }
      if (ghostSnapRef.current) {
        map.removeInteraction(ghostSnapRef.current);
        map.addInteraction(ghostSnapRef.current);
      }
    }, [
      dispatch,
      drawingState.activeOutlookType,
      drawingState.activeProbability,
      drawingState.isSignificant,
      customMode,
      activeCustomLayer,
      activeCustomCategory,
      interactionMode,
    ]);

    useEffect(() => {
      const source = vectorSourceRef.current;
      const catSource = catSourceRef.current;
      const ghostSource = ghostSourceRef.current;
      const format = new GeoJSON();
      const readFeature = (feature: GeoJsonFeature) => () =>
        format.readFeature(feature, {
          dataProjection: "EPSG:4326",
          featureProjection: "EPSG:3857",
        });
      const maxZIndex = serializedFeatures.reduce(
        (max, { zIndex }) => Math.max(max, zIndex),
        -Infinity,
      );

      const normalDescriptors: FeatureSyncDescriptor[] = serializedFeatures.map(
        ({ outlookType, probability, feature, zIndex }, index) => {
          const stableId = feature.id == null ? `legacy-index-${index}` : String(feature.id);
          const isCategorical = outlookType === "categorical";
          const isTopLayer = zIndex === maxZIndex;
          const targetSource = isCategorical ? catSource : source;

          return {
            // Legacy serialized forecasts may omit feature ids; position is the
            // only stable identity available for those entries.
            key: `normal:${outlookType}:${stableId}`,
            feature,
            stableId,
            signature: [
              outlookType,
              probability,
              isTopLayer,
              outlookOpacity,
              Boolean(feature.properties?.isSignificant),
              String(feature.properties?.derivedFrom),
            ].join("|"),
            read: readFeature(feature),
            apply: createOutlookFeatureApplier({
              getStyle: () =>
                toOlStyle(
                  { outlookType, probability },
                  { isTopLayer, outlookOpacity },
                ),
              stableId,
              outlookType,
              probability,
              feature,
            }),
            targetSource,
          };
        },
      );

      const highestCustomZIndex = Math.max(
        ...serializedCustomFeatures.map(({ layer, category }) =>
          700 + layer.order * 20 + category.order,
        ),
        700,
      );
      const customDescriptors: FeatureSyncDescriptor[] = showCustomLayers
        ? serializedCustomFeatures.map(({ feature, category, layer }, index) => {
            const stableId = feature.id == null ? `legacy-index-${index}` : String(feature.id);
            const zIndex = 700 + layer.order * 20 + category.order;
            return {
              key: `custom:${layer.id}:${stableId}`,
              feature,
              stableId,
              signature: [
                layer.id,
                layer.label,
                layer.order,
                category.id,
                category.label,
                category.order,
                getCustomStyleSignature(category.style, zIndex === highestCustomZIndex),
              ].join("|"),
              read: readFeature(feature),
              apply: (item: OLFeature<Geometry>) => {
                item.setStyle(
                  toCustomOlStyle(
                    category,
                    zIndex === highestCustomZIndex,
                    zIndex,
                  ),
                );
                item.set("featureId", stableId);
                item.set("customLayerId", layer.id);
                item.set("customLayerTitle", layer.label);
                item.set("categoryId", category.id);
                item.set("title", category.label);
              },
              targetSource: source,
            };
          })
        : [];

      const ghostDescriptors: FeatureSyncDescriptor[] = [];
      Object.entries(outlooks).forEach(([outlookType, probs]) => {
        if (
          customMode ||
          outlookType === drawingState.activeOutlookType ||
          !ghostOutlooks[outlookType as EditableOutlookType]
        ) {
          return;
        }

        if (!(probs instanceof Map)) return;

        probs.forEach((features: GeoJsonFeature[], probability: string) => {
          const isCategorical = outlookType === "categorical";
          features.forEach((feature, index) => {
            const stableId = feature.id == null ? `legacy-index-${index}` : String(feature.id);
            ghostDescriptors.push({
              key: `ghost:${outlookType}:${probability}:${stableId}`,
              feature,
              stableId,
              signature: [
                outlookType,
                probability,
                isCategorical,
                Boolean(feature.properties?.isSignificant),
                String(feature.properties?.derivedFrom),
              ].join("|"),
              read: readFeature(feature),
              apply: createOutlookFeatureApplier({
                getStyle: () =>
                  toGhostOlStyle({ outlookType, probability, isCategorical }),
                stableId,
                outlookType,
                probability,
                feature,
              }),
              targetSource: ghostSource,
            });
          });
        });
      });

      const sourceDescriptorPlan = getForecastSourceDescriptorPlan({
        normalDescriptors,
        customMode,
        showCustomLayers,
        customDescriptors,
        source,
        categoricalSource: catSource,
      });
      reconcileForecastSource(source, sourceDescriptorPlan.source, "forecast");
      reconcileForecastSource(catSource, sourceDescriptorPlan.categorical, "categorical");
      reconcileForecastSource(ghostSource, ghostDescriptors, "ghost");
    }, [
      serializedFeatures,
      outlookOpacity,
      serializedCustomFeatures,
      customMode,
      showCustomLayers,
      outlooks,
      drawingState.activeOutlookType,
      ghostOutlooks,
    ]);

    useEffect(() => {
      syncTstmPreviewSource(tstmPreviewSourceRef.current, tstmPreviewFeatures);
    }, [tstmPreviewFeatures]);

    useEffect(() => {
      clearLandMaskRuntimeCache();
      if (outlookTrimAutoOnDraw || outlookTrimPreviewOnly) {
        ensureLandMask(outlookTrimStrategy).catch(() => undefined);
      }
    }, [outlookTrimStrategy, outlookTrimAutoOnDraw, outlookTrimPreviewOnly]);

    useEffect(() => {
      const trimPreviewLayer = trimPreviewLayerRef.current;
      if (!trimPreviewLayer) {
        return;
      }

      if (!outlookTrimPreviewOnly) {
        trimPreviewLayer.setVisible(false);
        syncTrimPreviewSource(trimPreviewSourceRef.current, []);
        return;
      }

      trimPreviewLayer.setVisible(true);
      let cancelled = false;

      ensureLandMask(outlookTrimStrategy)
        .then((landMask) => {
          if (cancelled || !landMask) {
            return;
          }
          const previewFeatures = buildTrimmedOutlookPreviewFeatures(
            outlooks,
            landMask,
            outlookTrimStrategy,
            { customLayers },
          );
          syncTrimPreviewSource(trimPreviewSourceRef.current, previewFeatures);
        })
        .catch(() => {
          /* Reconciliation errors are reported through the source statistics. */
        });

      return () => { // skipcq: JS-0045 -- React effects return this cleanup function intentionally.
        cancelled = true;
      };
    }, [customLayers, outlookTrimPreviewOnly, outlookTrimStrategy, outlooks]);

    // Handlers for toolbar buttons to switch interaction modes and toggle style picker.
    const handleSetModePan = () => {
      setInteractionMode("pan");
    };

    // Draw mode allows users to draw new polygons on the map, which are then added to the Redux store and rendered on the map.
    const handleSetModeDraw = () => {
      setInteractionMode("draw");
    };

    // Delete mode allows users to click on existing polygons to remove them from the map and the Redux store.
    const handleSetModeDelete = () => {
      setInteractionMode("delete");
    };

    /** Switches the forecast map into polygon-edit mode. */
    const handleSetModeEdit = () => {
      setInteractionMode("edit");
    };

    return (
      <div className="map-container" data-testid="forecast-map" translate="no"> {/* skipcq: JS-0415 -- the toolbar is intentionally nested inside the map container. */}
        <AccessibleMapViewport
          ref={mapElementRef}
          label="Forecast map"
          style={{ width: "100%", height: "100%" }}
        />
        <div className="map-toolbar-bottom-right">
          <div
            className={`map-toolbar-surface${
              interactionMode === "edit" && paintBucketAvailable ? " map-toolbar-surface--edit-active" : ""
            }`}
          >
            <ToggleButton
              variant="unstyled"
              size="none"
              pressed={interactionMode === "pan"}
              className={`map-toolbar-button mode-pan ${interactionMode === "pan" ? "active" : ""}`}
              onClick={handleSetModePan}
              title="Pan map"
              aria-label="Pan map"
            >
              Pan
            </ToggleButton>
            <ToggleButton
              variant="unstyled"
              size="none"
              pressed={interactionMode === "draw"}
              onClick={handleSetModeDraw}
              className={`map-toolbar-button mode-draw ${interactionMode === "draw" ? "active" : ""}`}
              title="Draw polygons"
              aria-label="Draw polygons"
            >
              Draw
            </ToggleButton>
            <ToggleButton
              variant="unstyled"
              size="none"
              pressed={interactionMode === "delete"}
              onClick={handleSetModeDelete}
              className={`map-toolbar-button mode-delete ${interactionMode === "delete" ? "active" : ""}`}
              title="Delete polygons"
              aria-label="Delete polygons"
            >
              Delete
            </ToggleButton>
            {paintBucketEnabled && (
              <>
                <ToggleButton
                  variant="unstyled"
                  size="none"
                  pressed={interactionMode === "edit"}
                  onClick={handleSetModeEdit}
                  disabled={!paintBucketAvailable}
                  className={`map-toolbar-button mode-edit ${interactionMode === "edit" ? "active" : ""}`}
                  title={paintBucketAvailable
                    ? "Edit existing polygon risk levels"
                    : "Switch to a probabilistic outlook (tornado, wind, hail) to use Edit"}
                  aria-label="Edit polygon risk"
                >
                  Edit
                </ToggleButton>
                {interactionMode === "edit" && paintBucketAvailable && (
                  <div
                    className="map-toolbar-edit-toggle"
                    role="group"
                    aria-label="Edit behavior"
                  >
                    <ToggleButton
                      variant="unstyled"
                      size="none"
                      pressed={editBehavior === "step"}
                      className={editBehavior === "step" ? "active" : ""}
                      onClick={() => setEditBehavior("step")}
                      title="Click to raise risk; use Down or Shift+click to lower"
                    >
                      Step
                    </ToggleButton>
                    {editBehavior === "step" && (
                      <>
                        <ToggleButton
                          variant="unstyled"
                          size="none"
                          pressed={stepDirection === "up"}
                          className={stepDirection === "up" ? "active" : ""}
                          onClick={() => setStepDirection("up")}
                          title="Step up on polygon click"
                        >
                          Up
                        </ToggleButton>
                        <ToggleButton
                          variant="unstyled"
                          size="none"
                          pressed={stepDirection === "down"}
                          className={stepDirection === "down" ? "active" : ""}
                          onClick={() => setStepDirection("down")}
                          title="Step down on polygon click"
                        >
                          Down
                        </ToggleButton>
                      </>
                    )}
                    <ToggleButton
                      variant="unstyled"
                      size="none"
                      pressed={editBehavior === "assign"}
                      className={editBehavior === "assign" ? "active" : ""}
                      onClick={() => setEditBehavior("assign")}
                      title="Click to apply the active risk level"
                    >
                      Set
                    </ToggleButton>
                  </div>
                )}
              </>
            )}
            <span className="map-toolbar-divider" aria-hidden="true" />
            <button
              type="button"
              className={`map-toolbar-button mode-key ${showDesktopLegend ? "active" : ""}`}
              onClick={() => setShowDesktopLegend((isVisible) => !isVisible)}
              title={showDesktopLegend ? "Hide map key" : "Show map key"}
              aria-label={showDesktopLegend ? "Hide map key" : "Show map key"}
              aria-expanded={showDesktopLegend}
            >
              Key
            </button>
            <span className="map-toolbar-spacer" aria-hidden="true" />
            <div className="map-history-group" aria-label="Map edit history">
              <button
                type="button"
                className="map-toolbar-button map-history-button"
                onClick={() => dispatch(undoLastEdit())}
                disabled={!canUndo}
                title="Undo last map edit (Ctrl/Cmd+Z)"
                aria-label="Undo"
              >
                <Undo2 className="map-history-icon" aria-hidden="true" />
                <span className="map-history-label">Undo</span>
              </button>
              <button
                type="button"
                className="map-toolbar-button map-history-button"
                onClick={() => dispatch(redoLastEdit())}
                disabled={!canRedo}
                title="Redo last map edit (Ctrl/Cmd+Y)"
                aria-label="Redo"
              >
                <Redo2 className="map-history-icon" aria-hidden="true" />
                <span className="map-history-label">Redo</span>
              </button>
            </div>
          </div>
          <div className="map-toolbar-help-surface">
            {getMapToolbarHelpText({
              interactionMode,
              editBehavior,
              stepDirection,
              activeProbability: drawingState.activeProbability,
              paintBucketFeedback,
            })}
          </div>
        </div>
        <Legend desktopOpen={showDesktopLegend} mobileOpen={showMobileLegend} showReportLegend={false} />
        <button
          type="button"
          className={`map-key-popout-button ${showMobileLegend ? "active" : ""}`}
          onClick={() => setShowMobileLegend((isVisible) => !isVisible)}
          title={showMobileLegend ? "Hide map key" : "Show map key"}
          aria-label={showMobileLegend ? "Hide map key" : "Show map key"}
          aria-expanded={showMobileLegend}
        >
          <span aria-hidden="true">{showMobileLegend ? "▾" : "▴"}</span>
          Key
        </button>
        <StatusOverlay />
        <CategoricalErrorBanner />
        <UnofficialBadge />
      </div>
    );
};

OpenLayersForecastMap.displayName = "OpenLayersForecastMap";

export default OpenLayersForecastMap;
