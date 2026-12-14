/**
 * Winter polygon layer: draws one window's resolved polygons above the shared
 * OpenLayers basemap and owns the drawing interactions. Draw adds a polygon,
 * select picks one, edit drags the selected polygon vertices, and delete
 * removes the polygon under the pointer. The map stores nothing; every change
 * flows back through callbacks so Winter state stays the source of truth.
 */
import { useEffect, useMemo, useRef } from 'react';
import type OLMap from 'ol/Map';
import Feature from 'ol/Feature';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import Collection from 'ol/Collection';
import Draw, { type DrawEvent } from 'ol/interaction/Draw';
import Modify from 'ol/interaction/Modify';
import Snap from 'ol/interaction/Snap';
import type { Geometry } from 'ol/geom';
import { Fill, Stroke, Style, Text } from 'ol/style';
import type { Polygon } from 'geojson';
import { removeDrawInteraction } from '../Map/openLayersForecastUtilityHelpers';
import { featureToPolygon, polygonToGeometry } from '../Mesoscale/areas/areaModel';
import type { ResolvedWinterPolygon, WinterTool } from './winterModel';

export type WinterMapTool = WinterTool | 'view';

interface Props {
  map: OLMap;
  resolved: ResolvedWinterPolygon[];
  tool: WinterMapTool;
  selectedId: string | null;
  selectedLayerId: string | null;
  onDrawn: (polygon: Polygon) => void;
  onModified: (id: string, polygon: Polygon) => void;
  onSelect: (id: string | null) => void;
  onDelete: (id: string) => void;
}

const WINTER_LAYER_Z_INDEX = 1000;
const FORM_FIELD_SELECTOR = 'input, textarea, select, [contenteditable="true"]';

/** Converts a hex color to rgba so polygon fills can fade by selection state. */
const hexToRgba = (hex: string, alpha: number): string => {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return hex;
  const value = parseInt(match[1], 16);
  return `rgba(${(value >> 16) & 255},${(value >> 8) & 255},${value & 255},${alpha})`;
};

/** Styles one polygon feature from the category color it was drawn with. */
const winterStyle = (feature: Feature<Geometry>, selected: boolean): Style => {
  const color = String(feature.get('winterColor') ?? '#3b82f6');
  const inSelectedLayer = feature.get('winterSelectedLayer') === true;
  const probabilistic = feature.get('winterProbabilistic') === true;
  const label = String(feature.get('winterLabel') ?? '');
  return new Style({
    fill: new Fill({ color: hexToRgba(color, selected ? 0.72 : inSelectedLayer ? 0.55 : 0.32) }),
    stroke: new Stroke({
      color,
      width: selected || inSelectedLayer ? 3 : 2,
      lineDash: probabilistic ? [9, 6] : undefined,
    }),
    text: label
      ? new Text({
          text: label,
          font: '700 12px sans-serif',
          fill: new Fill({ color: '#111827' }),
          backgroundFill: new Fill({ color: 'rgba(255,255,255,0.82)' }),
          backgroundStroke: new Stroke({ color: 'rgba(15,23,42,0.25)', width: 1 }),
          padding: [3, 7, 3, 7],
        })
      : undefined,
  });
};

/** Creates the vector layer once and mirrors the resolved polygons into it. */
const useWinterSource = (
  map: OLMap,
  resolved: ResolvedWinterPolygon[],
  selectedId: string | null,
  selectedLayerId: string | null,
): VectorSource<Feature<Geometry>> => {
  const source = useMemo(() => new VectorSource<Feature<Geometry>>(), []);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;

  useEffect(() => {
    const layer = new VectorLayer({
      source,
      zIndex: WINTER_LAYER_Z_INDEX,
      style: (feature) => winterStyle(feature as Feature<Geometry>, String(feature.getId()) === selectedRef.current),
      properties: { winterPolygons: true },
    });
    map.addLayer(layer);
    return () => { map.removeLayer(layer); };
  }, [map, source]);

  useEffect(() => {
    source.clear(true);
    source.addFeatures(resolved.flatMap(({ polygon, layer, category }) => {
      const geometry = polygonToGeometry(polygon.geometry);
      if (!geometry) return [];
      const feature = new Feature({
        geometry,
        winterLabel: polygon.label,
        winterColor: category.color,
        winterProbabilistic: layer.style === 'Probabilistic',
        winterSelectedLayer: layer.id === selectedLayerId,
      });
      feature.setId(polygon.id);
      return [feature];
    }));
  }, [resolved, selectedLayerId, source]);

  useEffect(() => { source.changed(); }, [selectedId, source]);
  return source;
};

