export type OutlookGeometry =
  | { type: 'Polygon'; coordinates: unknown }
  | { type: 'MultiPolygon'; coordinates: unknown };

export type TornadoAutosaveSnapshot = {
  geometries: OutlookGeometry[];
  primary: OutlookGeometry | null;
};
