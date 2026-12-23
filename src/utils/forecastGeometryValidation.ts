/**
 * Forecast geometry validation helpers. It checks coordinate counts, nesting,
 * and geometry shape before imported or edited features enter forecast state.
 */
import type { Feature, Geometry } from 'geojson';
import { MAX_ARRAY_ITEMS, fail, type ImportValidationResult } from './forecastValidationTypes';

/** Maximum coordinate positions per geometry. */
export const MAX_COORDINATE_POSITIONS = 500_000;

const SUPPORTED_GEOMETRY_TYPES = new Set<string>([
  'Point',
  'MultiPoint',
  'LineString',
  'MultiLineString',
  'Polygon',
  'MultiPolygon',
  'GeometryCollection',
]);

const OUTLOOK_GEOMETRY_TYPES = new Set<string>(['Polygon', 'MultiPolygon']);

/** Returns true for a finite numeric coordinate value. */
const isFiniteNumber = (value: unknown): value is number => {
  if (typeof value !== 'number') return false;
  return Number.isFinite(value);
};

/** Returns true when a finite coordinate component exceeds its longitude or latitude bound. */
const exceedsBound = (value: unknown, bound: number): boolean => {
  if (!isFiniteNumber(value)) return false;
  return Math.abs(value) > bound;
};

/** Returns true when a coordinate position is finite but outside longitude/latitude bounds. */
const isOutOfRangePosition = (leaf: unknown[]): boolean => {
  if (exceedsBound(leaf[0], 180)) return true;
  return exceedsBound(leaf[1], 90);
};

/** Returns true for a non-null, non-array object. */
const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (!value) return false;
  if (typeof value !== 'object') return false;
  return !Array.isArray(value);
};

/** Returns true when a polygon position is a flat array of at least two numbers. */
const isCoordinatePosition = (value: unknown): value is unknown[] => {
  if (!Array.isArray(value)) return false;
  if (value.length < 2) return false;
  return value.every(isFiniteNumber);
};

/**
 * Coordinate budget shared by one geometry and every child of its collection.
 * A GeometryCollection must not hand each child its own full allowance, or a
 * crafted import can hide any number of positions behind one collection.
 */
interface CoordinateBudget {
  remaining: number;
  hasNonFinite: boolean;
  hasInvalidPosition: boolean;
  hasOutOfRange: boolean;
}

/** Marks a coordinate leaf item's validity or finiteness problems. */
const markCoordinateItem = (item: unknown, budget: CoordinateBudget): void => {
  if (typeof item !== 'number') {
    budget.hasInvalidPosition = true;
    return;
  }
  if (!Number.isFinite(item)) {
    budget.hasNonFinite = true;
  }
};

/** Marks out-of-range positions once, keeping the first failure state. */
const markOutOfRange = (value: unknown[], budget: CoordinateBudget): void => {
  if (budget.hasOutOfRange) return;
  if (isOutOfRangePosition(value)) {
    budget.hasOutOfRange = true;
  }
};

/** Charges and validates one flat coordinate leaf. */
const markCoordinateLeaf = (value: unknown[], budget: CoordinateBudget): void => {
  if (value.length < 2) {
    budget.hasInvalidPosition = true;
  }
  for (const item of value) {
    markCoordinateItem(item, budget);
  }
  markOutOfRange(value, budget);
  budget.remaining -= value.length;
};

/** Returns true when the coordinate list contains nested coordinate arrays. */
const isNestedCoordinateList = (value: unknown[]): boolean => {
  if (value.length === 0) return false;
  return Array.isArray(value[0]);
};

/** Walks one child of a nested coordinate list, rejecting non-array entries. */
const walkCoordinateChild = (child: unknown, budget: CoordinateBudget): void => {
  if (!Array.isArray(child)) {
    budget.hasInvalidPosition = true;
    return;
  }
  walkCoordinates(child, budget);
};

/** Recursively walks a nested coordinate tree, charging positions against a shared budget. */
const walkCoordinates = (value: unknown, budget: CoordinateBudget): void => {
  if (budget.remaining <= 0) return;
  if (!Array.isArray(value)) {
    budget.hasInvalidPosition = true;
    return;
  }
  if (isNestedCoordinateList(value)) {
    value.forEach((child) => walkCoordinateChild(child, budget));
    return;
  }
  markCoordinateLeaf(value, budget);
};

/**
 * Charges a geometry's coordinate positions against the shared budget.
 * GeometryCollection children draw from the same budget as their parent.
 */
const chargeCoordinates = (geometry: Geometry, budget: CoordinateBudget): void => {
  if (budget.remaining <= 0) return;
  if (geometry.type === 'GeometryCollection') {
    geometry.geometries.forEach((child) => chargeCoordinates(child, budget));
    return;
  }
  walkCoordinates((geometry as { coordinates?: unknown }).coordinates, budget);
};

/** Validates that every ring position is a flat numeric coordinate pair or triple. */
const validateRingPositions = (ring: unknown[]): ImportValidationResult | null => {
  for (const position of ring) {
    if (!isCoordinatePosition(position)) {
      return fail('Forecast geometry contains an invalid coordinate position.');
    }
  }
  return null;
};

/** Returns true when both ring endpoints have the same longitude and latitude. */
const hasMatchingRingEndpoints = (ring: unknown[]): boolean => {
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (!isCoordinatePosition(first)) return false;
  if (!isCoordinatePosition(last)) return false;
  if (first[0] !== last[0]) return false;
  return first[1] === last[1];
};

