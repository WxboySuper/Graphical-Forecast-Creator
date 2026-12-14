import { useEffect, useMemo, useRef } from 'react';
import Feature from 'ol/Feature';
import type OLMap from 'ol/Map';
import Draw, { type DrawEvent } from 'ol/interaction/Draw';
import Modify from 'ol/interaction/Modify';
import Select from 'ol/interaction/Select';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { Polygon as OLPolygon, type Geometry } from 'ol/geom';
import { fromLonLat, toLonLat } from 'ol/proj';
import { Fill, Stroke, Style, Text } from 'ol/style';
import type { Polygon } from 'geojson';
import { MesoscaleMap } from '../Mesoscale/MesoscaleMap';

export interface WinterShape {
  id: string;
  name: string;
  geometry: Polygon;
  layerId: string;
  windowId: string;
  valueId: string;
}

export interface WinterMapLayer {
  id: string;
  name: string;
  color: string;
  visible: boolean;
  order: number;
  values: Array<{ id: string; label: string; color: string }>;
}

export type WinterDrawMode = 'pan' | 'select' | 'draw' | 'edit';

interface WinterMapProps {
  shapes: WinterShape[];
  layers: WinterMapLayer[];
  activeWindowId: string | null;
  activeLayerId: string | null;
  activeValueId: string | null;
  selectedShapeId: string | null;
  mode: WinterDrawMode;
  onDrawn: (geometry: Polygon) => void;
  onSelect: (shapeId: string | null) => void;
  onModified: (shapeId: string, geometry: Polygon) => void;
  label?: string;
}

interface DrawCallbacks {
  onDrawn: (geometry: Polygon) => void;
  onSelect: (shapeId: string | null) => void;
  onModified: (shapeId: string, geometry: Polygon) => void;
}

const DOMAIN: [number, number, number, number] = [-95, 37, -75, 50];

/** Converts a map projection ring into longitude and latitude coordinates. */
const ringFromMap = (coordinates: number[][][]): Polygon['coordinates'] => coordinates.map((ring) =>
  ring.map(([x, y]) => toLonLat([x, y]) as [number, number]),
);

/** Converts an OpenLayers polygon into the forecast's GeoJSON polygon shape. */
const polygonFromMap = (geometry: OLPolygon): Polygon => ({ type: 'Polygon', coordinates: ringFromMap(geometry.getCoordinates()) });

/** Converts a stored longitude and latitude polygon to the map projection. */
const polygonToMap = (geometry: Polygon): OLPolygon => new OLPolygon(
  geometry.coordinates.map((ring) => ring.map(([longitude, latitude]) => fromLonLat([longitude, latitude]))),
);

/** Creates a translucent fill color from a six-digit hex color. */
const rgba = (color: string, alpha: number): string => {
  const match = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(color);
  if (!match) return `rgba(71, 121, 199, ${alpha})`;
  return `rgba(${parseInt(match[1], 16)}, ${parseInt(match[2], 16)}, ${parseInt(match[3], 16)}, ${alpha})`;
};

/** Builds map features for shapes in the active time window and visible layers. */
const getVisibleFeatures = (shapes: WinterShape[], layers: WinterMapLayer[], windowId: string | null): Feature<Geometry>[] => {
  const byId = new Map(layers.map((layer) => [layer.id, layer]));
  return shapes.flatMap((shape) => {
    if (shape.windowId !== windowId) return [];
    const layer = byId.get(shape.layerId);
    if (!layer?.visible) return [];
    const value = layer.values.find((item) => item.id === shape.valueId);
    if (!value) return [];
    const feature = new Feature<Geometry>({
      geometry: polygonToMap(shape.geometry),
      label: `${shape.name} · ${value.label}`,
      color: value.color,
      layerOrder: layer.order,
    });
    feature.setId(shape.id);
    return [feature];
  });
};

/** Creates a fill, outline, and category label for a drawn forecast shape. */
const styleForFeature = (feature: Feature<Geometry>, selectedId: string | null): Style => {
  const color = String(feature.get('color') ?? '#4779c7');
  const selected = feature.getId() === selectedId;
  return new Style({
    zIndex: Number(feature.get('layerOrder') ?? 0),
    fill: new Fill({ color: rgba(color, 0.28) }),
    stroke: new Stroke({ color: selected ? '#182b48' : color, width: selected ? 3 : 2 }),
    text: new Text({ text: String(feature.get('label') ?? ''), font: '600 12px sans-serif', fill: new Fill({ color: '#182b48' }), stroke: new Stroke({ color: 'rgba(255,255,255,.92)', width: 3 }), overflow: true }),
  });
};

