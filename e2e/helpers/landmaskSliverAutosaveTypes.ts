import type { MultiPolygon, Polygon } from 'geojson';

export type OutlookGeometry =
  | { type: 'Polygon'; coordinates: Polygon['coordinates'] }
  | { type: 'MultiPolygon'; coordinates: MultiPolygon['coordinates'] };

export type TornadoAutosaveSnapshot = {
  geometries: OutlookGeometry[];
  primary: OutlookGeometry;
};
