/**
 * Map geometry for the Year in Forecasting prototype.
 *
 * Boundaries are real: US states, world countries and lakes come from the vendored
 * GeoJSON files under `public/geodata` (the same files the forecast map uses). This module
 * projects them with a spherical Albers equal-area conic into a fixed 1000-unit-wide world
 * so the SVG map and the PNG share card draw the exact same boundaries.
 */
import { GEO_BOUNDARY_SOURCES } from '../../config/geoBoundarySources';
import type { LonLat } from './fixtures';

export interface MapPoint {
  x: number;
  y: number;
}

export interface BaseMapPaths {
  /** Country polygons (land fill plus international borders), clipped to the continent view. */
  countries: string;
  /** US state boundary lines (lower 48 plus DC). */
  states: string;
  /** Great Lakes and other large lakes inside the view. */
  lakes: string;
}

export const WORLD_WIDTH = 1000;

const DEG = Math.PI / 180;
const LAMBDA_0 = -96;
const PHI_0 = 37.5;
const PHI_1 = 29.5 * DEG;
const PHI_2 = 45.5 * DEG;

const ALBERS_N = 0.5 * (Math.sin(PHI_1) + Math.sin(PHI_2));
const ALBERS_C = Math.cos(PHI_1) ** 2 + 2 * ALBERS_N * Math.sin(PHI_1);
const ALBERS_RHO_0 = Math.sqrt(ALBERS_C - 2 * ALBERS_N * Math.sin(PHI_0 * DEG)) / ALBERS_N;

/** Raw spherical Albers projection with screen-down y. */
const projectAlbers = (lon: number, lat: number): MapPoint => {
  const theta = ALBERS_N * (lon - LAMBDA_0) * DEG;
  const rho = Math.sqrt(Math.max(0, ALBERS_C - 2 * ALBERS_N * Math.sin(lat * DEG))) / ALBERS_N;
  return { x: rho * Math.sin(theta), y: rho * Math.cos(theta) - ALBERS_RHO_0 };
};

// The continental frame used to normalise the projection into a stable 1000-unit world.
const CONTINENTAL_FRAME = (() => {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let lon = -125; lon <= -66.5; lon += 0.25) {
    for (let lat = 24; lat <= 50; lat += 0.25) {
      const point = projectAlbers(lon, lat);
      if (point.x < minX) minX = point.x;
      if (point.x > maxX) maxX = point.x;
      if (point.y < minY) minY = point.y;
      if (point.y > maxY) maxY = point.y;
    }
  }
  return { minX, minY, scale: WORLD_WIDTH / (maxX - minX), height: (maxY - minY) * (WORLD_WIDTH / (maxX - minX)) };
})();

/** Approximate aspect ratio (height / width) of the continental frame at zoom 1. */
export const WORLD_ASPECT = CONTINENTAL_FRAME.height / WORLD_WIDTH;

/** Projects a longitude/latitude pair into the feature's world coordinates. */
export const worldFromLonLat = (lon: number, lat: number): MapPoint => {
  const point = projectAlbers(lon, lat);
  return {
    x: (point.x - CONTINENTAL_FRAME.minX) * CONTINENTAL_FRAME.scale,
    y: (point.y - CONTINENTAL_FRAME.minY) * CONTINENTAL_FRAME.scale,
  };
};

/** Projects a lat/lon focus object into world coordinates. */
export const worldFromFocus = (focus: LonLat): MapPoint => worldFromLonLat(focus.lon, focus.lat);

type Ring = number[][];

interface GeoGeometry {
  type: string;
  coordinates: unknown;
}

interface GeoFeature {
  geometry: GeoGeometry | null;
}

interface GeoCollection {
  features: GeoFeature[];
}

/** Visits each polygon ring list of a geometry. */
const forEachPolygon = (geometry: GeoGeometry | null, visit: (rings: Ring[]) => void): void => {
  if (!geometry) return;
  if (geometry.type === 'Polygon') {
    visit(geometry.coordinates as Ring[]);
  } else if (geometry.type === 'MultiPolygon') {
    for (const polygon of geometry.coordinates as Ring[][]) {
      visit(polygon);
    }
  }
};

