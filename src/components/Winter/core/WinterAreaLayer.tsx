/**
 * Winter map vector layer: area features for the active window plus select,
 * draw, and vertex-modify interactions that call back into forecast state.
 */
import React, { useEffect, useMemo, useRef } from 'react';
import type OLMap from 'ol/Map';
import Feature from 'ol/Feature';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import Collection from 'ol/Collection';
import Draw, { type DrawEvent } from 'ol/interaction/Draw';
import Modify from 'ol/interaction/Modify';
import Snap from 'ol/interaction/Snap';
import { type Geometry } from 'ol/geom';
import type OLPolygon from 'ol/geom/Polygon';
import GeoJSON from 'ol/format/GeoJSON';
import { Fill, Stroke, Style, Text } from 'ol/style';
import type { Polygon } from 'geojson';
import { removeDrawInteraction } from '../../Map/openLayersForecastUtilityHelpers';
import { findCategory, hexToRgba, isValidPolygon, normalizeHex } from './winterModel';
import { checkDrawnRing, checkEditedRings } from './winterPolygonGeometry';
import type { WinterForecastDoc, WinterTool } from './winterTypes';
import { WINTER_VERTEX_HANDLE_KEY } from './winterVertexHandles';

const AREA_LAYER_Z_INDEX = 1000;

