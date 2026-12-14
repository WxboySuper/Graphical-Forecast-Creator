/**
 * Winter map: the OpenLayers map on the same OpenFreeMap basemap as Mesoscale,
 * with the drawn shapes for one time window. Shapes are mirrored from the
 * forecast; drawing, vertex edits and selection report back through callbacks,
 * so the forecast stays the single source of truth. A read-only map (the compare
 * pane) draws the same shapes without interactions.
 */
import React, { useEffect, useRef, useState } from 'react';
import 'ol/ol.css';
import OLMap from 'ol/Map';
import View from 'ol/View';
import Feature from 'ol/Feature';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import Collection from 'ol/Collection';
import Zoom from 'ol/control/Zoom';
import Draw, { type DrawEvent } from 'ol/interaction/Draw';
import Modify from 'ol/interaction/Modify';
import Snap from 'ol/interaction/Snap';
import OLPolygon from 'ol/geom/Polygon';
import { fromLonLat } from 'ol/proj';
import { Fill, Stroke, Style } from 'ol/style';
import type { Geometry } from 'ol/geom';
import type { Polygon } from 'geojson';
import { getOpenFreeMapStyleSet } from '../../lib/openFreeMap';
import { loadOpenFreeMapLayerGroups } from '../Map/openLayersMapStyles';
import { removeDrawInteraction } from '../Map/openLayersForecastUtilityHelpers';
import { findShapeCategory, visibleShapesForWindow, type WinterForecast, type WinterShape } from './winterModel';

const CONUS_CENTER: [number, number] = [-96, 38.5];
const DEFAULT_ZOOM = 4;
const BASEMAP_Z_INDEX = -10;
const REFERENCE_Z_INDEX = 500;
const SHAPE_LAYER_Z_INDEX = 1000;
const FORM_FIELD_SELECTOR = 'input, textarea, select, [contenteditable="true"]';

export interface WinterDrawTarget {
  layerId: string;
  categoryId: string;
}

export interface WinterMapProps {
  forecast: WinterForecast;
  windowId: string | null;
  /** Accessible name for the map region. */
  label: string;
  /** Read-only maps (the compare pane) show shapes and take no pointer or keyboard edits. */
  interactive: boolean;
  tool: 'select' | 'draw';
  selectedShapeId: string | null;
  drawTarget: WinterDrawTarget | null;
  onDrawn?: (polygon: Polygon) => void;
  onModified?: (shapeId: string, polygon: Polygon) => void;
  onSelectShape?: (shapeId: string | null) => void;
  onMapReady?: (map: OLMap | null) => void;
  children?: React.ReactNode;
}

