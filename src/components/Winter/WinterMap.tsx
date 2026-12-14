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

const DOMAIN: [number, number, number, number] = [-95, 37, -75, 50];
const ringFromMap = (coordinates: number[][][]): Polygon['coordinates'] => coordinates.map((ring) =>
  ring.map(([x, y]) => toLonLat([x, y]) as [number, number]),
);
const polygonFromMap = (geometry: OLPolygon): Polygon => ({ type: 'Polygon', coordinates: ringFromMap(geometry.getCoordinates()) });
const polygonToMap = (geometry: Polygon): OLPolygon => new OLPolygon(
  geometry.coordinates.map((ring) => ring.map(([longitude, latitude]) => fromLonLat([longitude, latitude]))),
);

const rgba = (color: string, alpha: number): string => {
  const match = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(color);
  if (!match) return `rgba(71, 121, 199, ${alpha})`;
  return `rgba(${parseInt(match[1], 16)}, ${parseInt(match[2], 16)}, ${parseInt(match[3], 16)}, ${alpha})`;
};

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
    const layerOrder = new Map(layers.map((layer, index) => [layer.id, index]));
    const visible = new Map(layers.map((layer) => [layer.id, layer]));
    source.addFeatures(shapes.flatMap((shape) => {
      if (shape.windowId !== activeWindowId) return [];
      const layer = visible.get(shape.layerId);
      if (!layer?.visible) return [];
      const value = layer.values.find((item) => item.id === shape.valueId);
      if (!value) return [];
      const feature = new Feature({ geometry: polygonToMap(shape.geometry), label: `${shape.name} · ${value.label}`, color: value.color, layerOrder: layerOrder.get(layer.id) ?? 0 });
      feature.setId(shape.id);
      return [feature];
    }));
  }, [activeWindowId, layers, shapes, source]);

  useEffect(() => {
    vectorLayer.setStyle((feature) => {
      const color = String(feature.get('color') ?? '#4779c7');
      const isSelected = feature.getId() === selectedShapeId;
      return new Style({
        zIndex: Number(feature.get('layerOrder') ?? 0),
        fill: new Fill({ color: rgba(color, 0.28) }),
        stroke: new Stroke({ color: isSelected ? '#182b48' : color, width: isSelected ? 3 : 2 }),
        text: new Text({ text: String(feature.get('label') ?? ''), font: '600 12px sans-serif', fill: new Fill({ color: '#182b48' }), stroke: new Stroke({ color: 'rgba(255,255,255,.92)', width: 3 }), overflow: true }),
      });
    });
    vectorLayer.changed();
  }, [selectedShapeId, vectorLayer]);

  useEffect(() => {
    if (mode === 'pan') return undefined;
    if (mode === 'draw') {
      if (!activeLayerId || !activeValueId || !activeWindowId) return undefined;
      const draw = new Draw({ source: new VectorSource(), type: 'Polygon' });
      const handleDrawEnd = (event: DrawEvent): void => {
        const geometry = event.feature.getGeometry();
        if (geometry instanceof OLPolygon) callbackRef.current.onDrawn(polygonFromMap(geometry));
      };
      draw.on('drawend', handleDrawEnd);
      map.addInteraction(draw);
      return () => { map.removeInteraction(draw); };
    }

    const select = new Select({ layers: [vectorLayer], hitTolerance: 5 });
    const selection = select.getFeatures();
    const selectListener = (): void => callbackRef.current.onSelect(selection.item(0)?.getId()?.toString() ?? null);
    select.on('select', selectListener);
    map.addInteraction(select);
    if (selectedShapeId) {
      const existing = source.getFeatureById(selectedShapeId);
      if (existing) selection.push(existing);
    }
    let modify: Modify | null = null;
    if (mode === 'edit') {
      modify = new Modify({ features: selection });
      const modifyEnd = (): void => {
        selection.forEach((feature) => {
          const geometry = feature.getGeometry();
          const id = feature.getId()?.toString();
          if (geometry instanceof OLPolygon && id) callbackRef.current.onModified(id, polygonFromMap(geometry));
        });
      };
      modify.on('modifyend', modifyEnd);
      map.addInteraction(modify);
    }
    return () => {
      map.removeInteraction(select);
      if (modify) map.removeInteraction(modify);
    };
  }, [activeLayerId, activeValueId, activeWindowId, map, mode, selectedShapeId, source, vectorLayer]);

  return null;
};

export const WinterMap: React.FC<WinterMapProps> = (props) => (
  <MesoscaleMap layers={[]} domainBounds={DOMAIN}>
    {(map) => <WinterDrawingLayer {...props} map={map} />}
  </MesoscaleMap>
);