/** Click picks the topmost polygon or deletes it in delete mode; empty map clears the selection. */
const usePointerPick = (map: OLMap, tool: WinterMapTool, onSelect: (id: string | null) => void, onDelete: (id: string) => void): void => {
  useEffect(() => {
    const pickTools: WinterMapTool[] = ['select', 'edit', 'delete'];
    if (!pickTools.includes(tool)) return undefined;
    /** Handles one map click against the Winter polygon layer. */
    const handler = (event: { pixel: number[] }): void => {
      const hit = map.forEachFeatureAtPixel(event.pixel, (feature) => feature, {
        layerFilter: (layer) => layer.get('winterPolygons') === true,
      });
      if (!hit) { onSelect(null); return; }
      const id = String(hit.getId());
      if (tool === 'delete') onDelete(id);
      else onSelect(id);
    };
    map.on('singleclick', handler);
    return () => { map.un('singleclick', handler); };
  }, [map, tool, onSelect, onDelete]);
};

/** Forwards a finished sketch as a polygon, ignoring degenerate clicks. */
const handleDrawEnd = (event: DrawEvent, onDrawn: (polygon: Polygon) => void): void => {
  const polygon = featureToPolygon(event.feature as Feature<Geometry>);
  if (polygon) onDrawn(polygon);
};

/** Backspace and Escape edit the sketch, except while typing in a form field. */
const drawKeyHandler = (draw: Draw) => (event: KeyboardEvent): void => {
  if ((event.target as HTMLElement | null)?.closest?.(FORM_FIELD_SELECTOR)) return;
  if (event.key === 'Escape') draw.abortDrawing();
  if (event.key === 'Backspace') draw.removeLastPoint();
};

/** Adds the OpenLayers draw interaction while the draw tool is active. */
const useDrawTool = (map: OLMap, source: VectorSource<Feature<Geometry>>, tool: WinterMapTool, onDrawn: (polygon: Polygon) => void): void => {
  useEffect(() => {
    if (tool !== 'draw') return undefined;
    const draw = new Draw({ source: new VectorSource(), type: 'Polygon' });
    const snap = new Snap({ source });
    const onKeyDown = drawKeyHandler(draw);
    draw.on('drawend', (event) => handleDrawEnd(event, onDrawn));
    map.addInteraction(draw);
    map.addInteraction(snap);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      removeDrawInteraction(map, draw);
      map.removeInteraction(snap);
    };
  }, [map, source, tool, onDrawn]);
};

interface ModifySelectedArgs {
  map: OLMap;
  source: VectorSource<Feature<Geometry>>;
  tool: WinterMapTool;
  selectedId: string | null;
  onModified: (id: string, polygon: Polygon) => void;
}

/** Lets the forecaster drag the vertices of the selected polygon only. */
const useModifySelected = ({ map, source, tool, selectedId, onModified }: ModifySelectedArgs): void => {
  useEffect(() => {
    const selected = selectedId && tool === 'edit' ? source.getFeatureById(selectedId) : null;
    if (!selected) return undefined;
    const modify = new Modify({ features: new Collection([selected as Feature<Geometry>]) });
    const snap = new Snap({ source });
    modify.on('modifyend', () => {
      const polygon = featureToPolygon(selected as Feature<Geometry>);
      if (polygon) onModified(selectedId as string, polygon);
    });
    map.addInteraction(modify);
    map.addInteraction(snap);
    return () => { map.removeInteraction(modify); map.removeInteraction(snap); };
  }, [map, source, tool, selectedId, onModified]);
};

/** Attaches the Winter polygon source and interactions to a live map. */
export const WinterPolygonLayer: React.FC<Props> = ({
  map, resolved, tool, selectedId, selectedLayerId, onDrawn, onModified, onSelect, onDelete,
}) => {
  const source = useWinterSource(map, resolved, selectedId, selectedLayerId);
  usePointerPick(map, tool, onSelect, onDelete);
  useDrawTool(map, source, tool, onDrawn);
  useModifySelected({ map, source, tool, selectedId, onModified });
  return null;
};
