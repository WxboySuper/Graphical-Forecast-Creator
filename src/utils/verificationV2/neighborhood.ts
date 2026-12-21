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

const appendPolygonCoords = (target: Position[][][], polygon: AreaPolygon): void => {
  if (polygon.geometry.type === 'Polygon') {
    target.push(polygon.geometry.coordinates);
  } else if (polygon.geometry.type === 'MultiPolygon') {
    target.push(...polygon.geometry.coordinates);
  }
};

const combineDisjointPolygons = (polygons: AreaPolygon[]): AreaPolygon => {
  if (polygons.length === 1) {
    return polygons[0];
  }
  const coordinates: Position[][][] = [];
  for (const polygon of polygons) {
    appendPolygonCoords(coordinates, polygon);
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

const extendBoundsWithCoord = (coord: Position, bounds: BBox2D): boolean => {
  if (!Array.isArray(coord) || coord.length < 2) {
    return false;
  }
  const [lon, lat] = coord;
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
    return false;
  }
  bounds[0] = Math.min(bounds[0], lon);
  bounds[1] = Math.min(bounds[1], lat);
  bounds[2] = Math.max(bounds[2], lon);
  bounds[3] = Math.max(bounds[3], lat);
  return true;
};

const isRingShaped = (ring: Position[]): boolean =>
  Array.isArray(ring) && ring.length >= 4;

const scanRingBounds = (ring: Position[], bounds: BBox2D): boolean =>
  isRingShaped(ring) && ring.every((coord) => extendBoundsWithCoord(coord, bounds));

const scanPolygonRings = (rings: Position[][], bounds: BBox2D): boolean => {
  if (!Array.isArray(rings) || rings.length === 0) {
    return false;
  }
  return rings.every((ring) => scanRingBounds(ring, bounds));
};

const extractPolygonParts = (polygon: AreaPolygon): Position[][][] | null => {
  const geometry = polygon?.geometry;
  if (!geometry || !Array.isArray(geometry.coordinates)) {
    return null;
  }
  if (geometry.coordinates.length === 0) {
    return null;
  }
  if (geometry.type === 'Polygon') {
    return [geometry.coordinates];
  }
  if (geometry.type === 'MultiPolygon') {
    return geometry.coordinates;
  }
  return null;
};

const hasFiniteBounds = (bounds: BBox2D): boolean => bounds.every(Number.isFinite);

const toBoundedPolygon = (polygon: AreaPolygon): BoundedPolygon | null => {
  const parts = extractPolygonParts(polygon);
  if (!parts) {
    return null;
  }
  const bounds: BBox2D = [Infinity, Infinity, -Infinity, -Infinity];
  const valid = parts.every((rings) => scanPolygonRings(rings, bounds));
  if (!valid || !hasFiniteBounds(bounds)) {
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
  let merged = items[0].bounds;
  for (let i = 1; i < items.length; i += 1) {
    merged = mergeBounds(merged, items[i].bounds);
  }
  return merged;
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

const collectBoundedPolygons = (polygons: AreaPolygon[]): BoundedPolygon[] => {
  const items: BoundedPolygon[] = [];
  for (const polygon of polygons) {
    const bounded = polygon ? toBoundedPolygon(polygon) : null;
    if (bounded) {
      items.push(bounded);
    }
  }
  return items;
};

const findRoot = (parent: number[], index: number): number => {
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

const linkOverlappingNeighbors = (
  items: BoundedPolygon[],
  startIndex: number,
  parent: number[]
): void => {
  const baseBounds = items[startIndex].bounds;
  const maxX = baseBounds[2];
  for (let j = startIndex + 1; j < items.length && items[j].bounds[0] <= maxX; j += 1) {
    if (bboxesOverlap(baseBounds, items[j].bounds)) {
      const rootA = findRoot(parent, startIndex);
      const rootB = findRoot(parent, j);
      parent[rootB] = rootA;
    }
  }
};

const groupOverlappingComponents = (items: BoundedPolygon[]): BoundedPolygon[][] => {
  const parent = items.map((_item, index) => index);
  for (let i = 0; i < items.length; i += 1) {
    linkOverlappingNeighbors(items, i, parent);
  }
  const components = new Map<number, BoundedPolygon[]>();
  for (let i = 0; i < items.length; i += 1) {
    const root = findRoot(parent, i);
    const group = components.get(root) ?? [];
    group.push(items[i]);
    components.set(root, group);
  }
  return Array.from(components.values());
};

/** Unions many polygons into a single feature, tolerating malformed inputs. */
export const unionAll = (polygons: AreaPolygon[]): AreaPolygon | null => {
  const items = collectBoundedPolygons(polygons);
  if (items.length === 0) {
    return null;
  }
  if (items.length === 1) {
    return items[0].polygon;
  }

  // Sort by minX (then minY) for sweep-line connected-component clustering and spatially coherent merges.
  items.sort((a, b) => a.bounds[0] - b.bounds[0] || a.bounds[1] - b.bounds[1]);
  const components = groupOverlappingComponents(items);
  const mergedComponents = components.map((group) => unionBalanced(group).polygon);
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

const buildPolygonFeature = (parts: Position[][][]): AreaPolygon => {
  if (parts.length === 1) {
    return {
      type: 'Feature',
      properties: {},
      geometry: { type: 'Polygon', coordinates: parts[0] },
    };
  }
  return {
    type: 'Feature',
    properties: {},
    geometry: { type: 'MultiPolygon', coordinates: parts },
  };
};

const hasPolygonGeometry = (candidate: AreaPolygon): boolean => {
  const geometry = candidate?.geometry;
  if (!geometry || !Array.isArray(geometry.coordinates)) {
    return false;
  }
  return geometry.type === 'Polygon' || geometry.type === 'MultiPolygon';
};

const filterOverlappingMultiPolygon = (
  targetBounds: BBox2D,
  candidate: AreaPolygon
): AreaPolygon | null => {
  if (!hasPolygonGeometry(candidate)) {
    return null;
  }
  if (candidate.geometry.type !== 'MultiPolygon') {
    return candidate;
  }
  const parts = candidate.geometry.coordinates;
  if (parts.length <= 1) {
    return candidate;
  }
  const overlappingParts = parts.filter((partCoords) => {
    const partBounds = toBoundedPolygon(buildPolygonFeature([partCoords]));
    return !partBounds || bboxesOverlap(targetBounds, partBounds.bounds);
  });
  if (overlappingParts.length === 0) {
    return null;
  }
  return overlappingParts.length < parts.length ? buildPolygonFeature(overlappingParts) : candidate;
};

const areBoundsDisjoint = (
  a: BoundedPolygon | null,
  b: BoundedPolygon | null
): boolean => {
  if (!a || !b) {
    return false;
  }
  return !bboxesOverlap(a.bounds, b.bounds);
};

const intersectAndMeasure = (a: AreaPolygon, b: AreaPolygon): number => {
  try {
    const intersection = intersect(featureCollection([a, b])) as AreaPolygon | null;
    return areaKm2(intersection);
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
  if (areBoundsDisjoint(boundedA, boundedB)) {
    return 0;
  }

  const candidateB = boundedA ? filterOverlappingMultiPolygon(boundedA.bounds, b) : b;
  if (!candidateB) {
    return 0;
  }

  return intersectAndMeasure(a, candidateB);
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

const collectIndexedReports = (
  reports: StormReport[]
): { validReports: IndexedReport[]; maxAbsLat: number } => {
  const validReports: IndexedReport[] = [];
  let maxAbsLat = 0;
  for (const report of reports) {
    const lon = report.longitude;
    const lat = report.latitude;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
      continue;
    }
    maxAbsLat = Math.max(maxAbsLat, Math.abs(lat));
    validReports.push({
      lon,
      lat,
      cosLat: Math.cos(lat * DEG_TO_RAD),
    });
  }
  return { validReports, maxAbsLat };
};

/** Builds a spatial bucket index over reports sized to the neighborhood radius. */
export const buildReportNeighborhoodIndex = (
  reports: StormReport[],
  radiusMiles = SPC_NEIGHBORHOOD_MILES
): ReportNeighborhoodIndex => {
  const latBucketDeg = (radiusMiles / MILES_PER_DEG_LAT) * 1.01;
  const { validReports, maxAbsLat } = collectIndexedReports(reports);
  const boundedMaxLat = Math.min(89, maxAbsLat + latBucketDeg);
  const lonBucketDeg = latBucketDeg / Math.max(Math.cos(boundedMaxLat * DEG_TO_RAD), 0.01);
  const buckets = new Map<number, IndexedReport[]>();

  for (const indexed of validReports) {
    const key = bucketKey(
      Math.floor(indexed.lon / lonBucketDeg),
      Math.floor(indexed.lat / latBucketDeg)
    );
    const bucket = buckets.get(key) ?? [];
    bucket.push(indexed);
    buckets.set(key, bucket);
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
  origin: IndexedReport,
  report: IndexedReport
): number => {
  const dLat = (report.lat - origin.lat) * DEG_TO_RAD;
  const dLon = (report.lon - origin.lon) * DEG_TO_RAD;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const a = sinDLat * sinDLat + sinDLon * sinDLon * origin.cosLat * report.cosLat;
  return 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a))) * TURF_MILES_PER_RADIAN;
};

const NEIGHBOR_BUCKET_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1], [0, -1], [1, -1],
  [-1, 0], [0, 0], [1, 0],
  [-1, 1], [0, 1], [1, 1],
];

const bucketContainsNearbyReport = (
  bucket: IndexedReport[] | undefined,
  origin: IndexedReport,
  radiusMiles: number
): boolean => {
  if (!bucket) {
    return false;
  }
  return bucket.some(
    (report) => sphericalDistanceMiles(origin, report) <= radiusMiles
  );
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

  const origin: IndexedReport = { lon, lat, cosLat: Math.cos(lat * DEG_TO_RAD) };
  const centerBx = Math.floor(lon / index.lonBucketDeg);
  const centerBy = Math.floor(lat / index.latBucketDeg);

  for (const [dx, dy] of NEIGHBOR_BUCKET_OFFSETS) {
    const bucket = index.buckets.get(bucketKey(centerBx + dx, centerBy + dy));
    if (bucketContainsNearbyReport(bucket, origin, index.radiusMiles)) {
      return true;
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
