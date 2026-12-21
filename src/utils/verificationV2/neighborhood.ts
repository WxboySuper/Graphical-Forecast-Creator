/**
 * Verification neighborhood calculations: this module builds the spatial
 * neighborhoods used to compare forecast geometry with observed reports. It
 * owns geometry selection and distance calculations while grade aggregation,
 * persistence, and UI presentation remain in their higher-level boundaries.
 */
import {
  area,
  bbox,
  booleanPointInPolygon,
  buffer,
  distance,
  factors,
  featureCollection,
  intersect,
  point,
  pointGrid,
  union,
} from '@turf/turf';
import type { Feature, MultiPolygon, Polygon, Position } from 'geojson';
import type { OutlookData } from '../../types/outlooks';
import type { StormReport } from '../../types/stormReports';
import {
  GRID_SPACING_KM,
  MAX_GRID_CELLS,
  SIGNIFICANT_THRESHOLD,
  SPC_NEIGHBORHOOD_MILES,
} from './constants';
import type { HazardKind, ProductKind } from './gradeContract';

/**
 * Neighborhood + area geometry for the Forecast Grade engine (PR 02 — neighborhood-area).
 *
 * Implements the SPC spatial contract: severe within 25 miles of any point in a
 * contour, with reports buffered by 25 miles. There is intentionally no
 * distance-from-polygon decay inside the halo — a location is either within the
 * neighborhood or it is not.
 */

export type AreaPolygon = Feature<Polygon | MultiPolygon>;

/** A single forecast contour with its resolved probability and significance. */
export interface ProductContour {
  probability: number;
  isSignificant: boolean;
  polygon: AreaPolygon;
  /** Optional for callers constructing test or legacy contours directly. */
  bounds?: [number, number, number, number];
}

/** Returns true when an outlook map key is a legacy significant marker. */
export const isSignificantKey = (key: string): boolean => key.includes('#');

/** Returns true when an outlook map key is a standalone CIG hatching overlay. */
export const isCigKey = (key: string): boolean => key.trim().toUpperCase().startsWith('CIG');

/**
 * Resolves the probability fraction (0–1) a hazard contour key represents by
 * parsing its leading percent value.
 */
export const probabilityFromKey = (_product: ProductKind, key: string): number => {
  if (isCigKey(key)) {
    return 0;
  }
  const clean = key.replace('#', '').trim();
  const match = clean.match(/([\d.]+)/);
  if (!match) {
    return 0;
  }
  return Number(match[1]) / 100;
};

/** Report types that count toward a product's verification. */
export const relevantReportTypes = (product: ProductKind): HazardKind[] => [product];

/** Selects the reports relevant to a product. */
export const reportsForProduct = (reports: StormReport[], product: ProductKind): StormReport[] => {
  const types = relevantReportTypes(product);
  return reports.filter((report) => types.includes(report.type as HazardKind));
};

/** Coerces a report magnitude string into a comparable number (0 when absent). */
export const parseMagnitude = (report: StormReport): number => {
  if (!report.magnitude) {
    return 0;
  }
  const match = String(report.magnitude).match(/([\d.]+)/);
  return match ? Number(match[1]) : 0;
};

/** True when a report meets the significant-severity threshold for its hazard. */
export const isSignificantReport = (report: StormReport): boolean => {
  const threshold = SIGNIFICANT_THRESHOLD[report.type as HazardKind];
  if (threshold === undefined) {
    return false;
  }
  return parseMagnitude(report) >= threshold;
};

/** Narrows a GeoJSON feature to the polygon shape used by verification. */
const asAreaPolygon = (feature: Feature): AreaPolygon | null => {
  if (feature.geometry?.type === 'Polygon' || feature.geometry?.type === 'MultiPolygon') {
    return feature as AreaPolygon;
  }
  return null;
};

/**
 * Extracts the forecast contours for a product from an outlook, resolving each
 * key's probability and significance. Malformed geometries are skipped.
 */
