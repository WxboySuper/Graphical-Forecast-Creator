/**
 * Winter map: the shared OpenLayers map stack (OpenFreeMap basemap) plus one
 * vector layer of the active window's visible snow and ice areas. Drawing,
 * selecting, and vertex modification flow back through callbacks so the local
 * forecast document stays the single source of truth.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import OLMap from 'ol/Map';
import View from 'ol/View';
import Feature from 'ol/Feature';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import Collection from 'ol/Collection';
import Draw, { type DrawEvent } from 'ol/interaction/Draw';
import Modify from 'ol/interaction/Modify';
import Snap from 'ol/interaction/Snap';
import { type Geometry } from 'ol/geom';
import { fromLonLat, transformExtent } from 'ol/proj';
import GeoJSON from 'ol/format/GeoJSON';
import { Fill, Stroke, Style, Text } from 'ol/style';
import type { Polygon } from 'geojson';
import { getOpenFreeMapStyleSet } from '../../../lib/openFreeMap';
import { loadOpenFreeMapLayerGroups } from '../../Map/openLayersMapStyles';
import { removeDrawInteraction } from '../../Map/openLayersForecastUtilityHelpers';
import {
  findCategory,
  hexToRgba,
  isValidPolygon,
  normalizeHex,
  WINTER_DOMAIN,
} from './winterModel';
import type { WinterForecastDoc, WinterTool } from './winterTypes';

const WINTER_CENTER = fromLonLat([
  (WINTER_DOMAIN.west + WINTER_DOMAIN.east) / 2,
  (WINTER_DOMAIN.south + WINTER_DOMAIN.north) / 2,
]);
const WINTER_BOUNDS: [number, number, number, number] = [
  WINTER_DOMAIN.west,
  WINTER_DOMAIN.south,
  WINTER_DOMAIN.east,
  WINTER_DOMAIN.north,
];
const WINTER_EXTENT_3857 = transformExtent(WINTER_BOUNDS, 'EPSG:4326', 'EPSG:3857');
const DEFAULT_ZOOM = 5;
const FIT_PADDING = [24, 24, 24, 24];
const BASEMAP_Z_INDEX = -10;
const REFERENCE_Z_INDEX = 500;
const AREA_LAYER_Z_INDEX = 1000;

const geoJson = new GeoJSON({ dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' });

// skipcq: JS-D1001
const featureToPolygon = (feature: Feature<Geometry>): Polygon | null => {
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
const addBasemap = async (map: OLMap, isCancelled: () => boolean): Promise<void> => {
  try {
    const { baseGroup, referenceGroup } = await loadOpenFreeMapLayerGroups(await getOpenFreeMapStyleSet('osm'));
    if (isCancelled()) return;
    baseGroup.setZIndex(BASEMAP_Z_INDEX);
    referenceGroup.setZIndex(REFERENCE_Z_INDEX);
    map.addLayer(baseGroup);
    map.addLayer(referenceGroup);
  } catch (error) {
    console.warn('Winter basemap unavailable', error);
  }
};

// skipcq: JS-D1001
const fitToWinterDomain = (map: OLMap): void => {
  map.getView().fit(transformExtent(WINTER_BOUNDS, 'EPSG:4326', 'EPSG:3857'), {
    padding: FIT_PADDING,
    size: map.getSize(),
    maxZoom: 6,
  });
};

/** A rectangle covering the middle half of the current map view, for keyboard/no-pointer drawing. */
export const centerBoxPolygon = (map: OLMap): Polygon | null => {
  const size = map.getSize();
  if (!size) return null;
  const [viewWest, viewSouth, viewEast, viewNorth] = transformExtent(map.getView().calculateExtent(size), 'EPSG:3857', 'EPSG:4326');
  const west = Math.max(WINTER_DOMAIN.west, Math.min(WINTER_DOMAIN.east, viewWest));
  const east = Math.max(WINTER_DOMAIN.west, Math.min(WINTER_DOMAIN.east, viewEast));
  const south = Math.max(WINTER_DOMAIN.south, Math.min(WINTER_DOMAIN.north, viewSouth));
  const north = Math.max(WINTER_DOMAIN.south, Math.min(WINTER_DOMAIN.north, viewNorth));
  if (east <= west || north <= south) return null;
  const dx = (east - west) / 4;
  const dy = (north - south) / 4;
  const [w, s, e, n] = [west + dx, south + dy, east - dx, north - dy];
  const ring: [number, number][] = [[w, s], [e, s], [e, n], [w, n], [w, s]];
  return { type: 'Polygon', coordinates: [ring] };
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

interface AreaLayerProps {
  map: OLMap;
  doc: WinterForecastDoc;
  activeWindowId: string | null;
  selectedAreaId: string | null;
  tool: WinterTool;
  onSelectArea: (id: string | null) => void;
  onAreaDrawn: (polygon: Polygon) => void;
  onAreaModified: (id: string, polygon: Polygon) => void;
}

// skipcq: JS-D1001
// @codescene(disable:"Complex Method", disable:"Bumpy Road Ahead")
// skipcq: JS-D1001
const AreaLayer: React.FC<AreaLayerProps> = ({
  map,
  doc,
  activeWindowId,
  selectedAreaId,
  tool,
  onSelectArea,
  onAreaDrawn,
  onAreaModified,
}) => {
  const source = useMemo(() => new VectorSource<Feature<Geometry>>(), []);
  const selectedRef = useRef(selectedAreaId);
  selectedRef.current = selectedAreaId;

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
    source.clear(true);
    if (!activeWindowId) return;
    const features: Array<Feature<Geometry>> = [];
    // Bottom layers draw first so top layers sit above them, matching the layer list.
    const orderedLayers = [...doc.layers].reverse();
    for (const layer of orderedLayers) {
      if (!layer.visible) continue;
      for (const area of doc.areas) {
        if (area.windowId !== activeWindowId || area.layerId !== layer.id) continue;
        let geometry: Geometry | null = null;
        try {
          geometry = geoJson.readGeometry(area.geometry) as Geometry;
        } catch {
          geometry = null;
        }
        if (!geometry) continue;
        const category = findCategory(layer, area.categoryId);
        const feature = new Feature({ geometry });
        feature.setId(area.id);
        feature.set('layerId', layer.id);
        feature.set('color', normalizeHex(category?.color, '#94a3b8'));
        feature.set('label', category ? category.label : layer.name);
        features.push(feature);
      }
    }
    source.addFeatures(features);
  }, [activeWindowId, doc.areas, doc.layers, source]);

  useEffect(() => {
    source.changed();
  }, [selectedAreaId, source]);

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

  // Draw interaction for new polygons.
  useEffect(() => {
    if (tool !== 'draw') return undefined;
    const draw = new Draw({ source: new VectorSource(), type: 'Polygon' });
    const snap = new Snap({ source });
    // skipcq: JS-D1001
    const handleDrawEnd = (event: DrawEvent): void => {
      const feature = event.feature as Feature<Geometry>;
      const polygon = featureToPolygon(feature);
      if (polygon) onAreaDrawn(polygon);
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
  }, [map, onAreaDrawn, source, tool]);

  // Drag vertices of the selected area only.
  useEffect(() => {
    if (tool !== 'select' || !selectedAreaId) return undefined;
    const feature = source.getFeatureById(selectedAreaId);
    if (!feature) return undefined;
    const modify = new Modify({ features: new Collection([feature as Feature<Geometry>]) });
    const snap = new Snap({ source });
    modify.on('modifyend', () => {
      const polygon = featureToPolygon(feature as Feature<Geometry>);
      if (polygon) onAreaModified(selectedAreaId, polygon);
    });
    map.addInteraction(modify);
    map.addInteraction(snap);
    return () => {
      map.removeInteraction(modify);
      map.removeInteraction(snap);
    };
  }, [doc.areas, doc.layers, map, onAreaModified, selectedAreaId, source, tool]);

  return null;
};

