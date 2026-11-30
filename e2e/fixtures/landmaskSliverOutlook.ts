import type { Polygon } from 'geojson';

export const LANDMASK_SLIVER_FEATURE_ID = 'landmask-sliver-e2e';

export const landmaskSliverFeatureIdMatches = (id: unknown): id is typeof LANDMASK_SLIVER_FEATURE_ID =>
  id === LANDMASK_SLIVER_FEATURE_ID;
export const LANDMASK_SLIVER_PROBABILITY = '2%';

/** Gulf-coast outlook drawn for land-mask trim; straddles the shoreline near Mobile Bay. */
export const LANDMASK_SLIVER_SEED_RING: Polygon['coordinates'][0] = [
  [-88.35, 30.20],
  [-87.78, 30.20],
  [-87.85, 30.98],
  [-88.42, 30.88],
  [-88.35, 30.20],
];

export const LANDMASK_SLIVER_MAP_VIEW = {
  center: [30.45, -88.08] as [number, number],
  zoom: 9,
};

/** Vertex drag in EPSG:3857 meters applied during modify (coastal nudge toward open water). */
export const LANDMASK_SLIVER_VERTEX_INDEX = 1;
export const LANDMASK_SLIVER_VERTEX_DRAG_METERS: [number, number] = [1800, -900];

/**
 * Screen-pixel drag at `LANDMASK_SLIVER_MAP_VIEW.zoom` (~9), calibrated to
 * `LANDMASK_SLIVER_VERTEX_DRAG_METERS` toward open water for this fixture.
 */
export const LANDMASK_SLIVER_VERTEX_DRAG_PIXEL_OFFSET: [number, number] = [140, 70];