export const extractProductContours = (
  outlooks: OutlookData,
  product: ProductKind
): ProductContour[] => {
  const map = outlooks[product];
  if (!map) {
    return [];
  }

  const contours: ProductContour[] = [];
  for (const [key, features] of map.entries()) {
    const probability = probabilityFromKey(product, key);
    for (const feature of features) {
      const polygon = asAreaPolygon(feature);
      if (polygon) {
        const isSignificant = isSignificantKey(key)
          || isCigKey(key)
          || feature.properties?.isSignificant === true;
        try {
          contours.push({
            probability,
            isSignificant,
            polygon,
            bounds: bbox(polygon) as [number, number, number, number],
          });
        } catch {
          // Skip malformed geometry that cannot produce a bounding box.
        }
      }
    }
  }
  return contours;
};

type BBox2D = [number, number, number, number];

interface BoundedPolygon {
  polygon: AreaPolygon;
  bounds: BBox2D;
}

const bboxesOverlap = (a: BBox2D, b: BBox2D): boolean =>
  !(a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1]);

const mergeBounds = (a: BBox2D, b: BBox2D): BBox2D => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3]),
];

const combineDisjointPolygons = (polygons: AreaPolygon[]): AreaPolygon => {
  if (polygons.length === 1) {
    return polygons[0];
  }
  const coordinates: Position[][][] = [];
  for (const polygon of polygons) {
    if (polygon.geometry.type === 'Polygon') {
      coordinates.push(polygon.geometry.coordinates);
    } else if (polygon.geometry.type === 'MultiPolygon') {
      coordinates.push(...polygon.geometry.coordinates);
    }
  }
  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'MultiPolygon',
      coordinates,
    },
  };
};

const scanRingBounds = (ring: Position[], bounds: BBox2D): boolean => {
  if (!Array.isArray(ring) || ring.length < 4) {
    return false;
  }
  for (const coord of ring) {
    if (!Array.isArray(coord) || coord.length < 2) {
      return false;
    }
    const lon = coord[0];
    const lat = coord[1];
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
      return false;
    }
    if (lon < bounds[0]) bounds[0] = lon;
    if (lat < bounds[1]) bounds[1] = lat;
    if (lon > bounds[2]) bounds[2] = lon;
    if (lat > bounds[3]) bounds[3] = lat;
  }
  return true;
};

const toBoundedPolygon = (polygon: AreaPolygon): BoundedPolygon | null => {
  const geometry = polygon?.geometry;
  if (
    !geometry
    || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')
    || !Array.isArray(geometry.coordinates)
    || geometry.coordinates.length === 0
  ) {
    return null;
  }

  const bounds: BBox2D = [Infinity, Infinity, -Infinity, -Infinity];
  if (geometry.type === 'Polygon') {
    for (const ring of geometry.coordinates) {
      if (!scanRingBounds(ring, bounds)) {
        return null;
      }
    }
  } else {
    for (const polyRings of geometry.coordinates) {
      if (!Array.isArray(polyRings) || polyRings.length === 0) {
        return null;
      }
      for (const ring of polyRings) {
        if (!scanRingBounds(ring, bounds)) {
          return null;
        }
      }
    }
  }

  if (
    !Number.isFinite(bounds[0])
    || !Number.isFinite(bounds[1])
    || !Number.isFinite(bounds[2])
    || !Number.isFinite(bounds[3])
  ) {
    return null;
  }

  return { polygon, bounds };
};

const unionPair = (left: BoundedPolygon, right: BoundedPolygon): BoundedPolygon => {
  if (!bboxesOverlap(left.bounds, right.bounds)) {
    return {
      polygon: combineDisjointPolygons([left.polygon, right.polygon]),
      bounds: mergeBounds(left.bounds, right.bounds),
    };
  }
  try {
    const merged = union(
      featureCollection([left.polygon, right.polygon])
    ) as AreaPolygon | null;
    if (merged) {
      return {
        polygon: merged,
        bounds: mergeBounds(left.bounds, right.bounds),
      };
    }
  } catch {
    // Fall back to a valid operand if Turf union fails on bad geometry.
  }
  return areaKm2(left.polygon) > 0 || areaKm2(right.polygon) === 0 ? left : right;
};

