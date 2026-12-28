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
import { getWinterOpeningBounds, hasWinterOpeningAreas, WINTER_OPENING_VIEW, type CanvasBounds } from './winterModel';
import type { WinterForecastDoc, WinterTool } from './winterTypes';

const WINTER_CENTER = fromLonLat([
  (WINTER_OPENING_VIEW.west + WINTER_OPENING_VIEW.east) / 2,
  (WINTER_OPENING_VIEW.south + WINTER_OPENING_VIEW.north) / 2,
]);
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
const fitToOpeningBounds = (map: OLMap, bounds: CanvasBounds): void => {
  const extent = transformExtent([bounds.west, bounds.south, bounds.east, bounds.north], 'EPSG:4326', 'EPSG:3857');
  map.getView().fit(extent, {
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
const mountWinterMap = (
  target: HTMLDivElement,
  openingDoc: WinterForecastDoc,
  onReady: (map: OLMap | null) => void,
): (() => void) => {
  const openingBounds = getWinterOpeningBounds(openingDoc, openingDoc.activeWindowId);
  // No view extent or zoom limits: the map pans and zooms like the Severe map.
  const map = new OLMap(
    createAccessibleMapConfig({
      target,
      layers: [],
      view: new View({ center: WINTER_CENTER, zoom: DEFAULT_ZOOM }),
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
    fitToOpeningBounds(map, openingBounds);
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

/**
 * Frames the map on saved areas that arrive after mount, once, unless the user has already
 * dragged or clicked the map. Each check is its own early return to keep the hook simple.
 */
const useLateAreaFrame = (readyMap: OLMap | null, doc: WinterForecastDoc): void => {
  const framedOnAreasRef = useRef(false);
  const userUsedMapRef = useRef(false);

  useEffect(() => {
    if (!readyMap) return undefined;
    const markUserUse = () => { userUsedMapRef.current = true; };
    readyMap.on('pointerdrag', markUserUse);
    readyMap.on('click', markUserUse);
    return () => {
      readyMap.un('pointerdrag', markUserUse);
      readyMap.un('click', markUserUse);
    };
  }, [readyMap]);

  useEffect(() => {
    if (!readyMap) return;
    if (framedOnAreasRef.current) return;
    if (userUsedMapRef.current) return;
    if (!hasWinterOpeningAreas(doc, doc.activeWindowId)) return;
    if (!hasPositiveSize(readyMap)) return;
    framedOnAreasRef.current = true;
    fitToOpeningBounds(readyMap, getWinterOpeningBounds(doc, doc.activeWindowId));
  }, [readyMap, doc]);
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
  // The map opens on the forecast as it was when it mounted.
  const openingDocRef = useRef(doc);

  useEffect(() => {
    onMapReadyRef.current = onMapReady;
  }, [onMapReady]);

  // Saved areas often arrive after mount; frame on them once (see useLateAreaFrame).
  useLateAreaFrame(readyMap, doc);

  useEffect(() => {
    if (!targetRef.current) return undefined;
    return mountWinterMap(targetRef.current, openingDocRef.current, (map) => {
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