export interface WinterMapProps {
  doc: WinterForecastDoc;
  activeWindowId: string | null;
  selectedAreaId: string | null;
  tool: WinterTool;
  onSelectArea: (id: string | null) => void;
  onAreaDrawn: (polygon: Polygon) => void;
  onAreaModified: (id: string, polygon: Polygon) => void;
  onMapReady?: (map: OLMap | null) => void;
}

// skipcq: JS-D1001
export const WinterMap: React.FC<WinterMapProps> = (props) => {
  const { doc, activeWindowId, selectedAreaId, tool, onSelectArea, onAreaDrawn, onAreaModified, onMapReady } = props;
  const targetRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<OLMap | null>(null);
  const onMapReadyRef = useRef(onMapReady);
  onMapReadyRef.current = onMapReady;
  const [readyMap, setReadyMap] = useState<OLMap | null>(null);

  useEffect(() => {
    if (!targetRef.current) return undefined;
    const map = new OLMap({
      target: targetRef.current,
      layers: [],
      view: new View({ center: WINTER_CENTER, zoom: DEFAULT_ZOOM, minZoom: 4, maxZoom: 9, extent: WINTER_EXTENT_3857 }),
      controls: [],
    });
    mapRef.current = map;
    setReadyMap(map);
    onMapReadyRef.current?.(map);
    let cancelled = false;
    addBasemap(map, () => cancelled).catch((error) => console.warn('Winter basemap unavailable', error));
    map.updateSize();
    fitToWinterDomain(map);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => map.updateSize());
    observer?.observe(targetRef.current);
    return () => {
      cancelled = true;
      observer?.disconnect();
      map.setTarget();
      mapRef.current = null;
      setReadyMap(null);
      onMapReadyRef.current?.(null);
    };
  }, []);

  return (
    <>
      <div ref={targetRef} className="winter-map" data-testid="winter-map" role="application" aria-label="Winter forecast map" />
      {readyMap ? (
        <AreaLayer
          map={readyMap}
          doc={doc}
          activeWindowId={activeWindowId}
          selectedAreaId={selectedAreaId}
          tool={tool}
          onSelectArea={onSelectArea}
          onAreaDrawn={onAreaDrawn}
          onAreaModified={onAreaModified}
        />
      ) : null}
    </>
  );
};

export default WinterMap;