const UNION_BATCH_SIZE = 16;

const mergeAllBounds = (items: BoundedPolygon[]): BBox2D => {
  let minX = items[0].bounds[0];
  let minY = items[0].bounds[1];
  let maxX = items[0].bounds[2];
  let maxY = items[0].bounds[3];
  for (let i = 1; i < items.length; i += 1) {
    const b = items[i].bounds;
    if (b[0] < minX) minX = b[0];
    if (b[1] < minY) minY = b[1];
    if (b[2] > maxX) maxX = b[2];
    if (b[3] > maxY) maxY = b[3];
  }
  return [minX, minY, maxX, maxY];
};

const unionBalanced = (items: BoundedPolygon[]): BoundedPolygon => {
  if (items.length === 1) {
    return items[0];
  }
  if (items.length <= UNION_BATCH_SIZE) {
    try {
      const merged = union(
        featureCollection(items.map((item) => item.polygon))
      ) as AreaPolygon | null;
      if (merged) {
        return {
          polygon: merged,
          bounds: mergeAllBounds(items),
        };
      }
    } catch {
      // Fall back to pairwise divide-and-conquer to isolate any malformed polygon.
    }
  }
  const mid = Math.floor(items.length / 2);
  return unionPair(
    unionBalanced(items.slice(0, mid)),
    unionBalanced(items.slice(mid))
  );
};

/** Unions many polygons into a single feature, tolerating malformed inputs. */
export const unionAll = (polygons: AreaPolygon[]): AreaPolygon | null => {
  const items: BoundedPolygon[] = [];
  for (const polygon of polygons) {
    if (!polygon) {
      continue;
    }
    const bounded = toBoundedPolygon(polygon);
    if (bounded) {
      items.push(bounded);
    }
  }
  if (items.length === 0) {
    return null;
  }
  if (items.length === 1) {
    return items[0].polygon;
  }

  // Sort by minX (then minY) for sweep-line connected-component clustering and spatially coherent merges.
  items.sort((a, b) => a.bounds[0] - b.bounds[0] || a.bounds[1] - b.bounds[1]);

  const parent = items.map((_item, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) {
      root = parent[root];
    }
    let current = index;
    while (parent[current] !== root) {
      const next = parent[current];
      parent[current] = root;
      current = next;
    }
    return root;
  };
  const unite = (a: number, b: number): void => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) {
      parent[rootB] = rootA;
    }
  };

  for (let i = 0; i < items.length; i += 1) {
    const maxX = items[i].bounds[2];
    for (let j = i + 1; j < items.length; j += 1) {
      if (items[j].bounds[0] > maxX) {
        break;
      }
      if (bboxesOverlap(items[i].bounds, items[j].bounds)) {
        unite(i, j);
      }
    }
  }

  const components = new Map<number, BoundedPolygon[]>();
  for (let i = 0; i < items.length; i += 1) {
    const root = find(i);
    const group = components.get(root);
    if (group) {
      group.push(items[i]);
    } else {
      components.set(root, [items[i]]);
    }
  }

  const mergedComponents: AreaPolygon[] = [];
  for (const group of components.values()) {
    mergedComponents.push(unionBalanced(group).polygon);
  }
  return combineDisjointPolygons(mergedComponents);
};

/** Area of a polygon feature in square kilometers (0 when null/invalid). */
export const areaKm2 = (polygon: AreaPolygon | null): number => {
  if (!polygon) {
    return 0;
  }
  try {
    return area(polygon) / 1_000_000;
  } catch {
    return 0;
  }
};