/** Adds the OpenLayers drawing interaction and reports completed polygons. */
const addDrawInteraction = (map: OLMap, callbacks: DrawCallbacks): (() => void) => {
  const draw = new Draw({ source: new VectorSource(), type: 'Polygon' });
  /** Reports a finished polygon to the Winter workspace. */
  const handleDrawEnd = (event: DrawEvent): void => {
    const geometry = event.feature.getGeometry();
    if (geometry instanceof OLPolygon) callbacks.onDrawn(polygonFromMap(geometry));
  };
  draw.on('drawend', handleDrawEnd);
  map.addInteraction(draw);
  return () => map.removeInteraction(draw);
};

/** Adds selection and optional vertex editing for visible polygon features. */
const addSelectionInteractions = (
  map: OLMap,
  source: VectorSource<Feature<Geometry>>,
  vectorLayer: VectorLayer<VectorSource<Feature<Geometry>>>,
  selectedShapeId: string | null,
  allowEdit: boolean,
  callbacks: DrawCallbacks,
): (() => void) => {
  const select = new Select({ layers: [vectorLayer], hitTolerance: 5 });
  const selection = select.getFeatures();
  /** Reports the shape selected on the map. */
  const selectListener = (): void => callbacks.onSelect(selection.item(0)?.getId()?.toString() ?? null);
  select.on('select', selectListener);
  map.addInteraction(select);
  addCurrentSelection(source, selection, selectedShapeId);
  const modify = allowEdit ? addModifyInteraction(map, selection, callbacks.onModified) : null;
  return () => removeSelectionInteractions(map, select, modify);
};

/** Restores the shape already selected in the Winter panel. */
const addCurrentSelection = (
  source: VectorSource<Feature<Geometry>>,
  selection: ReturnType<Select['getFeatures']>,
  selectedShapeId: string | null,
): void => {
  if (!selectedShapeId) return;
  const selectedFeature = source.getFeatureById(selectedShapeId);
  if (selectedFeature) selection.push(selectedFeature);
};

/** Adds vertex editing and reports each changed polygon. */
const addModifyInteraction = (
  map: OLMap,
  selection: ReturnType<Select['getFeatures']>,
  onModified: DrawCallbacks['onModified'],
): Modify => {
  const modify = new Modify({ features: selection });
  /** Reports changed geometries after vertex editing ends. */
  const modifyEnd = (): void => {
    selection.forEach((feature) => {
      const geometry = feature.getGeometry();
      const shapeId = feature.getId()?.toString();
      if (geometry instanceof OLPolygon && shapeId) onModified(shapeId, polygonFromMap(geometry));
    });
  };
  modify.on('modifyend', modifyEnd);
  map.addInteraction(modify);
  return modify;
};

/** Removes selection and vertex editing when the map mode changes. */
const removeSelectionInteractions = (map: OLMap, select: Select, modify: Modify | null): void => {
  map.removeInteraction(select);
  if (modify) map.removeInteraction(modify);
};

/** Keeps the map layer synchronized with stored Winter shapes and the active window. */
const WinterDrawingLayer: React.FC<WinterMapProps & { map: OLMap }> = (props) => {
  const { map, shapes, layers, activeWindowId, activeLayerId, activeValueId, selectedShapeId, mode, onDrawn, onSelect, onModified } = props;
  const source = useMemo(() => new VectorSource<Feature<Geometry>>(), []);
  const vectorLayer = useMemo(() => new VectorLayer({ source, zIndex: 1000 }), [source]);
  const callbackRef = useRef({ onDrawn, onSelect, onModified });
  callbackRef.current = { onDrawn, onSelect, onModified };

  useEffect(() => {
    map.getTargetElement()?.setAttribute('aria-label', props.label ?? 'Winter forecast map');
    map.addLayer(vectorLayer);
    return () => { map.removeLayer(vectorLayer); };
  }, [map, props.label, vectorLayer]);

  useEffect(() => {
    source.clear(true);
    source.addFeatures(getVisibleFeatures(shapes, layers, activeWindowId));
  }, [activeWindowId, layers, shapes, source]);

  useEffect(() => {
    vectorLayer.setStyle((feature) => styleForFeature(feature as Feature<Geometry>, selectedShapeId));
    vectorLayer.changed();
  }, [selectedShapeId, vectorLayer]);

  useEffect(() => {
    const callbacks = callbackRef.current;
    if (mode === 'draw') {
      if (!activeLayerId || !activeValueId || !activeWindowId) return undefined;
      return addDrawInteraction(map, callbacks);
    }
    if (mode === 'select' || mode === 'edit') {
      return addSelectionInteractions(map, source, vectorLayer, selectedShapeId, mode === 'edit', callbacks);
    }
    return undefined;
  }, [activeLayerId, activeValueId, activeWindowId, map, mode, selectedShapeId, source, vectorLayer]);

  return null;
};

/** Renders Winter polygons over the app's shared OpenLayers and OpenFreeMap base. */
export const WinterMap: React.FC<WinterMapProps> = (props) => (
  <MesoscaleMap layers={[]} domainBounds={DOMAIN}>
    {(map) => <WinterDrawingLayer {...props} map={map} />}
  </MesoscaleMap>
);