type Bounds = [number, number, number, number];

/** True when a lon/lat point lies inside the bounding box. */
const pointWithinBounds = ({ point, bounds }: { point: number[]; bounds: Bounds }): boolean => {
  const lonInRange = point[0] >= bounds[0] && point[0] <= bounds[2];
  const latInRange = point[1] >= bounds[1] && point[1] <= bounds[3];
  return lonInRange && latInRange;
};

/** True when any vertex of a ring lies inside the bounding box. */
const ringIntersects = ({ ring, bounds }: { ring: Ring; bounds: Bounds }): boolean =>
  ring.some((point) => pointWithinBounds({ point, bounds }));

/** Converts one GeoJSON ring into a closed SVG path string. */
const ringToPath = (ring: Ring): string => {
  let path = '';
  for (let index = 0; index < ring.length; index += 1) {
    const point = worldFromLonLat(ring[index][0], ring[index][1]);
    path += `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
  }
  return `${path}Z`;
};

/** Converts the polygons of a geometry that touch the bounds into an SVG path. */
const geometryToPath = (
  geometry: GeoGeometry | null,
  bounds: [number, number, number, number],
): string => {
  let path = '';
  forEachPolygon(geometry, (rings) => {
    const outer = rings[0];
    if (!outer || !ringIntersects({ ring: outer, bounds })) return;
    for (const ring of rings) {
      path += ringToPath(ring);
    }
  });
  return path;
};

/** Turns the vendored GeoJSON collections into SVG/Path2D path strings in world coordinates. */
export const buildBaseMapPaths = (
  countries: GeoCollection,
  states: GeoCollection,
  lakes: GeoCollection,
): BaseMapPaths => {
  const continentBounds: [number, number, number, number] = [-135, 18, -55, 58];
  const lower48Bounds: [number, number, number, number] = [-125.5, 24, -66, 49.6];
  return {
    countries: countries.features
      .map((feature) => geometryToPath(feature.geometry, continentBounds))
      .join(''),
    states: states.features
      .map((feature) => geometryToPath(feature.geometry, lower48Bounds))
      .join(''),
    lakes: lakes.features
      .map((feature) => geometryToPath(feature.geometry, continentBounds))
      .join(''),
  };
};

/** Fetches and parses one JSON asset, throwing on HTTP errors. */
const fetchJson = async <T,>(url: string): Promise<T> => {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Boundary data request failed (${response.status}) for ${url}`);
  }
  return (await response.json()) as T;
};

let baseMapPromise: Promise<BaseMapPaths> | null = null;
let peekedPaths: BaseMapPaths | null = null;

/** Returns the cached boundary paths once they have loaded, for synchronous card draws. */
export const peekBaseMapPaths = (): BaseMapPaths | null => peekedPaths;

/** Loads and caches the vendored boundary files used by the map world and the share card. */
export const loadBaseMapPaths = (): Promise<BaseMapPaths> => {
  if (!baseMapPromise) {
    baseMapPromise = Promise.all([
      fetchJson<GeoCollection>(GEO_BOUNDARY_SOURCES.worldCountries.url),
      fetchJson<GeoCollection>(GEO_BOUNDARY_SOURCES.usStates.url),
      fetchJson<GeoCollection>(GEO_BOUNDARY_SOURCES.lakes.url),
    ])
      .then(([countries, states, lakes]) => buildBaseMapPaths(countries, states, lakes))
      .then((paths) => {
        peekedPaths = paths;
        return paths;
      })
      .catch((error: unknown) => {
        baseMapPromise = null;
        throw error;
      });
  }
  return baseMapPromise;
};

/** Test helper: clears the cached boundary promise and peeked paths. */
export const resetBaseMapCacheForTests = (): void => {
  baseMapPromise = null;
  peekedPaths = null;
};