/** Area of the intersection of two polygons in square kilometers. */
export const intersectionAreaKm2 = (a: AreaPolygon | null, b: AreaPolygon | null): number => {
  if (!a || !b) {
    return 0;
  }
  const boundedA = toBoundedPolygon(a);
  const boundedB = toBoundedPolygon(b);
  if (boundedA && boundedB && !bboxesOverlap(boundedA.bounds, boundedB.bounds)) {
    return 0;
  }

  let candidateB: AreaPolygon = b;
  if (boundedA && b.geometry.type === 'MultiPolygon' && b.geometry.coordinates.length > 1) {
    const overlappingParts: Position[][][] = [];
    for (const partCoords of b.geometry.coordinates) {
      const partFeature: AreaPolygon = {
        type: 'Feature',
        properties: {},
        geometry: { type: 'Polygon', coordinates: partCoords },
      };
      const partBounds = toBoundedPolygon(partFeature);
      if (!partBounds || bboxesOverlap(boundedA.bounds, partBounds.bounds)) {
        overlappingParts.push(partCoords);
      }
    }
    if (overlappingParts.length === 0) {
      return 0;
    }
    if (overlappingParts.length < b.geometry.coordinates.length) {
      candidateB = overlappingParts.length === 1
        ? { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: overlappingParts[0] } }
        : { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: overlappingParts } };
    }
  }

  try {
    const intersection = intersect(featureCollection([a, candidateB])) as AreaPolygon | null;
    return areaKm2(intersection);
  } catch {
    return 0;
  }
};

/** Buffers a report point by the SPC neighborhood radius (25 miles). */
export const bufferReport = (report: StormReport): AreaPolygon | null => {
  try {
    const reportPoint = point([report.longitude, report.latitude]);
    return buffer(reportPoint, SPC_NEIGHBORHOOD_MILES, { units: 'miles' }) as AreaPolygon | null;
  } catch {
    return null;
  }
};

/** Union of every report's 25-mile halo — the observed severe footprint. */
export const observedFootprint = (reports: StormReport[]): AreaPolygon | null => {
  const halos: AreaPolygon[] = [];
  for (const report of reports) {
    const halo = bufferReport(report);
    if (halo) {
      halos.push(halo);
    }
  }
  return unionAll(halos);
};

const isWithinBounds = (position: Position, bounds: [number, number, number, number]): boolean => {
  const [minX, minY, maxX, maxY] = bounds;
  return position[0] >= minX && position[0] <= maxX && position[1] >= minY && position[1] <= maxY;
};

/** Highest forecast probability whose contour contains the point (0 if none). */
export const forecastProbabilityAt = (
  position: Position,
  contours: ProductContour[]
): number => {
  const turfPoint = point(position);
  let best = 0;
  for (const contour of contours) {
    if (contour.probability <= best) {
      continue;
    }
    let bounds: [number, number, number, number];
    try {
      bounds = contour.bounds ?? (bbox(contour.polygon) as [number, number, number, number]);
    } catch {
      continue;
    }
    if (!isWithinBounds(position, bounds)) {
      continue;
    }
    try {
      if (booleanPointInPolygon(turfPoint, contour.polygon)) {
        best = contour.probability;
      }
    } catch {
      // Ignore malformed contour geometry.
    }
  }
  return best;
};

const DEG_TO_RAD = Math.PI / 180;
const TURF_MILES_PER_RADIAN = factors.miles;
const MILES_PER_DEG_LAT = TURF_MILES_PER_RADIAN * DEG_TO_RAD;
const BUCKET_KEY_OFFSET = 100_000;
const BUCKET_KEY_STRIDE = 200_001;

const bucketKey = (bx: number, by: number): number =>
  (by + BUCKET_KEY_OFFSET) * BUCKET_KEY_STRIDE + (bx + BUCKET_KEY_OFFSET);

