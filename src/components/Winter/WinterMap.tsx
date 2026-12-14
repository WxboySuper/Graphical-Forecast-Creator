/**
 * OpenLayers map surface for the Winter workspace: renders visible snow and ice
 * layers in z-order, supports polygon draw/select/vertex-modify, shows a
 * dynamic custom-category legend, and exposes a canvas capture helper for image export.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import 'ol/ol.css';
import OLMap from 'ol/Map';
import View from 'ol/View';
import Feature from 'ol/Feature';
import TileLayer from 'ol/layer/Tile';
import VectorLayer from 'ol/layer/Vector';
import OSM from 'ol/source/OSM';
import VectorSource from 'ol/source/Vector';
import Collection from 'ol/Collection';
import Draw, { type DrawEvent } from 'ol/interaction/Draw';
import Modify from 'ol/interaction/Modify';
import Snap from 'ol/interaction/Snap';
import { fromLonLat } from 'ol/proj';
import { Fill, Stroke, Style } from 'ol/style';
import type { Geometry } from 'ol/geom';
import type { Polygon } from 'geojson';
import {
  Hand,
  KeyRound,
  PanelLeftClose,
  PanelLeftOpen,
  Pentagon,
  Redo2,
  Trash2,
  Undo2,
} from 'lucide-react';
import { getOpenFreeMapStyleSet } from '../../lib/openFreeMap';
import { loadOpenFreeMapLayerGroups } from '../Map/openLayersMapStyles';
import { removeDrawInteraction } from '../Map/openLayersForecastUtilityHelpers';
import { featureToPolygon, polygonToGeometry } from '../Mesoscale/areas/areaModel';
import { isDegenerate } from '../Mesoscale/areas/areaShapes';
import UnofficialBadge from '../Map/UnofficialBadge';
import type {
  WinterCategory,
  WinterLayer,
  WinterMapTool,
  WinterUnits,
  WinterWindow,
} from './winterTypes';
import { getWinterUnitSuffix } from './winterPersistence';

const WINTER_DEFAULT_CENTER = fromLonLat([-85.5, 40.5]);
const WINTER_DEFAULT_ZOOM = 4.4;
const BASEMAP_Z_INDEX = -10;
const WINTER_VECTOR_Z_INDEX = 200;
const REFERENCE_Z_INDEX = 500;
const FORM_FIELD_SELECTOR = 'input, textarea, select, [contenteditable="true"]';

const hexToRgba = (hex: string, alpha: number): string => {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(37, 99, 235, ${alpha})`;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return `rgba(37, 99, 235, ${alpha})`;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

export interface WinterMapProps {
  activeWindow: WinterWindow | null;
  activeLayer: WinterLayer | null;
  units: WinterUnits;
  tool: WinterMapTool;
  selectedPolygonId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  railOpen: boolean;
  onToggleRail: () => void;
  onToolChange: (tool: WinterMapTool) => void;
  onSelectPolygon: (id: string | null, layerId?: string) => void;
  onDrawPolygon: (geometry: Polygon) => void;
  onModifyPolygon: (polygonId: string, geometry: Polygon) => void;
  onDeleteSelected: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onRegisterMapCapture?: (captureFn: (() => HTMLCanvasElement | null) | null) => void;
}

const buildPolygonStyle = (feature: Feature<Geometry>, selectedId: string | null): Style => {
  const color = (feature.get('fillColor') as string) || '#2563eb';
  const isActiveLayer = Boolean(feature.get('isActiveLayer'));
  const isSelected = feature.getId() === selectedId;
  return new Style({
    fill: new Fill({
      color: hexToRgba(color, isActiveLayer ? 0.48 : 0.25),
    }),
    stroke: new Stroke({
      color: isSelected ? '#0f172a' : color,
      width: isSelected ? 3 : 2,
      lineDash: isSelected ? [6, 4] : undefined,
    }),
  });
};

export const addWinterBasemap = async (map: OLMap, isCancelled: () => boolean): Promise<void> => {
  try {
    const { baseGroup, referenceGroup } = await loadOpenFreeMapLayerGroups(await getOpenFreeMapStyleSet('osm'));
    if (isCancelled()) return;
    baseGroup.setZIndex(BASEMAP_Z_INDEX);
    referenceGroup.setZIndex(REFERENCE_Z_INDEX);
    map.addLayer(baseGroup);
    map.addLayer(referenceGroup);
  } catch {
    if (isCancelled()) return;
    const fallback = new TileLayer({
      source: new OSM({ crossOrigin: 'anonymous' }),
      zIndex: BASEMAP_Z_INDEX,
    });
    map.addLayer(fallback);
  }
};

const renderFeaturesToSource = (
  source: VectorSource<Feature<Geometry>>,
  activeWindow: WinterWindow | null,
  activeLayer: WinterLayer | null,
): void => {
  source.clear(true);
  if (!activeWindow) return;

  // Render bottom-to-top so index 0 sits topmost.
  const orderedLayers = [...activeWindow.layers].reverse().filter((layer) => layer.visible);
  const features: Feature<Geometry>[] = [];

  for (const layer of orderedLayers) {
    const categoryById = new Map<string, WinterCategory>(
      layer.categories.map((cat) => [cat.id, cat]),
    );
    const isActiveLayer = layer.id === activeLayer?.id;

    for (const poly of layer.polygons) {
      const cat = categoryById.get(poly.categoryId);
      if (!cat) continue;
      const geom = polygonToGeometry(poly.geometry);
      if (!geom) continue;
      const feature = new Feature({
        geometry: geom,
        layerId: layer.id,
        categoryId: cat.id,
        fillColor: cat.color,
        isActiveLayer,
      });
      feature.setId(poly.id);
      features.push(feature);
    }
  }
  source.addFeatures(features);
};

export const WinterMap: React.FC<WinterMapProps> = ({
  activeWindow,
  activeLayer,
  units,
  tool,
  selectedPolygonId,
  canUndo,
  canRedo,
  railOpen,
  onToggleRail,
  onToolChange,
  onSelectPolygon,
  onDrawPolygon,
  onModifyPolygon,
  onDeleteSelected,
  onUndo,
  onRedo,
  onRegisterMapCapture,
}) => {
  const targetRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<OLMap | null>(null);
  const source = useMemo(() => new VectorSource<Feature<Geometry>>(), []);
  const selectedRef = useRef(selectedPolygonId);
  selectedRef.current = selectedPolygonId;

  const onSelectRef = useRef(onSelectPolygon);
  onSelectRef.current = onSelectPolygon;
  const onDrawRef = useRef(onDrawPolygon);
  onDrawRef.current = onDrawPolygon;
  const onModifyRef = useRef(onModifyPolygon);
  onModifyRef.current = onModifyPolygon;

  const [readyMap, setReadyMap] = useState<OLMap | null>(null);
  const [mobileKeyOpen, setMobileKeyOpen] = useState(false);

  // Create OpenLayers map once on mount
  useEffect(() => {
    if (!targetRef.current) return undefined;
    const vectorLayer = new VectorLayer({
      source,
      zIndex: WINTER_VECTOR_Z_INDEX,
      style: (feature) => buildPolygonStyle(feature as Feature<Geometry>, selectedRef.current),
      properties: { winterPolygons: true },
    });

    const map = new OLMap({
      target: targetRef.current,
      layers: [vectorLayer],
      view: new View({
        center: WINTER_DEFAULT_CENTER,
        zoom: WINTER_DEFAULT_ZOOM,
        minZoom: 3,
        maxZoom: 10,
      }),
      controls: [],
    });

    mapRef.current = map;
    setReadyMap(map);

    let cancelled = false;
    void addWinterBasemap(map, () => cancelled);
    map.updateSize();

    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => map.updateSize());
    observer?.observe(targetRef.current);

    return () => {
      cancelled = true;
      observer?.disconnect();
      map.setTarget(undefined);
      mapRef.current = null;
      setReadyMap(null);
    };
  }, [source]);

  // Register canvas capture callback for image export
  useEffect(() => {
    if (!onRegisterMapCapture) return undefined;
    onRegisterMapCapture(() => {
      const map = mapRef.current;
      const el = targetRef.current;
      if (!map || !el) return null;
      map.renderSync();
      const size = map.getSize();
      if (!size) return null;
      const exportCanvas = document.createElement('canvas');
      exportCanvas.width = size[0];
      exportCanvas.height = size[1];
      const ctx = exportCanvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#dce8f5';
      ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);

      const canvases = el.querySelectorAll('.ol-layer canvas');
      canvases.forEach((canvasEl) => {
        const c = canvasEl as HTMLCanvasElement;
        if (c.width === 0 || c.height === 0) return;
        const opacity = c.parentElement?.style.opacity;
        ctx.globalAlpha = opacity ? Number(opacity) : 1;
        const transform = c.style.transform;
        const match = transform.match(/^matrix\(([^)]+)\)$/);
        if (match) {
          const matrix = match[1].split(',').map(Number);
          ctx.setTransform(matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5]);
        } else {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
        }
        try {
          ctx.drawImage(c, 0, 0);
        } catch {
          // Ignore any tainted basemap tile layer
        }
      });
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      return exportCanvas;
    });
    return () => onRegisterMapCapture(null);
  }, [onRegisterMapCapture, readyMap]);

  // Sync window layers -> OpenLayers VectorSource
  useEffect(() => {
    renderFeaturesToSource(source, activeWindow, activeLayer);
  }, [source, activeWindow, activeLayer]);

  // Re-style on selection change
  useEffect(() => {
    source.changed();
  }, [selectedPolygonId, source]);

  // Select on click
  useEffect(() => {
    if (!readyMap || tool !== 'select') return undefined;
    const handler = (event: { pixel: number[] }): void => {
      const hit = readyMap.forEachFeatureAtPixel(
        event.pixel,
        (feature) => feature,
        { layerFilter: (layer) => layer.get('winterPolygons') === true },
      );
      if (hit) {
        onSelectRef.current(String(hit.getId()), hit.get('layerId') as string | undefined);
      } else {
        onSelectRef.current(null);
      }
    };
    readyMap.on('singleclick', handler);
    return () => { readyMap.un('singleclick', handler); };
  }, [readyMap, tool]);

  // Draw polygon interaction
  useEffect(() => {
    if (!readyMap || tool !== 'draw') return undefined;
    const draw = new Draw({ source: new VectorSource(), type: 'Polygon' });
    const snap = new Snap({ source });

    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.target as HTMLElement | null)?.closest?.(FORM_FIELD_SELECTOR)) return;
      if (event.key === 'Escape') {
        draw.abortDrawing();
        onToolChange('select');
      }
      if (event.key === 'Backspace') {
        draw.removeLastPoint();
      }
    };

    draw.on('drawend', (event: DrawEvent) => {
      const geometry = event.feature.getGeometry();
      if (!geometry || isDegenerate(geometry)) return;
      const polygon = featureToPolygon(event.feature as Feature<Geometry>);
      if (polygon) onDrawRef.current(polygon);
    });

    readyMap.addInteraction(draw);
    readyMap.addInteraction(snap);
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      removeDrawInteraction(readyMap, draw);
      readyMap.removeInteraction(snap);
    };
  }, [readyMap, source, tool, onToolChange]);

  // Modify vertices of selected polygon
  useEffect(() => {
    if (!readyMap || tool !== 'select' || !selectedPolygonId) return undefined;
    const selected = source.getFeatureById(selectedPolygonId);
    if (!selected) return undefined;
    const modify = new Modify({ features: new Collection([selected]) });
    const snap = new Snap({ source });

    modify.on('modifyend', () => {
      const polygon = featureToPolygon(selected);
      if (polygon) onModifyRef.current(selectedPolygonId, polygon);
    });

    readyMap.addInteraction(modify);
    readyMap.addInteraction(snap);
    return () => {
      readyMap.removeInteraction(modify);
      readyMap.removeInteraction(snap);
    };
  }, [readyMap, source, tool, selectedPolygonId, activeWindow]);

  const adjustZoom = (delta: number): void => {
    const view = mapRef.current?.getView();
    if (!view) return;
    const current = view.getZoom() ?? WINTER_DEFAULT_ZOOM;
    view.animate({ zoom: current + delta, duration: 160 });
  };

  const activeCategory = activeLayer?.categories.find((c) => c.id === activeLayer.activeCategoryId) ?? null;
  const unitSuffix = getWinterUnitSuffix(activeLayer, units);

  return (
    <div className="winter-map-host">
      <div
        ref={targetRef}
        className="winter-map"
        data-testid="winter-map"
        role="application"
        aria-label="Winter forecast map"
      />

      {/* Top-left rail toggle */}
      <button
        type="button"
        className="winter-rail-toggle"
        aria-expanded={railOpen}
        aria-controls="winter-rail"
        onClick={onToggleRail}
      >
        {railOpen ? <PanelLeftClose aria-hidden="true" /> : <PanelLeftOpen aria-hidden="true" />}
        <span>{railOpen ? 'Hide tools' : 'Tools'}</span>
      </button>

      {/* Top-right active window context */}
      {activeWindow ? (
        <div className="winter-active-pill" title={`${activeWindow.name} (${activeWindow.span})`}>
          <span className="winter-active-pill__kind">{activeWindow.kind}</span>
          <span className="winter-active-pill__name">{activeWindow.name}</span>
          <span className="winter-active-pill__span">{activeWindow.span}</span>
        </div>
      ) : null}

      {/* Top-center floating draw toolbar (matches Mesoscale AreaToolbar) */}
      <div className="winter-toolbar" role="toolbar" aria-label="Winter polygon tools">
        <button
          type="button"
          className="winter-tool"
          aria-label="Select and edit polygons"
          title="Select and edit vertices"
          aria-pressed={tool === 'select'}
          onClick={() => onToolChange('select')}
        >
          <Hand aria-hidden="true" />
        </button>
        <button
          type="button"
          className="winter-tool"
          aria-label="Draw polygon"
          title={activeCategory ? `Draw ${activeCategory.label} polygon` : 'Draw polygon'}
          aria-pressed={tool === 'draw'}
          disabled={!activeLayer || !activeCategory}
          onClick={() => onToolChange('draw')}
        >
          <Pentagon aria-hidden="true" />
        </button>
        <span className="winter-toolbar__divider" aria-hidden="true" />
        <button
          type="button"
          className="winter-tool"
          aria-label="Undo"
          title="Undo"
          disabled={!canUndo}
          onClick={onUndo}
        >
          <Undo2 aria-hidden="true" />
        </button>
        <button
          type="button"
          className="winter-tool"
          aria-label="Redo"
          title="Redo"
          disabled={!canRedo}
          onClick={onRedo}
        >
          <Redo2 aria-hidden="true" />
        </button>
        <button
          type="button"
          className="winter-tool"
          aria-label="Delete selected polygon"
          title="Delete selected polygon"
          disabled={!selectedPolygonId}
          onClick={onDeleteSelected}
        >
          <Trash2 aria-hidden="true" />
        </button>
        <button
          type="button"
          className="winter-tool winter-tool--key-toggle"
          aria-label="Toggle map legend"
          aria-pressed={mobileKeyOpen}
          onClick={() => setMobileKeyOpen((prev) => !prev)}
        >
          <KeyRound aria-hidden="true" />
        </button>
      </div>

      {/* Zoom controls (matches GFC map zoom) */}
      <div className="winter-zoom" role="group" aria-label="Map zoom">
        <button type="button" aria-label="Zoom in" onClick={() => adjustZoom(0.8)}>+</button>
        <button type="button" aria-label="Zoom out" onClick={() => adjustZoom(-0.8)}>−</button>
      </div>

      {/* Dynamic custom-category legend (matches GFC Map Legend) */}
      {activeLayer ? (
        <aside
          className={`winter-legend${mobileKeyOpen ? ' is-mobile-open' : ''}`}
          aria-label="Winter layer legend"
        >
          <div className="winter-legend__head">
            <h4>{activeLayer.name}</h4>
            <span>{activeLayer.type} · {activeLayer.mode}</span>
          </div>
          <div className="winter-legend__items" role="list">
            {activeLayer.categories.map((cat) => (
              <div key={cat.id} className="winter-legend__item" role="listitem">
                <span
                  className="winter-legend__swatch"
                  style={{ backgroundColor: cat.color }}
                  aria-hidden="true"
                />
                <span className="winter-legend__label">{cat.label}</span>
                <span className="winter-legend__range">
                  {cat.min || '–'}–{cat.max || '–'} {unitSuffix}
                </span>
              </div>
            ))}
          </div>
        </aside>
      ) : null}

      <UnofficialBadge />
    </div>
  );
};
