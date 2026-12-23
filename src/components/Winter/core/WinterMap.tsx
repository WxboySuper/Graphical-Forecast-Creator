/**
 * Winter map: the shared OpenLayers map stack (OpenFreeMap basemap) plus the
 * vector area layer. Drawing, selecting, and vertex modification flow back
 * through callbacks so the local forecast document stays the single source of truth.
 */
import React, { useEffect, useRef, useState } from 'react';
import 'ol/ol.css';
import OLMap from 'ol/Map';
import View from 'ol/View';
import { fromLonLat, transformExtent } from 'ol/proj';
import type { Polygon } from 'geojson';
import { getOpenFreeMapStyleSet } from '../../../lib/openFreeMap';
import AccessibleMapViewport from '../../Map/AccessibleMapViewport';
import { createAccessibleMapConfig } from '../../Map/accessibleMapConfig';
import { loadOpenFreeMapLayerGroups } from '../../Map/openLayersMapStyles';
import { AreaLayer } from './WinterAreaLayer';
import { WINTER_DOMAIN } from './winterModel';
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

// skipcq: JS-D1001
const hasPositiveSize = (map: OLMap): boolean => {
  const size = map.getSize();
  if (!size) return false;
  return !(size[0] <= 0 || size[1] <= 0);
};

// skipcq: JS-D1001
const mountWinterMap = (target: HTMLDivElement, onReady: (map: OLMap | null) => void): (() => void) => {
  const map = new OLMap(
    createAccessibleMapConfig({
      target,
      layers: [],
      view: new View({ center: WINTER_CENTER, zoom: DEFAULT_ZOOM, minZoom: 4, maxZoom: 9, extent: WINTER_EXTENT_3857 }),
      zoomOnlyControls: true,
    }),
  );
  onReady(map);
  let cancelled = false;
  let fitted = false;
  // skipcq: JS-D1001
  const fitWhenSized = (): void => {
    map.updateSize();
    if (fitted || !hasPositiveSize(map)) return;
    fitted = true;
    fitToWinterDomain(map);
  };
  addBasemap(map, () => cancelled).catch((error) => console.warn('Winter basemap unavailable', error));
  fitWhenSized();
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fitWhenSized);
  observer?.observe(target);
  return () => {
    cancelled = true;
    observer?.disconnect();
    map.setTarget();
    onReady(null);
  };
};

export interface WinterMapProps {
  doc: WinterForecastDoc;
  activeWindowId: string | null;
  selectedAreaId: string | null;
  tool: WinterTool;
  onSelectArea: (id: string | null) => void;
  onAreaDrawn: (polygon: Polygon) => void;
  onAreaModified: (id: string, polygon: Polygon) => void;
  onDrawRejected?: (reason: string) => void;
  onMapReady?: (map: OLMap | null) => void;
}

// skipcq: JS-D1001
export const WinterMap: React.FC<WinterMapProps> = (props) => {
  const { doc, activeWindowId, selectedAreaId, tool, onSelectArea, onAreaDrawn, onAreaModified, onDrawRejected, onMapReady } = props;
  const targetRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<OLMap | null>(null);
  const onMapReadyRef = useRef(onMapReady);
  const [readyMap, setReadyMap] = useState<OLMap | null>(null);

  useEffect(() => {
    onMapReadyRef.current = onMapReady;
  }, [onMapReady]);

  useEffect(() => {
    if (!targetRef.current) return undefined;
    return mountWinterMap(targetRef.current, (map) => {
      mapRef.current = map;
      setReadyMap(map);
      onMapReadyRef.current?.(map);
    });
  }, []);

  return (
    <>
      <AccessibleMapViewport ref={targetRef} className="winter-map" data-testid="winter-map" label="Winter forecast map" />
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
          onDrawRejected={onDrawRejected}
        />
      ) : null}
    </>
  );
};

export default WinterMap;