/** Precomputed report coordinates for fast spherical neighborhood checks. */
export interface IndexedReport {
  lon: number;
  lat: number;
  cosLat: number;
}

/** Spatial bucket index over storm reports sized to the SPC neighborhood radius. */
export interface ReportNeighborhoodIndex {
  latBucketDeg: number;
  lonBucketDeg: number;
  radiusMiles: number;
  buckets: Map<number, IndexedReport[]>;
  size: number;
}

/** Builds a spatial bucket index over reports sized to the neighborhood radius. */
export const buildReportNeighborhoodIndex = (
  reports: StormReport[],
  radiusMiles = SPC_NEIGHBORHOOD_MILES
): ReportNeighborhoodIndex => {
  const latBucketDeg = (radiusMiles / MILES_PER_DEG_LAT) * 1.01;
  const validReports: IndexedReport[] = [];
  let maxAbsLat = 0;

  for (const report of reports) {
    const lon = report.longitude;
    const lat = report.latitude;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
      continue;
    }
    const absLat = Math.abs(lat);
    if (absLat > maxAbsLat) {
      maxAbsLat = absLat;
    }
    validReports.push({
      lon,
      lat,
      cosLat: Math.cos(lat * DEG_TO_RAD),
    });
  }

  const boundedMaxLat = Math.min(89, maxAbsLat + latBucketDeg);
  const lonBucketDeg = latBucketDeg / Math.max(Math.cos(boundedMaxLat * DEG_TO_RAD), 0.01);
  const buckets = new Map<number, IndexedReport[]>();

  for (const indexed of validReports) {
    const bx = Math.floor(indexed.lon / lonBucketDeg);
    const by = Math.floor(indexed.lat / latBucketDeg);
    const key = bucketKey(bx, by);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.push(indexed);
    } else {
      buckets.set(key, [indexed]);
    }
  }

  return {
    latBucketDeg,
    lonBucketDeg,
    radiusMiles,
    buckets,
    size: validReports.length,
  };
};

const sphericalDistanceMiles = (
  lon1: number,
  lat1: number,
  cosLat1: number,
  report: IndexedReport
): number => {
  const dLat = (report.lat - lat1) * DEG_TO_RAD;
  const dLon = (report.lon - lon1) * DEG_TO_RAD;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const a = sinDLat * sinDLat + sinDLon * sinDLon * cosLat1 * report.cosLat;
  return 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a))) * TURF_MILES_PER_RADIAN;
};

/** True when a point lies within 25 miles of any of the supplied reports. */
export const isWithinNeighborhood = (
  position: Position,
  reports: StormReport[] | ReportNeighborhoodIndex
): boolean => {
  const index = Array.isArray(reports) ? buildReportNeighborhoodIndex(reports) : reports;
  if (index.size === 0) {
    return false;
  }

  const [lon, lat] = position;
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
    return false;
  }

  const cosLat = Math.cos(lat * DEG_TO_RAD);
  const centerBx = Math.floor(lon / index.lonBucketDeg);
  const centerBy = Math.floor(lat / index.latBucketDeg);

  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const bucket = index.buckets.get(bucketKey(centerBx + dx, centerBy + dy));
      if (!bucket) {
        continue;
      }
      for (const report of bucket) {
        if (sphericalDistanceMiles(lon, lat, cosLat, report) <= index.radiusMiles) {
          return true;
        }
      }
    }
  }

  return false;
};

/** Count of reports whose location is within 25 miles of a region. */
export const reportsNearRegion = (region: AreaPolygon | null, reports: StormReport[]): number => {
  if (!region) {
    return 0;
  }
  let buffered: AreaPolygon | null = region;
  try {
    buffered = buffer(region, SPC_NEIGHBORHOOD_MILES, { units: 'miles' }) as AreaPolygon | null;
  } catch {
    buffered = region;
  }
  if (!buffered) {
    return 0;
  }

  let count = 0;
  for (const report of reports) {
    try {
      if (booleanPointInPolygon(point([report.longitude, report.latitude]), buffered)) {
        count += 1;
      }
    } catch {
      // Skip malformed report coordinates.
    }
  }
  return count;
};

