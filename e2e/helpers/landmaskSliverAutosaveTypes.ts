export type OutlookGeometry =
  | { type: 'Polygon'; coordinates: number[][][] }
  | { type: 'MultiPolygon'; coordinates: number[][][][] };

export type TornadoAutosaveSnapshot = {
  geometries: OutlookGeometry[];
  primary: OutlookGeometry;
};