const geoJson = new GeoJSON({ dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' });

/** Same checks as a new shape, applied to every ring of an edited polygon. */
const editRejection = (geometry: Geometry | undefined, resolution: number): string | null => (
  checkEditedRings((geometry as OLPolygon | undefined)?.getCoordinates() ?? [], resolution)
);

// skipcq: JS-D1001
const featureToPolygon =(feature: Feature<Geometry>): Polygon | null => {
  const geometry = feature.getGeometry();
  if (!geometry) return null;
  try {
    const polygon = JSON.parse(geoJson.writeGeometry(geometry)) as unknown;
    return isValidPolygon(polygon) ? polygon : null;
  } catch {
    return null;
  }
};

// skipcq: JS-D1001
const winterAreaStyle = (feature: Feature<Geometry>, selected: boolean): Style[] => {
  const color = normalizeHex(feature.get('color'), '#38bdf8');
  const label = String(feature.get('label') ?? '');
  const halo = new Stroke({ color: 'rgba(255,255,255,0.9)', width: selected ? 6.5 : 4.5 });
  const outline = new Stroke({
    color: selected ? '#0f172a' : color,
    width: selected ? 4 : 2.5,
  });
  const fill = new Fill({ color: hexToRgba(color, selected ? 0.62 : 0.48) });
  const text = new Text({
    text: label,
    font: '700 12.5px system-ui, sans-serif',
    fill: new Fill({ color: '#111827' }),
    stroke: new Stroke({ color: '#ffffff', width: 4 }),
    overflow: true,
  });
  return [
    new Style({ stroke: halo }),
    new Style({ stroke: outline, fill, text }),
  ];
};

export interface AreaLayerProps {
  map: OLMap;
  doc: WinterForecastDoc;
  activeWindowId: string | null;
  selectedAreaId: string | null;
  tool: WinterTool;
  onSelectArea: (id: string | null) => void;
  onAreaDrawn: (polygon: Polygon) => void;
  onAreaModified: (id: string, polygon: Polygon) => void;
  /** Called with the reason when a drawn shape is refused; the shape is not committed. */
  onDrawRejected?: (reason: string) => void;
}

// skipcq: JS-D1001
// @codescene(disable:"Complex Method", disable:"Bumpy Road Ahead", disable:"Large Method", disable:"Overall Code Complexity")
export const AreaLayer: React.FC<AreaLayerProps> = ({
  map,
  doc,
  activeWindowId,
  selectedAreaId,
  tool,
  onSelectArea,
  onAreaDrawn,
  onAreaModified,
  onDrawRejected,
}) => {
  const source = useMemo(() => new VectorSource<Feature<Geometry>>(), []);
  const selectedRef = useRef(selectedAreaId);
  const onAreaDrawnRef = useRef(onAreaDrawn);
  const onAreaModifiedRef = useRef(onAreaModified);
  const onDrawRejectedRef = useRef(onDrawRejected);

  useEffect(() => {
    onDrawRejectedRef.current = onDrawRejected;
  }, [onDrawRejected]);

  useEffect(() => {
    selectedRef.current = selectedAreaId;
    source.changed();
  }, [selectedAreaId, source]);

  useEffect(() => {
    onAreaDrawnRef.current = onAreaDrawn;
  }, [onAreaDrawn]);

  useEffect(() => {
    onAreaModifiedRef.current = onAreaModified;
  }, [onAreaModified]);

  useEffect(() => {
    const layer = new VectorLayer({
      source,
      zIndex: AREA_LAYER_Z_INDEX,
      style: (feature) => winterAreaStyle(feature as Feature<Geometry>, feature.getId() === selectedRef.current),
      properties: { winterAreas: true },
    });
    map.addLayer(layer);
    return () => {
      map.removeLayer(layer);
    };
  }, [map, source]);

  useEffect(() => {
    const desiredIds = new Set<string>();
    // Bottom layers draw first so top layers sit above them, matching the layer list.
    const orderedLayers = [...doc.layers].reverse();
    for (const layer of orderedLayers) {
      if (!layer.visible) continue;
      for (const area of doc.areas) {
        if (area.layerId !== layer.id) continue;
        if (area.windowId !== null && area.windowId !== activeWindowId) continue;
        let geometry: Geometry | null = null;
        try {
          geometry = geoJson.readGeometry(area.geometry) as Geometry;
        } catch {
          geometry = null;
        }
        if (!geometry) continue;
        desiredIds.add(area.id);
        const category = findCategory(layer, area.categoryId);
        const existing = source.getFeatureById(area.id) as Feature<Geometry> | undefined;
        const feature = existing ?? new Feature({ geometry });
        if (!existing) {
          feature.setId(area.id);
          source.addFeature(feature);
        }
        feature.setGeometry(geometry);
        feature.set('layerId', layer.id);
        feature.set('color', normalizeHex(category?.color, '#94a3b8'));
        feature.set('label', category ? category.label : layer.name);
      }
    }
    for (const feature of source.getFeatures()) {
      if (!desiredIds.has(String(feature.getId()))) source.removeFeature(feature);
    }
  }, [activeWindowId, doc.areas, doc.layers, source]);

  // Clicking picks the topmost winter area, or clears selection on empty map.
  useEffect(() => {
    if (tool !== 'select') return undefined;
    // skipcq: JS-D1001
    const handler = (event: { pixel: number[] }): void => {
      const hit = map.forEachFeatureAtPixel(event.pixel, (feature) => feature, {
        layerFilter: (layer) => layer.get('winterAreas') === true,
      });
      onSelectArea(hit ? String(hit.getId()) : null);
    };
    map.on('singleclick', handler);
    return () => {
      map.un('singleclick', handler);
    };
  }, [map, tool, onSelectArea]);

  // Draw interaction for new polygons; callbacks live in refs so document edits never restart a sketch.
  useEffect(() => {
    if (tool !== 'draw') return undefined;
    const draw = new Draw({ source: new VectorSource(), type: 'Polygon' });
    const snap = new Snap({ source });
    // skipcq: JS-D1001
    const handleDrawEnd = (event: DrawEvent): void => {
      const feature = event.feature as Feature<Geometry>;
      // Ring coordinates are in map units; the size check depends on the current zoom.
      const ring = (feature.getGeometry() as OLPolygon | undefined)?.getCoordinates()[0];
      const reason = ring ? checkDrawnRing(ring, map.getView().getResolution() || 1) : null;
      if (reason) {
        onDrawRejectedRef.current?.(reason);
        return;
      }
      const polygon = featureToPolygon(feature);
      if (polygon) onAreaDrawnRef.current(polygon);
    };
    // skipcq: JS-D1001
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (event.key === 'Escape') draw.abortDrawing();
      if (event.key === 'Backspace') draw.removeLastPoint();
    };
    draw.on('drawend', handleDrawEnd);
    map.addInteraction(draw);
    map.addInteraction(snap);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      removeDrawInteraction(map, draw);
      map.removeInteraction(snap);
    };
  }, [map, source, tool]);

  // Drag vertices of the selected area only.
  useEffect(() => {
    if (tool !== 'select' || !selectedAreaId) return undefined;
    const feature = source.getFeatureById(selectedAreaId);
    if (!feature) return undefined;
    const modify = new Modify({ features: new Collection([feature as Feature<Geometry>]) });
    modify.set(WINTER_VERTEX_HANDLE_KEY, true);
    const snap = new Snap({ source });
    // Geometry before the drag, restored when the edited ring is refused.
    let geometryBeforeDrag: Geometry | null = null;
    modify.on('modifystart', () => {
      geometryBeforeDrag = (feature as Feature<Geometry>).getGeometry()?.clone() ?? null;
    });
    modify.on('modifyend', () => {
      const edited = feature as Feature<Geometry>;
      const reason = editRejection(edited.getGeometry(), map.getView().getResolution() || 1);
      if (reason) {
        if (geometryBeforeDrag) edited.setGeometry(geometryBeforeDrag);
        onDrawRejectedRef.current?.(reason);
        return;
      }
      const polygon = featureToPolygon(edited);
      if (polygon) onAreaModifiedRef.current(selectedAreaId, polygon);
    });
    map.addInteraction(modify);
    map.addInteraction(snap);
    return () => {
      map.removeInteraction(modify);
      map.removeInteraction(snap);
    };
  }, [map, selectedAreaId, source, tool]);

  return null;
};

export default AreaLayer;
