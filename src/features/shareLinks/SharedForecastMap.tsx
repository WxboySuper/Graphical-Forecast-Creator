/** Read-only map of one shared day. It draws the snapshot it is given and never touches the forecast store. */
import React, { useEffect, useRef, useState } from 'react';
import 'ol/ol.css';
import OLMap from 'ol/Map';
import View from 'ol/View';
import TileLayer from 'ol/layer/Tile';
import VectorLayer from 'ol/layer/Vector';
import LayerGroup from 'ol/layer/Group';
import VectorSource from 'ol/source/Vector';
import type OSM from 'ol/source/OSM';
import type XYZ from 'ol/source/XYZ';
import GeoJSON from 'ol/format/GeoJSON';
import { fromLonLat } from 'ol/proj';
import AccessibleMapViewport from '../../components/Map/AccessibleMapViewport';
import { createAccessibleMapConfig } from '../../components/Map/accessibleMapConfig';
import { beginOpenFreeMapBasemapRequest, loadOpenFreeMapBasemap } from '../../components/Map/openLayersBasemap';
import { readRenderableFeatures } from '../../components/Map/openLayersRenderableGeometry';
import { buildTranslucentOutlookStyle } from '../../components/Map/translucentOutlookStyle';
import Legend from '../../components/Map/Legend';
import { Button } from '../../components/ui/button';
import UnofficialBadge from '../../components/Map/UnofficialBadge';
import type { OutlookType } from '../../types/outlooks';
import { areaStyle } from '../../components/Mesoscale/areas/areaStyle';
import type { SharedArea, SharedForecastDay } from './shareApi';

const CONTINENTAL_US: [number, number] = [-98.5795, 39.8283];
const EMPTY_SHARED_AREAS: SharedArea[] = [];

/** Converts the shared polygons of one outlook into styled OpenLayers features. */
const readOutlook = (day: SharedForecastDay, outlookType: OutlookType) => {
  const format = new GeoJSON();
  return (day.outlooks[outlookType] ?? []).flatMap(([probability, features]) =>
    features.flatMap((feature) => {
      const parsed = readRenderableFeatures(() => format.readFeature(feature, { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' })) ?? [];
      parsed.forEach((item) => item.setStyle(buildTranslucentOutlookStyle({ outlookType, probability, outlookOpacity: day.outlookOpacities?.[outlookType] })));
      return parsed;
    }));
};

/** Frames every area shared for the day, so switching outlooks does not move the map. */
const fitSource = (map: OLMap, source: VectorSource) => {
  const extent = source.isEmpty() ? null : source.getExtent();
  if (!extent) {
    map.getView().setCenter(fromLonLat(CONTINENTAL_US));
    map.getView().setZoom(4);
    return;
  }
  map.getView().fit(extent, { padding: [40, 24, 48, 24], maxZoom: 7 });
};

function readAreas(areas: SharedArea[]) {
  const format = new GeoJSON();
  return areas.flatMap(({ geometry, ...properties }) => {
    const feature = { type: 'Feature', geometry, properties };
    const parsed = readRenderableFeatures(() => format.readFeature(feature, { featureProjection: 'EPSG:3857' })) ?? [];
    parsed.forEach(item => item.setStyle(areaStyle(item, false)));
    return parsed;
  });
}

type MapProps = { day: SharedForecastDay; outlookType?: OutlookType; areas?: never }
  | { areas: SharedArea[]; day?: never; outlookType?: never };

function useSharedShapes(mapRef: React.RefObject<OLMap | null>, sourceRef: React.RefObject<VectorSource>,
  { day, outlookType, areas }: MapProps) {
  const sharedAreas = areas ?? EMPTY_SHARED_AREAS;
  useEffect(() => {
    if (!mapRef.current) return;
    const features = day ? (Object.keys(day.outlooks) as OutlookType[]).flatMap(type => readOutlook(day, type)) : readAreas(sharedAreas);
    fitSource(mapRef.current, new VectorSource({ features }));
  }, [day, sharedAreas, mapRef]);

  useEffect(() => {
    sourceRef.current.clear();
    if (outlookType) sourceRef.current.addFeatures(readOutlook(day, outlookType));
    if (areas) sourceRef.current.addFeatures(readAreas(areas));
  }, [day, outlookType, areas, sourceRef]);
}

const SharedForecastMap: React.FC<MapProps> = (props) => {
  const { outlookType } = props;
  const targetRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<OLMap | null>(null);
  const sourceRef = useRef(new VectorSource());
  const [legendOpen, setLegendOpen] = useState(false);

  useEffect(() => {
    if (!targetRef.current) return undefined;
    const vectorBaseGroup = new LayerGroup();
    const vectorReferenceGroup = new LayerGroup();
    const tile = new TileLayer<OSM | XYZ>({});
    const labels = new TileLayer<OSM | XYZ>({});
    const requestRef = { current: 0 };
    const map = new OLMap(createAccessibleMapConfig({
      target: targetRef.current,
      zoomOnlyControls: true,
      layers: [
        tile,
        vectorBaseGroup,
        labels,
        new VectorLayer({ source: sourceRef.current }),
        vectorReferenceGroup,
      ],
      view: new View({ center: fromLonLat(CONTINENTAL_US), zoom: 4 }),
    }));
    const requestId = beginOpenFreeMapBasemapRequest(requestRef);
    loadOpenFreeMapBasemap({ style: 'osm', tile, labels, vectorBaseGroup, vectorReferenceGroup, requestRef, requestId, logPrefix: 'shared-forecast-map' });
    mapRef.current = map;
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => map.updateSize());
    observer?.observe(targetRef.current);
    return () => {
      observer?.disconnect();
      map.setTarget();
      mapRef.current = null;
    };
  }, []);

  useSharedShapes(mapRef, sourceRef, props);

  return (
    <div className="shared-forecast__map">
      <AccessibleMapViewport ref={targetRef} label="Shared forecast map" className="shared-forecast__viewport" />
      {outlookType ? (
        <>
          <Button type="button" size="sm" variant="outline" className="shared-forecast__legend-toggle bg-background" aria-pressed={legendOpen} onClick={() => setLegendOpen((open) => !open)}>
            Legend
          </Button>
          <Legend activeOutlookType={outlookType} mobileOpen={legendOpen} />
        </>
      ) : null}
      <UnofficialBadge />
    </div>
  );
};

export default SharedForecastMap;