/** Hex colour to rgba with the given alpha, for fills. */
const withAlpha = (hex: string, alpha: number): string => {
  const value = hex.replace('#', '');
  const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

/** Probabilistic bands are shaded by their midpoint so higher chances read darker. */
const shapeAlpha = (forecast: WinterForecast, shape: WinterShape): number => {
  const found = findShapeCategory(forecast, shape);
  if (!found || found.layer.type !== 'probabilistic') return 0.5;
  const { min, max } = found.category;
  const mid = min === null && max === null ? 50 : ((min ?? 0) + (max ?? 100)) / 2;
  return 0.25 + 0.5 * (mid / 100);
};

const toGeometry = (polygon: Polygon): OLPolygon =>
  new OLPolygon(polygon.coordinates.map((ring) => ring.map((c) => fromLonLat(c)))).clone();

const toPolygon = (feature: Feature<Geometry>): Polygon | null => {
  const geometry = feature.getGeometry();
  if (!(geometry instanceof OLPolygon)) return null;
  const lonLat = geometry.clone().transform('EPSG:3857', 'EPSG:4326') as OLPolygon;
  return { type: 'Polygon', coordinates: lonLat.getCoordinates() as number[][][] };
};

/**
 * Enter closes the sketch, Escape cancels it and Backspace removes its last point,
 * unless the user is typing.
 */
const drawKeyHandler = (draw: Draw) => (event: KeyboardEvent): void => {
  if ((event.target as HTMLElement | null)?.closest?.(FORM_FIELD_SELECTOR)) return;
  if (event.key === 'Enter') draw.finishDrawing();
  if (event.key === 'Escape') draw.abortDrawing();
  if (event.key === 'Backspace') draw.removeLastPoint();
};

/** Creates the map once, with the OpenFreeMap basemap loaded beneath the shapes. */
const useWinterMap = (target: HTMLDivElement | null, label: string): OLMap | null => {
  const [map, setMap] = useState<OLMap | null>(null);
  useEffect(() => {
    if (!target) return undefined;
    const created = new OLMap({
      target,
      layers: [],
      view: new View({ center: fromLonLat(CONUS_CENTER), zoom: DEFAULT_ZOOM, minZoom: 3, maxZoom: 9 }),
      controls: [new Zoom()],
    });
    created.getTargetElement()?.setAttribute('aria-label', label);
    setMap(created);
    let cancelled = false;
    void getOpenFreeMapStyleSet('osm')
      .then((styles) => loadOpenFreeMapLayerGroups(styles))
      .then(({ baseGroup, referenceGroup }) => {
        if (cancelled) return;
        baseGroup.setZIndex(BASEMAP_Z_INDEX);
        referenceGroup.setZIndex(REFERENCE_Z_INDEX);
        created.addLayer(baseGroup);
        created.addLayer(referenceGroup);
      })
      .catch((error: unknown) => console.warn('Winter basemap unavailable', error));
    created.updateSize();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => created.updateSize());
    observer?.observe(target);
    return () => {
      cancelled = true;
      observer?.disconnect();
      created.setTarget(undefined);
      setMap(null);
    };
    // The map is created once per target; the label is applied at creation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  return map;
};

/** Mirrors the visible shapes of one window into a vector layer. */
const useShapeLayer = (
  map: OLMap | null,
  forecast: WinterForecast,
  windowId: string | null,
  selectedShapeId: string | null,
): VectorSource<Feature<Geometry>> | null => {
  const [source, setSource] = useState<VectorSource<Feature<Geometry>> | null>(null);
  const selectedRef = useRef(selectedShapeId);
  selectedRef.current = selectedShapeId;

  useEffect(() => {
    if (!map) return undefined;
    const created = new VectorSource<Feature<Geometry>>();
    const layer = new VectorLayer({
      source: created,
      zIndex: SHAPE_LAYER_Z_INDEX,
      properties: { winterShapes: true },
      style: (feature) => {
        const color = String(feature.get('color') ?? '#2563eb');
        const alpha = Number(feature.get('alpha') ?? 0.5);
        const selected = feature.getId() === selectedRef.current;
        return new Style({
          fill: new Fill({ color: withAlpha(color, alpha) }),
          stroke: new Stroke({ color: selected ? '#1d4ed8' : color, width: selected ? 3 : 2 }),
        });
      },
    });
    map.addLayer(layer);
    setSource(created);
    return () => {
      map.removeLayer(layer);
      setSource(null);
    };
  }, [map]);

  useEffect(() => {
    if (!source) return;
    source.clear(true);
    source.addFeatures(
      visibleShapesForWindow(forecast, windowId).flatMap((shape) => {
        const found = findShapeCategory(forecast, shape);
        if (!found) return [];
        const feature = new Feature({ geometry: toGeometry(shape.polygon) });
        feature.setId(shape.id);
        feature.set('color', found.category.color);
        feature.set('alpha', shapeAlpha(forecast, shape));
        return [feature];
      }),
    );
  }, [source, forecast, windowId]);

  useEffect(() => {
    source?.changed();
  }, [source, selectedShapeId]);

  return source;
};

/** Draws a new polygon with the selected category, snapping to existing shapes. */
const useDrawTool = (
  map: OLMap | null,
  source: VectorSource<Feature<Geometry>> | null,
  active: boolean,
  onDrawn: ((polygon: Polygon) => void) | undefined,
): void => {
  useEffect(() => {
    if (!map || !source || !active) return undefined;
    const draw = new Draw({ source: new VectorSource(), type: 'Polygon' });
    const snap = new Snap({ source });
    draw.on('drawend', (event: DrawEvent) => {
      const polygon = toPolygon(event.feature as Feature<Geometry>);
      if (polygon) onDrawn?.(polygon);
    });
    const onKeyDown = drawKeyHandler(draw);
    map.addInteraction(draw);
    map.addInteraction(snap);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      removeDrawInteraction(map, draw);
      map.removeInteraction(snap);
    };
  }, [map, source, active, onDrawn]);
};

/** Lets the forecaster drag the vertices of the selected shape only. */
const useModifySelected = (
  map: OLMap | null,
  source: VectorSource<Feature<Geometry>> | null,
  active: boolean,
  selectedShapeId: string | null,
  onModified: ((shapeId: string, polygon: Polygon) => void) | undefined,
  forecast: WinterForecast,
): void => {
  useEffect(() => {
    const selected = active && selectedShapeId && source ? source.getFeatureById(selectedShapeId) : null;
    if (!map || !selected || !selectedShapeId) return undefined;
    const modify = new Modify({ features: new Collection([selected as Feature<Geometry>]) });
    const snap = source ? new Snap({ source }) : null;
    modify.on('modifyend', () => {
      const polygon = toPolygon(selected as Feature<Geometry>);
      if (polygon) onModified?.(selectedShapeId, polygon);
    });
    map.addInteraction(modify);
    if (snap) map.addInteraction(snap);
    return () => {
      map.removeInteraction(modify);
      if (snap) map.removeInteraction(snap);
    };
  }, [map, source, active, selectedShapeId, onModified, forecast]);
};

/** A click picks the topmost shape under the pointer; a click on empty map clears the selection. */
const useSelectOnClick = (
  map: OLMap | null,
  active: boolean,
  onSelectShape: ((shapeId: string | null) => void) | undefined,
): void => {
  useEffect(() => {
    if (!map || !active) return undefined;
    const handler = (event: { pixel: number[] }): void => {
      const hit = map.forEachFeatureAtPixel(event.pixel, (feature) => feature, {
        layerFilter: (layer) => layer.get('winterShapes') === true,
      });
      onSelectShape?.(hit ? String(hit.getId()) : null);
    };
    map.on('singleclick', handler);
    return () => {
      map.un('singleclick', handler);
    };
  }, [map, active, onSelectShape]);
};

export const WinterMap: React.FC<WinterMapProps> = ({
  forecast,
  windowId,
  label,
  interactive,
  tool,
  selectedShapeId,
  drawTarget,
  onDrawn,
  onModified,
  onSelectShape,
  onMapReady,
  children,
}) => {
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const map = useWinterMap(target, label);
  const source = useShapeLayer(map, forecast, windowId, selectedShapeId);
  const drawing = interactive && tool === 'draw' && drawTarget !== null;
  const selecting = interactive && tool === 'select';

  useDrawTool(map, source, drawing, onDrawn);
  useModifySelected(map, source, selecting, selectedShapeId, onModified, forecast);
  useSelectOnClick(map, selecting, onSelectShape);

  useEffect(() => {
    onMapReady?.(map);
    return () => onMapReady?.(null);
  }, [map, onMapReady]);

  return (
    <div className="winter-map" data-testid="winter-map" data-interactive={interactive ? 'true' : 'false'}>
      <div ref={setTarget} className="winter-map__target" />
      {children}
    </div>
  );
};

export default WinterMap;
