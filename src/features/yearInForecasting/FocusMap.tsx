/**
 * Monthly focus centres on the same OpenFreeMap basemap the Severe and
 * Mesoscale workspaces use. Points only: each marker is the coarse centre
 * of one month of forecast areas, joined in month order. No polygons.
 */
import React, { useEffect, useRef } from 'react';
import 'ol/ol.css';
import OLMap from 'ol/Map';
import View from 'ol/View';
import Feature from 'ol/Feature';
import { LineString, Point } from 'ol/geom';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { fromLonLat, transformExtent } from 'ol/proj';
import { Circle, Fill, Stroke, Style, Text } from 'ol/style';
import { getOpenFreeMapStyleSet } from '../../lib/openFreeMap';
import { loadOpenFreeMapLayerGroups } from '../../components/Map/openLayersMapStyles';
import type { FocusCentre } from './fixture';

interface FocusMapProps {
  centres: FocusCentre[];
  reducedMotion: boolean;
}

const POINT_COLOR = '#0e7490';
const LINE_COLOR = 'rgba(14,116,144,0.65)';

/** Frames every monthly centre with breathing room for labels. */
const fitToCentres = (map: OLMap, centres: FocusCentre[]): void => {
  const lats = centres.map((centre) => centre.lat);
  const lons = centres.map((centre) => centre.lon);
  const bounds: [number, number, number, number] = [
    Math.min(...lons) - 4,
    Math.min(...lats) - 3,
    Math.max(...lons) + 4,
    Math.max(...lats) + 3,
  ];
  map.getView().fit(transformExtent(bounds, 'EPSG:4326', 'EPSG:3857'), {
    padding: [20, 20, 20, 20],
    size: map.getSize(),
    maxZoom: 6,
  });
};

const pointStyle = (label: string, index: number): Style =>
  new Style({
    image: new Circle({
      radius: 7,
      fill: new Fill({ color: POINT_COLOR }),
      stroke: new Stroke({ color: '#ffffff', width: 2 }),
    }),
    text: new Text({
      text: label,
      font: '600 12px ui-monospace, monospace',
      fill: new Fill({ color: '#164e63' }),
      stroke: new Stroke({ color: 'rgba(255,255,255,0.85)', width: 3 }),
      // Alternate sides so the clustered winter centres stay readable.
      offsetY: index % 2 === 0 ? -16 : 20,
    }),
  });
export const FocusMap: React.FC<FocusMapProps> = ({ centres, reducedMotion }) => {
  const targetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!targetRef.current) return undefined;
    const map = new OLMap({
      target: targetRef.current,
      layers: [],
      view: new View({ center: fromLonLat([-94, 38]), zoom: 4, minZoom: 3, maxZoom: 8 }),
      controls: [],
    });
    let cancelled = false;
    (async () => {
      try {
        const { baseGroup, referenceGroup } = await loadOpenFreeMapLayerGroups(await getOpenFreeMapStyleSet('osm'));
        if (cancelled) return;
        baseGroup.setZIndex(-10);
        referenceGroup.setZIndex(500);
        map.addLayer(baseGroup);
        map.addLayer(referenceGroup);
      } catch (error) {
        console.warn('Year in Forecasting basemap unavailable', error);
      }
    })();

    const source = new VectorSource();
    const layer = new VectorLayer({ source, zIndex: 600 });
    map.addLayer(layer);

    const line = new Feature({
      geometry: new LineString(centres.map((centre) => fromLonLat([centre.lon, centre.lat]))),
    });
    line.setStyle(new Style({ stroke: new Stroke({ color: LINE_COLOR, width: 3 }) }));
    source.addFeature(line);

    const timers: number[] = [];
    centres.forEach((centre, index) => {
      const addPoint = () => {
        if (cancelled) return;
        const feature = new Feature({ geometry: new Point(fromLonLat([centre.lon, centre.lat])) });
        feature.setStyle(pointStyle(centre.monthLabel, index));
        source.addFeature(feature);
      };
      if (reducedMotion) {
        addPoint();
      } else {
        timers.push(window.setTimeout(addPoint, 250 + index * 220));
      }
    });

    map.updateSize();
    fitToCentres(map, centres);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => map.updateSize());
    observer?.observe(targetRef.current);

    return () => {
      cancelled = true;
      timers.forEach((timer) => window.clearTimeout(timer));
      observer?.disconnect();
      map.setTarget(undefined);
    };
  }, [centres, reducedMotion]);

  return (
    <div
      ref={targetRef}
      className="yif-focus-map"
      data-testid="yif-focus-map"
      role="img"
      aria-label={`Map of monthly focus centres from ${centres[0]?.monthLabel} to ${centres[centres.length - 1]?.monthLabel}`}
    />
  );
};

export default FocusMap;