/** Validates one polygon linear ring for length, closure, and valid positions. */
function validatePolygonRing(ring: unknown): ImportValidationResult | null {
  if (!Array.isArray(ring)) {
    return fail('Forecast geometry contains an invalid polygon ring.');
  }
  if (ring.length < 4) {
    return fail('Forecast geometry contains a polygon ring with fewer than 4 positions.');
  }
  if (!hasMatchingRingEndpoints(ring)) {
    return fail('Forecast geometry contains an unclosed polygon ring.');
  }
  return validateRingPositions(ring);
}

/** Validates one polygon's linear rings for minimum length and closure. */
function validatePolygonRings(coordinates: unknown): ImportValidationResult | null {
  if (!Array.isArray(coordinates)) {
    return fail('Forecast geometry polygon coordinates are invalid.');
  }
  for (const ring of coordinates) {
    const result = validatePolygonRing(ring);
    if (result) return result;
  }
  return null;
}

/** Validates a Polygon or MultiPolygon coordinate structure. */
function validatePolygonGeometry(type: string, coordinates: unknown): ImportValidationResult | null {
  if (type === 'Polygon') {
    return validatePolygonRings(coordinates);
  }
  if (!Array.isArray(coordinates)) {
    return fail('Forecast geometry MultiPolygon coordinates are invalid.');
  }
  for (const polygon of coordinates) {
    const result = validatePolygonRings(polygon);
    if (result) return result;
  }
  return null;
}

/** Validates the child geometries of a GeometryCollection. */
function validateGeometryCollection(geometries: unknown): ImportValidationResult | null {
  if (!Array.isArray(geometries) || geometries.length > MAX_ARRAY_ITEMS) {
    return fail('Forecast geometry collection is invalid or too large.');
  }
  for (const child of geometries) {
    const childResult = inspectGeometry(child);
    if (childResult) return childResult;
  }
  return null;
}

/** Returns true when the geometry type is supported and permitted by the caller. */
const isAllowedGeometryType = (
  type: unknown,
  allowedTypes?: ReadonlySet<string>,
): type is string => {
  if (typeof type !== 'string') return false;
  if (!SUPPORTED_GEOMETRY_TYPES.has(type)) return false;
  if (allowedTypes === undefined) return true;
  return allowedTypes.has(type);
};

/** Validates one geometry's shape, descending into collection children. */
function inspectGeometry(
  value: unknown,
  allowedTypes?: ReadonlySet<string>,
): ImportValidationResult | null {
  if (!isPlainObject(value)) {
    return fail('Forecast geometry is not a valid object.');
  }

  const geometry = value as { type?: unknown; coordinates?: unknown; geometries?: unknown };
  if (!isAllowedGeometryType(geometry.type, allowedTypes)) {
    return fail(`Forecast geometry uses unsupported type "${String(geometry.type)}".`);
  }

  if (geometry.type === 'GeometryCollection') {
    return validateGeometryCollection(geometry.geometries);
  }

  if (!Array.isArray(geometry.coordinates)) {
    return fail(`Forecast geometry "${geometry.type}" is missing coordinates.`);
  }

  return null;
}

/** Validates polygon ring structure across one geometry and any collection children. */
function validatePolygonStructure(value: unknown): ImportValidationResult | null {
  const geometry = value as { type: string; coordinates?: unknown; geometries?: unknown };
  if (geometry.type === 'GeometryCollection') {
    for (const child of geometry.geometries as unknown[]) {
      const result = validatePolygonStructure(child);
      if (result) return result;
    }
    return null;
  }
  if (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon') {
    return validatePolygonGeometry(geometry.type, geometry.coordinates);
  }
  return null;
}

/** Validates one GeoJSON geometry object against supported types and coordinate bounds. */
export function validateGeometry(
  value: unknown,
  allowedTypes?: ReadonlySet<string>,
): ImportValidationResult | null {
  const shapeResult = inspectGeometry(value, allowedTypes);
  if (shapeResult) return shapeResult;

  const budget: CoordinateBudget = {
    remaining: MAX_COORDINATE_POSITIONS,
    hasNonFinite: false,
    hasInvalidPosition: false,
    hasOutOfRange: false,
  };
  chargeCoordinates(value as Geometry, budget);

  if (budget.hasNonFinite) {
    return fail('Forecast geometry contains a non-finite coordinate.');
  }
  if (budget.hasInvalidPosition) {
    return fail('Forecast geometry contains an invalid coordinate position.');
  }
  if (budget.hasOutOfRange) {
    return fail('Forecast geometry contains an out-of-range coordinate.');
  }
  if (budget.remaining <= 0) {
    return fail('Forecast geometry contains too many coordinates.');
  }
  return validatePolygonStructure(value);
}

/** Validates one serialized outlook feature and its geometry. */
// @codescene(disable:"Complex Method", disable:"Complex Conditional")
export const validateFeature = (value: unknown): ImportValidationResult | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return fail('Forecast feature is not a valid object.');
  }

  const feature = value as Feature;
  if (feature.type !== 'Feature') {
    return fail('Forecast geometry entry is missing "type": "Feature".');
  }

  const geometryResult = validateGeometry(feature.geometry, OUTLOOK_GEOMETRY_TYPES);
  if (geometryResult) return geometryResult;

  const properties = feature.properties;
  if (properties !== null && properties !== undefined && (typeof properties !== 'object' || Array.isArray(properties))) {
    return fail('Forecast feature properties are invalid.');
  }

  return null;
};