/** The ~10 km grid the probability/spatial components are evaluated over. */
export interface VerificationGrid {
  /** [lon, lat] cell centroids. */
  points: Position[];
  spacingKm: number;
}

/** Bounding box of a set of features, or null when empty. */
const combinedBbox = (features: AreaPolygon[]): [number, number, number, number] | null => {
  if (features.length === 0) {
    return null;
  }
  try {
    return bbox(featureCollection(features)) as [number, number, number, number];
  } catch {
    return null;
  }
};

/** Integer endpoint count along one axis (matches Turf pointGrid semantics). */
export const gridEndpointCount = (spanKm: number, spacingKm: number): number => {
  if (spacingKm <= 0 || !Number.isFinite(spanKm)) {
    return 1;
  }
  return Math.max(1, Math.floor(spanKm / spacingKm) + 1);
};

/** Estimated grid point count before calling Turf pointGrid. */
export const estimateGridCellCount = (
  widthKm: number,
  heightKm: number,
  spacingKm: number
): number => gridEndpointCount(widthKm, spacingKm) * gridEndpointCount(heightKm, spacingKm);

/** Selects the coarsest grid spacing that stays within the cell-count ceiling. */
const spacingForCellCeiling = (
  widthKm: number,
  heightKm: number,
  baseSpacingKm: number,
  maxCells: number
): number => {
  if (estimateGridCellCount(widthKm, heightKm, baseSpacingKm) <= maxCells) {
    return baseSpacingKm;
  }

  let low = baseSpacingKm;
  let high = baseSpacingKm;
  while (estimateGridCellCount(widthKm, heightKm, high) > maxCells) {
    high *= 2;
  }

  for (let index = 0; index < 64; index += 1) {
    const mid = (low + high) / 2;
    if (estimateGridCellCount(widthKm, heightKm, mid) > maxCells) {
      low = mid;
    } else {
      high = mid;
    }
  }
  return high;
};

/** Collects verification-grid points across the forecast bounding box. */
const collectGridPoints = (
  bbox: [number, number, number, number],
  spacingKm: number
): Position[] => {
  try {
    const grid = pointGrid(bbox, spacingKm, { units: 'kilometers' });
    return grid.features
      .map((feature) => feature.geometry?.coordinates)
      .filter((coordinates): coordinates is Position => Array.isArray(coordinates));
  } catch {
    return [];
  }
};

/**
 * Builds the evaluation grid over the forecast envelope plus the observed
 * footprint. Spacing coarsens automatically to stay under the cell ceiling so a
 * continental-scale envelope still runs in bounded time.
 */
export const buildVerificationGrid = (
  forecast: AreaPolygon | null,
  observed: AreaPolygon | null
): VerificationGrid => {
  const features = [forecast, observed].filter((feature): feature is AreaPolygon => Boolean(feature));
  const bbox = combinedBbox(features);
  if (!bbox) {
    return { points: [], spacingKm: GRID_SPACING_KM };
  }

  const [minX, minY, maxX, maxY] = bbox;
  const widthKm = distance([minX, minY], [maxX, minY], { units: 'kilometers' });
  const heightKm = distance([minX, minY], [minX, maxY], { units: 'kilometers' });

  let spacingKm = spacingForCellCeiling(widthKm, heightKm, GRID_SPACING_KM, MAX_GRID_CELLS);
  let points = collectGridPoints(bbox, spacingKm);

  for (let attempt = 0; attempt < 16 && points.length > MAX_GRID_CELLS; attempt += 1) {
    spacingKm *= Math.sqrt(points.length / MAX_GRID_CELLS);
    points = collectGridPoints(bbox, spacingKm);
  }

  return { points, spacingKm };
};
