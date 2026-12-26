/**
 * File: src/components/Map/OpenLayersVerificationMap.tsx
 * Purpose: Renders the OpenLayers verification map and coordinates verification layers and controls.
 */

import React, {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { useDispatch, useSelector } from "react-redux";
import "ol/ol.css";
import OLMap from "ol/Map";
import View from "ol/View";
import LayerGroup from "ol/layer/Group";
import TileLayer from "ol/layer/Tile";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import OSM from "ol/source/OSM";
import XYZ from "ol/source/XYZ";
import GeoJSON from "ol/format/GeoJSON";
import { fromLonLat } from "ol/proj";
import { RootState } from "../../store";
import { selectVerificationOutlooksForDay } from "../../store/verificationSlice";
import { getGeoBoundarySource } from "../../config/geoBoundarySources";
import { setBaseMapStyle, type BaseMapStyle } from "../../store/overlaysSlice";
import { computeZIndex, getFeatureStyle } from "../../utils/mapStyleUtils";
import { DayType } from "../../types/outlooks";
import type { MapAdapterHandle } from "../../maps/contracts";
import type { Feature as GeoJsonFeature } from "geojson";
import Feature from "ol/Feature";
import Geometry from "ol/geom/Geometry";
import Point from "ol/geom/Point";
import {
  Circle,
  Fill as StyleFill,
  Stroke as StyleStroke,
  Style as OlStyle,
  Fill,
  Stroke,
  Style,
} from "ol/style";
import Legend from "./Legend";
import UnofficialBadge from "./UnofficialBadge";
import AccessibleMapViewport from "./AccessibleMapViewport";
import { createAccessibleMapConfig } from "./accessibleMapConfig";
import { isOpenFreeMapStyle } from "../../lib/openFreeMap";
import "./ForecastMap.css";
import {
  createHatchPattern,
  createLabelOverlaySource,
  resolveFillOpacity,
  resolveStrokeWidth,
  toRgbaColor,
  TOP_OUTLINE_LAYER_Z_INDEX,
  TOP_VECTOR_REFERENCE_LAYER_Z_INDEX,
  TOP_LABEL_LAYER_Z_INDEX,
} from "./openLayersMapStyles";
import {
  applyRasterBasemap,
  beginOpenFreeMapBasemapRequest,
  loadOpenFreeMapBasemap,
} from "./openLayersBasemap";
import { ReportType, type StormReport } from "../../types/stormReports";
import { STORM_REPORT_COLORS, STORM_REPORT_FALLBACK_COLOR } from "../../utils/stormReportColors";
import { isTornadoDamagePoint, type DatEvidence } from "../../utils/dat";

interface OpenLayersVerificationMapProps {
  activeOutlookType?: "categorical" | "tornado" | "wind" | "hail";
  selectedDay?: DayType;
  legendOpen?: boolean;
  datEvidence?: DatEvidence | null;
  datVisible?: boolean;
  ref?: React.Ref<MapAdapterHandle<OLMap> | null>;
}

type VerificationOutlookType = NonNullable<
  OpenLayersVerificationMapProps["activeOutlookType"]
>;

interface OutlookStyleDescriptor {
  outlookType: VerificationOutlookType;
  probability: string;
}

const datColors = {
  EF0: '#94a3b8',
  EF1: '#38bdf8',
  EF2: '#f59e0b',
  EF3: '#f43f5e',
  EF4: '#d946ef',
  EF5: '#7f1d1d',
  EFU: '#f8fafc',
};

/** Returns the display color for a DAT Enhanced Fujita scale. */
const datColorFor = (efScale: string | null | undefined): string => {
  const key = (efScale ?? '').toUpperCase() as keyof typeof datColors;
  return datColors[key] ?? '#fbbf24';
};

/** Builds the line style used for a DAT damage track. */
const buildDatTrackStyle = () => new OlStyle({
  stroke: new StyleStroke({ color: '#fbbf24', width: 3 }),
});

/** Builds the polygon style used for a DAT damage area. */
const buildDatPolygonStyle = (efScale: string | null | undefined) => new OlStyle({
  fill: new StyleFill({ color: 'rgba(245, 158, 11, 0.16)' }),
  stroke: new StyleStroke({ color: datColorFor(efScale), width: 1.5 }),
});

/** Builds the point style used for a DAT damage report. */
const buildDatPointStyle = (efScale: string | null | undefined) => new OlStyle({
  image: new Circle({
    radius: 4,
    fill: new StyleFill({ color: datColorFor(efScale) }),
    stroke: new StyleStroke({ color: '#111827', width: 1 }),
  }),
});

// Style function for storm reports
const buildReportStyle = (type: ReportType) => {
  return new OlStyle({
    image: new Circle({
      radius: 6,
      fill: new StyleFill({
        color: STORM_REPORT_COLORS[type] || STORM_REPORT_FALLBACK_COLOR,
      }),
      stroke: new StyleStroke({
        color: "#FFFFFF", // White border
        width: 1,
      }),
    }),
  });
};

// Cached US states GeoJSON for blank map style (fetched once per session)
let cachedUsStatesGeoJSONVerif: object | null = null;

// Blank land fill for verification map.
const BLANK_LAND_FILL_STYLE_VERIF = new Style({
  fill: new Fill({ color: "#f2ede2" }),
});

// Blank land outlines rendered above outlook polygons.
const BLANK_LAND_OUTLINE_STYLE_VERIF = new Style({
  fill: new Fill({ color: "rgba(0, 0, 0, 0)" }),
  stroke: new Stroke({ color: "#9e9585", width: 1 }),
});

const CIG_PREFIX = "CIG";
const FALLBACK_FILL_COLOR = "#999999";
const FALLBACK_STROKE_COLOR = "#000000";
const CIG_STROKE_COLOR = "#111111";
const CIG_HATCH_STROKE_WIDTH = 1.1;
const CIG_OUTLINE_WIDTH = 1.2;
const CIG_Z_INDEX_BASE = 1000;

/** Keeps verification paint translucent so reports and geographic outlines remain visible. */
export const buildStyle = ({ outlookType, probability }: OutlookStyleDescriptor) => {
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

// Sub-component for the base map style-picker dropdown in the verification map.
const VerifMapStylePicker: React.FC<{
  baseMapStyle: BaseMapStyle;
  onSelect: (e: React.MouseEvent<HTMLButtonElement>) => void;
}> = ({ baseMapStyle, onSelect }) => (
  <div className="absolute bottom-full mb-2 right-0 rounded-md bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 shadow-lg p-2 flex flex-col gap-1 min-w-[120px] z-50">
    {(
      [
        { value: "blank", label: "Blank (Weather)" },
        { value: "osm", label: "OpenStreetMap" },
        { value: "esri-satellite", label: "Satellite" },
      ] as { value: BaseMapStyle; label: string }[]
    ).map(({ value, label }) => (
      <button
        key={value}
        data-style={value}
        type="button"
        className={`text-left px-2 py-1 rounded text-xs hover:bg-gray-100 dark:hover:bg-gray-700 ${baseMapStyle === value ? "font-bold bg-gray-100 dark:bg-gray-700" : ""}`}
        onClick={onSelect}
      >
        {label}
      </button>
    ))}
  </div>
);

/** Map toolbar button that toggles the base map style picker in the verification map. */
const VerifMapStylePickerButton: React.FC<{
  showStylePicker: boolean;
  baseMapStyle: BaseMapStyle;
  onToggle: () => void;
  onSelect: (e: React.MouseEvent<HTMLButtonElement>) => void;
}> = ({ showStylePicker, baseMapStyle, onToggle, onSelect }) => (
  <div className="relative">
    <button
      type="button"
      className="map-toolbar-button"
      onClick={onToggle}
      title="Base map style"
      aria-label="Base map style"
    >
      Map
    </button>
    {showStylePicker && (
      <VerifMapStylePicker baseMapStyle={baseMapStyle} onSelect={onSelect} />
    )}
  </div>
);

/** Map toolbar button that toggles the mobile verification legend. */
export const VerifMapLegendToggleButton: React.FC<{
  mobileOpen: boolean;
  onToggle: () => void;
}> = ({ mobileOpen, onToggle }) => (
  <button
    type="button"
    className="map-toolbar-button map-legend-toggle-button"
    onClick={onToggle}
    title={mobileOpen ? 'Hide map key' : 'Show map key'}
    aria-label={mobileOpen ? 'Hide map key' : 'Show map key'}
    aria-controls="map-legend"
    aria-expanded={mobileOpen}
  >
    Key
  </button>
);

/** Builds the OpenLayers map and its initial layers for the verification view. */
type CreateVerificationMapOptions = {
  mapElement: HTMLDivElement;
  initialMapView: { center: [number, number]; zoom: number };
  mapRef: React.RefObject<OLMap | null>;
  tileLayerRef: React.RefObject<TileLayer<OSM | XYZ> | null>;
  vectorBaseGroupRef: React.RefObject<LayerGroup | null>;
  vectorReferenceGroupRef: React.RefObject<LayerGroup | null>;
  landLayerRef: React.RefObject<VectorLayer<VectorSource> | null>;
  landOutlineLayerRef: React.RefObject<VectorLayer<VectorSource> | null>;
  outlookLayerRef: React.RefObject<VectorLayer<VectorSource> | null>;
  labelLayerRef: React.RefObject<TileLayer<XYZ> | null>;
  landSourceRef: React.RefObject<VectorSource>;
  vectorSourceRef: React.RefObject<VectorSource>;
  stormReportsSourceRef: React.RefObject<VectorSource>;
  datEvidenceSourceRef: React.RefObject<VectorSource>;
};

const createVerificationMap = ({
  mapElement,
  initialMapView,
  mapRef,
  tileLayerRef,
  vectorBaseGroupRef,
  vectorReferenceGroupRef,
  landLayerRef,
  landOutlineLayerRef,
  outlookLayerRef,
  labelLayerRef,
  landSourceRef,
  vectorSourceRef,
  stormReportsSourceRef,
  datEvidenceSourceRef,
}: CreateVerificationMapOptions): OLMap => {
  const baseTileLayer = new TileLayer({
    source: new OSM({ crossOrigin: "anonymous" }),
  });
  tileLayerRef.current = baseTileLayer;
  const vectorBaseGroup = new LayerGroup({
    visible: false,
    zIndex: 1,
  });
  vectorBaseGroupRef.current = vectorBaseGroup;
  const vectorReferenceGroup = new LayerGroup({
    visible: false,
    zIndex: TOP_VECTOR_REFERENCE_LAYER_Z_INDEX,
  });
  vectorReferenceGroupRef.current = vectorReferenceGroup;
  // Land fill sits above the base tile layer for blank style.
  const landLayer = new VectorLayer({
    source: landSourceRef.current,
    visible: false,
    zIndex: 1,
    style: BLANK_LAND_FILL_STYLE_VERIF,
  });
  landLayerRef.current = landLayer;
  const landOutlineLayer = new VectorLayer({
    source: landSourceRef.current,
    visible: false,
    zIndex: TOP_OUTLINE_LAYER_Z_INDEX,
    style: BLANK_LAND_OUTLINE_STYLE_VERIF,
  });
  landOutlineLayerRef.current = landOutlineLayer;
  const outlookLayer = new VectorLayer({
    source: vectorSourceRef.current,
    zIndex: 3,
  });
  outlookLayerRef.current = outlookLayer;
  const labelLayer = new TileLayer({
    source: createLabelOverlaySource("osm") ?? undefined,
    visible: true,
    zIndex: TOP_LABEL_LAYER_Z_INDEX,
  });
  labelLayerRef.current = labelLayer;

  // Initialize the map with the base tile layer, land layer, outlook layer, and storm reports layer.
  const map = new OLMap(
    createAccessibleMapConfig({
      target: mapElement,
      layers: [
        baseTileLayer,
        vectorBaseGroup,
        landLayer,
        outlookLayer,
        landOutlineLayer,
        vectorReferenceGroup,
        new VectorLayer({
          source: stormReportsSourceRef.current,
          zIndex: 4,
          style: (feature) =>
            buildReportStyle(feature.get("type") as ReportType),
        }),
        new VectorLayer({
          source: datEvidenceSourceRef.current,
          zIndex: 5,
        }),
        labelLayer,
      ],
      view: new View({
        center: fromLonLat([
          initialMapView.center[1],
          initialMapView.center[0],
        ]),
        zoom: initialMapView.zoom,
      }),
    }),
  );

  mapRef.current = map;
  return map;
};

/** Safely asks OpenLayers to remeasure the map after layout changes. */
const updateVerificationMapSizeSafely = (map: OLMap): void => {
  try {
    map.updateSize();
  } catch {
    // ignore
  }
};

/** Keeps the verification map sized after mount and returns a cleanup for its observers. */
const startVerificationMapResizeHandling = (map: OLMap, targetEl: HTMLDivElement | null): (() => void) => {
  const updateSizeSafely = () => updateVerificationMapSizeSafely(map);
  const raf1 = window.requestAnimationFrame(updateSizeSafely);
  const raf2 = window.requestAnimationFrame(updateSizeSafely);
  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined" && targetEl) {
    resizeObserver = new ResizeObserver(() => updateSizeSafely());
    resizeObserver.observe(targetEl);
  }

  return () => {
    window.cancelAnimationFrame(raf1);
    window.cancelAnimationFrame(raf2);
    if (resizeObserver) {
      resizeObserver.disconnect();
    }
  };
};

/** Applies the Redux map view to the live OpenLayers view without redundant view updates. */
const syncVerificationMapView = (
  mapRef: React.RefObject<OLMap | null>,
  center: [number, number],
  zoom: number,
): void => {
  const map = mapRef.current;
  if (!map) return;

  const view = map.getView();
  const targetCenter = fromLonLat([center[1], center[0]]);
  const currentCenter = view.getCenter();
  const currentZoom = view.getZoom() || 4;

  if (!currentCenter) {
    view.setCenter(targetCenter);
    view.setZoom(zoom);
    return;
  }

  const centerChanged =
    Math.abs(currentCenter[0] - targetCenter[0]) > 0.01 ||
    Math.abs(currentCenter[1] - targetCenter[1]) > 0.01;
  const zoomChanged = Math.abs(currentZoom - zoom) > 0.000001;

  if (!centerChanged) {
    if (!zoomChanged) return;
  }

  view.setCenter(targetCenter);
  view.setZoom(zoom);
};

/** Fetches, parses, and adds US state boundaries to the blank land source. */
const fetchAndAddVerificationStates = async (landSourceRef: React.RefObject<VectorSource>): Promise<void> => {
  let geoData = cachedUsStatesGeoJSONVerif;
  if (!geoData) {
    const res = await fetch(getGeoBoundarySource("usStates").url);
    if (!res.ok) {
      throw new Error(`Failed to load US states boundaries: HTTP ${res.status}`);
    }
    geoData = await res.json();
    cachedUsStatesGeoJSONVerif = geoData;
  }
  const format = new GeoJSON();
  const features = format.readFeatures(geoData, {
    dataProjection: "EPSG:4326",
    featureProjection: "EPSG:3857",
  });
  landSourceRef.current.addFeatures(features as Feature[]);
};

/** Loads US state boundaries for the verification map's blank land layer when missing. */
const loadVerificationStatesBoundaries = (landSourceRef: React.RefObject<VectorSource>): void => {
  if (landSourceRef.current.getFeatures().length > 0) {
    return;
  }

  fetchAndAddVerificationStates(landSourceRef).catch(() => {
    /* US states layer fetch failed, non-fatal */
  });
};

/** Clears the split OpenFreeMap base/reference groups so non-vector styles can render normally. */
const hideVerificationVectorBasemapGroups = (
  vectorBaseGroup: LayerGroup,
  vectorReferenceGroup: LayerGroup,
): void => {
  vectorBaseGroup.setVisible(false);
  vectorReferenceGroup.setVisible(false);
  vectorBaseGroup.getLayers().clear();
  vectorReferenceGroup.getLayers().clear();
};

type VerificationBasemapTargets = {
  tile: TileLayer<OSM | XYZ>;
  vectorBaseGroup: LayerGroup;
  vectorReferenceGroup: LayerGroup;
  land: VectorLayer<VectorSource>;
  landOutline: VectorLayer<VectorSource>;
  labels: TileLayer<XYZ>;
  el: HTMLDivElement;
};

/** Resolves the mounted basemap layer refs, returning null until every layer is ready. */
const resolveVerificationBasemapTargets = (refs: {
  tileLayerRef: React.RefObject<TileLayer<OSM | XYZ> | null>;
  vectorBaseGroupRef: React.RefObject<LayerGroup | null>;
  vectorReferenceGroupRef: React.RefObject<LayerGroup | null>;
  landLayerRef: React.RefObject<VectorLayer<VectorSource> | null>;
  landOutlineLayerRef: React.RefObject<VectorLayer<VectorSource> | null>;
  labelLayerRef: React.RefObject<TileLayer<XYZ> | null>;
  mapElementRef: React.RefObject<HTMLDivElement | null>;
}): VerificationBasemapTargets | null => {
  const tile = refs.tileLayerRef.current;
  if (!tile) return null;
  const vectorBaseGroup = refs.vectorBaseGroupRef.current;
  if (!vectorBaseGroup) return null;
  const vectorReferenceGroup = refs.vectorReferenceGroupRef.current;
  if (!vectorReferenceGroup) return null;
  const land = refs.landLayerRef.current;
  if (!land) return null;
  const landOutline = refs.landOutlineLayerRef.current;
  if (!landOutline) return null;
  const labels = refs.labelLayerRef.current;
  if (!labels) return null;
  const el = refs.mapElementRef.current;
  if (!el) return null;
  return { tile, vectorBaseGroup, vectorReferenceGroup, land, landOutline, labels, el };
};

type ApplyVerificationBasemapOptions = VerificationBasemapTargets & {
  baseMapStyle: BaseMapStyle;
  landSourceRef: React.RefObject<VectorSource>;
  vectorStyleRequestRef: React.RefObject<number>;
};

/** Switches the verification map between blank, OpenFreeMap vector, and raster basemaps. */
const applyVerificationBasemapStyle = ({
  baseMapStyle,
  tile,
  vectorBaseGroup,
  vectorReferenceGroup,
  land,
  landOutline,
  labels,
  el,
  landSourceRef,
  vectorStyleRequestRef,
}: ApplyVerificationBasemapOptions): void => {
  // Every style change invalidates any OpenFreeMap request started by a
  // previous selection, including a switch back to a raster or blank map.
  const requestId = beginOpenFreeMapBasemapRequest(vectorStyleRequestRef);

  // Keep state outlines above outlook polygons across base-map styles.
  loadVerificationStatesBoundaries(landSourceRef);

  if (baseMapStyle === "blank") {
    hideVerificationVectorBasemapGroups(vectorBaseGroup, vectorReferenceGroup);
    tile.setVisible(false);
    land.setVisible(true);
    landOutline.setVisible(true);
    labels.setVisible(false);
    el.style.backgroundColor = "#b8d4e8";
    return;
  }

  if (isOpenFreeMapStyle(baseMapStyle)) {
    tile.setVisible(false);
    land.setVisible(false);
    landOutline.setVisible(true);
    labels.setVisible(false);
    el.style.backgroundColor = "";
    hideVerificationVectorBasemapGroups(vectorBaseGroup, vectorReferenceGroup);

    loadOpenFreeMapBasemap({
      style: baseMapStyle,
      tile,
      labels,
      vectorBaseGroup,
      vectorReferenceGroup,
      requestRef: vectorStyleRequestRef,
      requestId,
      logPrefix: "verification-map",
    });
    return;
  }

  hideVerificationVectorBasemapGroups(vectorBaseGroup, vectorReferenceGroup);
  tile.setVisible(true);
  land.setVisible(false);
  landOutline.setVisible(true);
  el.style.backgroundColor = "";
  applyRasterBasemap({
    style: baseMapStyle as Exclude<BaseMapStyle, "blank">,
    tile,
    labels,
  });
};

/** Renders the active verification outlook features with their computed z-order styles. */
const syncVerificationOutlookFeatures = (
  activeFeatures: Array<{ feature: GeoJsonFeature; probability: string }>,
  activeOutlookType: VerificationOutlookType,
  vectorSourceRef: React.RefObject<VectorSource>,
): void => {
  const source = vectorSourceRef.current;
  source.clear();

  const format = new GeoJSON();
  const sortedFeatures = [...activeFeatures].sort((a, b) =>
    computeZIndex(activeOutlookType, a.probability) -
    computeZIndex(activeOutlookType, b.probability),
  );

  sortedFeatures.forEach(({ feature, probability }) => {
    const olFeature = format.readFeature(feature, {
      dataProjection: "EPSG:4326",
      featureProjection: "EPSG:3857",
    });

    if (Array.isArray(olFeature)) {
      olFeature.forEach((item) => {
        item.setStyle(buildStyle({ outlookType: activeOutlookType, probability }));
        source.addFeature(item);
      });
    } else {
      olFeature.setStyle(buildStyle({ outlookType: activeOutlookType, probability }));
      source.addFeature(olFeature);
    }
  });
};

/** Decides whether a storm report is visible in the active verification filter. */
const shouldShowVerificationReport = (
  report: StormReport,
  filterByType: Record<ReportType, boolean>,
  activeOutlookType: VerificationOutlookType,
): boolean => {
  if (!filterByType[report.type]) {
    return false;
  }
  if (activeOutlookType === "categorical") {
    return true;
  }
  return report.type === activeOutlookType;
};

/** Renders the visible storm reports as points on the verification map. */
const syncVerificationStormReports = ({
  reports,
  reportsVisible,
  filterByType,
  activeOutlookType,
  stormReportsSourceRef,
}: {
  reports: StormReport[];
  reportsVisible: boolean;
  filterByType: Record<ReportType, boolean>;
  activeOutlookType: VerificationOutlookType;
  stormReportsSourceRef: React.RefObject<VectorSource>;
}): void => {
  const source = stormReportsSourceRef.current;
  source.clear();
  if (!reportsVisible) return;

  const filteredReports = reports.filter((report) =>
    shouldShowVerificationReport(report, filterByType, activeOutlookType),
  );
  filteredReports.forEach((report) => {
    const geometry = new Point(fromLonLat([report.longitude, report.latitude]));
    const feature = new Feature({
      geometry,
      type: report.type,
      reportId: report.id,
    });
    feature.setStyle(buildReportStyle(report.type));
    source.addFeature(feature);
  });
};

type VerificationDatEvidence = NonNullable<OpenLayersVerificationMapProps["datEvidence"]>;

/** Adds DAT damage tracks to the verification source. */
const addVerificationDatTracks = (
  format: GeoJSON,
  datEvidence: VerificationDatEvidence,
  source: VectorSource,
): void => {
  datEvidence.tracks
    .filter((track) => /^EF(?:[0-5]|U)$/i.test(track.efScale ?? ''))
    .forEach((track) => {
      const feature = format.readFeature({
        type: 'Feature',
        geometry: track.geometry,
        properties: { datType: 'track', objectId: track.objectId, efScale: track.efScale },
      }, { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' }) as Feature<Geometry>;
      feature.setStyle(buildDatTrackStyle());
      source.addFeature(feature);
    });
};

/** Adds DAT damage polygons to the verification source. */
const addVerificationDatPolygons = (
  format: GeoJSON,
  datEvidence: VerificationDatEvidence,
  source: VectorSource,
): void => {
  datEvidence.damagePolygons
    .filter((polygon) => /^EF(?:[0-5]|U)$/i.test(polygon.efScale ?? ''))
    .forEach((polygon) => {
      const feature = format.readFeature({
        type: 'Feature',
        geometry: polygon.geometry,
        properties: { datType: 'polygon', objectId: polygon.objectId, efScale: polygon.efScale },
      }, { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' }) as Feature<Geometry>;
      feature.setStyle(buildDatPolygonStyle(polygon.efScale));
      source.addFeature(feature);
    });
};

/** Adds valid DAT damage points to the verification source. */
const addVerificationDatPoints = (
  datEvidence: VerificationDatEvidence,
  source: VectorSource,
): void => {
  datEvidence.damagePoints
    .filter((damagePoint) => {
      if (!isTornadoDamagePoint(damagePoint)) return false;
      if (damagePoint.longitude === null) return false;
      return damagePoint.latitude !== null;
    })
    .forEach((damagePoint) => {
      if (damagePoint.longitude === null) return;
      if (damagePoint.latitude === null) return;
      const feature = new Feature({
        geometry: new Point(fromLonLat([damagePoint.longitude, damagePoint.latitude])),
        datType: 'point',
        objectId: damagePoint.objectId,
        efScale: damagePoint.efScale,
      });
      feature.setStyle(buildDatPointStyle(damagePoint.efScale));
      source.addFeature(feature);
    });
};

const VERIFICATION_DAT_OUTLOOK_TYPES: VerificationOutlookType[] = ["categorical", "tornado"];

/** Renders DAT evidence overlays for supported verification outlook types. */
const syncVerificationDatEvidence = (
  activeOutlookType: VerificationOutlookType,
  datEvidence: VerificationDatEvidence | null,
  datVisible: boolean,
  datEvidenceSourceRef: React.RefObject<VectorSource>,
): void => {
  const source = datEvidenceSourceRef.current;
  source.clear();
  if (!datVisible) return;
  if (!datEvidence) return;
  if (!VERIFICATION_DAT_OUTLOOK_TYPES.includes(activeOutlookType)) return;

  const format = new GeoJSON();
  addVerificationDatTracks(format, datEvidence, source);
  addVerificationDatPolygons(format, datEvidence, source);
  addVerificationDatPoints(datEvidence, source);
};

// OpenLayers map component for verification view,
// supporting categorical and probabilistic outlooks with storm report overlays and base map style switching.
// @codescene(disable:"Bumpy Road Ahead", disable:"Complex Method", disable:"Complex Conditional", disable:"Large Method")
const OpenLayersVerificationMap = ({
  activeOutlookType = "categorical",
  selectedDay = 1,
  legendOpen = false,
  datEvidence = null,
  datVisible = true,
  ref,
}: OpenLayersVerificationMapProps) => {
  const dispatch = useDispatch();
  const [showStylePicker, setShowStylePicker] = useState(false);
  const [mobileLegendOpen, setMobileLegendOpen] = useState(false);
  const mapElementRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<OLMap | null>(null);
  const tileLayerRef = useRef<TileLayer<OSM | XYZ> | null>(null);
  const vectorBaseGroupRef = useRef<LayerGroup | null>(null);
  const vectorReferenceGroupRef = useRef<LayerGroup | null>(null);
  const vectorStyleRequestRef = useRef(0);
  const landSourceRef = useRef<VectorSource>(new VectorSource());
  const landLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
  const landOutlineLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
  const labelLayerRef = useRef<TileLayer<XYZ> | null>(null);
  const vectorSourceRef = useRef<VectorSource>(new VectorSource());
  const outlookLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
  const stormReportsSourceRef = useRef<VectorSource>(new VectorSource()); // New source for storm reports
  const datEvidenceSourceRef = useRef<VectorSource>(new VectorSource());
  const mapView = useSelector(
    (state: RootState) => state.forecast.currentMapView,
  );
  const initialMapViewRef = useRef(mapView);
  const outlooks = useSelector((state: RootState) =>
    selectVerificationOutlooksForDay(state, selectedDay),
  );
  const baseMapStyle = useSelector(
    (state: RootState) => state.overlays.baseMapStyle,
  );
  const {
    reports,
    visible: reportsVisible,
    filterByType,
  } = useSelector((state: RootState) => state.stormReports); // Select storm reports state

  // Memoize active features based on selected outlook type and available outlooks for the day,
  const activeFeatures = useMemo(() => {
    const outlook = outlooks[activeOutlookType];
    if (!outlook) {
      return [] as Array<{ feature: GeoJsonFeature; probability: string }>;
    }

    // Flatten features from the selected outlook type into a single array with associated probabilities for styling.
    const items: Array<{ feature: GeoJsonFeature; probability: string }> = [];
    outlook.forEach((features, probability) => {
      features.forEach((feature) => {
        items.push({ feature, probability });
      });
    });

    return items;
  }, [activeOutlookType, outlooks]);

  useImperativeHandle(
    ref,
    () => ({
      getMap: () => mapRef.current,
      getEngine: () => "openlayers",
      getView: () => ({
        center: mapView.center,
        zoom: mapView.zoom,
      }),
    }),
    [mapView.center, mapView.zoom],
  );

  useEffect(() => {
    if (!mapElementRef.current || mapRef.current) return undefined;

    const map = createVerificationMap({
      mapElement: mapElementRef.current,
      initialMapView: initialMapViewRef.current,
      mapRef,
      tileLayerRef,
      vectorBaseGroupRef,
      vectorReferenceGroupRef,
      landLayerRef,
      landOutlineLayerRef,
      outlookLayerRef,
      labelLayerRef,
      landSourceRef,
      vectorSourceRef,
      stormReportsSourceRef,
      datEvidenceSourceRef,
    });
    const stopResizeHandling = startVerificationMapResizeHandling(map, mapElementRef.current);

    return () => {
      stopResizeHandling();
      map.setTarget();
      mapRef.current = null;
      vectorBaseGroupRef.current = null;
      vectorReferenceGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    syncVerificationMapView(mapRef, mapView.center, mapView.zoom);
  }, [mapView.center, mapView.zoom]);

  // Swap base tile source / blank land layer when style changes
  useEffect(() => {
    const targets = resolveVerificationBasemapTargets({
      tileLayerRef,
      vectorBaseGroupRef,
      vectorReferenceGroupRef,
      landLayerRef,
      landOutlineLayerRef,
      labelLayerRef,
      mapElementRef,
    });
    if (!targets) return;

    applyVerificationBasemapStyle({
      ...targets,
      baseMapStyle,
      landSourceRef,
      vectorStyleRequestRef,
    });
  }, [baseMapStyle]);

  useEffect(() => {
    const outlookLayer = outlookLayerRef.current;
    if (!outlookLayer) {
      return;
    }

    outlookLayer.setOpacity(1);
  }, [activeOutlookType]);

  useEffect(() => {
    syncVerificationOutlookFeatures(activeFeatures, activeOutlookType, vectorSourceRef);
  }, [activeFeatures, activeOutlookType]);

  useEffect(() => {
    syncVerificationStormReports({
      reports,
      reportsVisible,
      filterByType,
      activeOutlookType,
      stormReportsSourceRef,
    });
  }, [reports, reportsVisible, filterByType, activeOutlookType]);

  useEffect(() => {
    syncVerificationDatEvidence(
      activeOutlookType,
      datEvidence,
      datVisible,
      datEvidenceSourceRef,
    );
  }, [activeOutlookType, datEvidence, datVisible]);

  // Handlers for toolbar buttons to switch interaction modes and toggle style picker.
  const handleToggleStylePicker = () => {
    setShowStylePicker((v) => !v);
  };

  // Handle selection of a base map style from the style picker, updating the Redux store and hiding the picker.
  const handleBaseMapStyleSelect = (e: React.MouseEvent<HTMLButtonElement>) => {
    const style = e.currentTarget.dataset.style as BaseMapStyle | undefined;
    if (!style) {
      return;
    }

    dispatch(setBaseMapStyle(style));
    setShowStylePicker(false);
  };

  return (
    <div className="forecast-map-container" translate="no">
      <AccessibleMapViewport
        ref={mapElementRef}
        label="Verification map"
        style={{ width: "100%", height: "100%" }}
      />
      <div className="map-toolbar-bottom-right">
        <div className="flex items-center gap-1 rounded-md bg-white dark:bg-gray-800 p-1 shadow-md border border-gray-300 dark:border-gray-600">
          <VerifMapStylePickerButton
            showStylePicker={showStylePicker}
            baseMapStyle={baseMapStyle}
            onToggle={handleToggleStylePicker}
            onSelect={handleBaseMapStyleSelect}
          />
          <VerifMapLegendToggleButton
            mobileOpen={mobileLegendOpen}
            onToggle={() => setMobileLegendOpen((open) => !open)}
          />
        </div>
      </div>
      <Legend activeOutlookType={activeOutlookType} desktopOpen={legendOpen} mobileOpen={mobileLegendOpen} showReportLegend />
      <UnofficialBadge />
    </div>
  );
};

OpenLayersVerificationMap.displayName = "OpenLayersVerificationMap";

export default OpenLayersVerificationMap;
