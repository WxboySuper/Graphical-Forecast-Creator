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

/** Returns true when a coordinate position is finite but outside longitude/latitude bounds. */
const isOutOfRangePosition = (leaf: unknown[]): boolean => {
  const [longitude, latitude] = leaf;
  return (typeof longitude === 'number' && Number.isFinite(longitude) && Math.abs(longitude) > 180)
    || (typeof latitude === 'number' && Number.isFinite(latitude) && Math.abs(latitude) > 90);
};

/** Returns true for a non-null, non-array object. */
const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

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

/** Recursively walks a nested coordinate tree, charging positions against a shared budget. */
const walkCoordinates = (value: unknown, budget: CoordinateBudget): void => {
  if (budget.remaining <= 0) return;
  if (!Array.isArray(value)) return;

  if (value.length > 0 && Array.isArray(value[0])) {
    value.forEach((child) => walkCoordinates(child, budget));
    return;
  }

  if (value.length < 2) {
    budget.hasInvalidPosition = true;
  }
  for (const item of value) {
    if (typeof item !== 'number') {
      budget.hasInvalidPosition = true;
    } else if (!Number.isFinite(item)) {
      budget.hasNonFinite = true;
    }
  }
  if (!budget.hasOutOfRange && isOutOfRangePosition(value)) {
    budget.hasOutOfRange = true;
  }
  budget.remaining -= value.length;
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

/** Validates one polygon's linear rings for minimum length and closure. */
function validatePolygonRings(coordinates: unknown): ImportValidationResult | null {
  if (!Array.isArray(coordinates)) {
    return fail('Forecast geometry polygon coordinates are invalid.');
  }
  for (const ring of coordinates) {
    if (!Array.isArray(ring)) {
      return fail('Forecast geometry contains an invalid polygon ring.');
    }
    if (ring.length < 4) {
      return fail('Forecast geometry contains a polygon ring with fewer than 4 positions.');
    }
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (
      !Array.isArray(first)
      || !Array.isArray(last)
      || first.length < 2
      || last.length < 2
      || first[0] !== last[0]
      || first[1] !== last[1]
    ) {
      return fail('Forecast geometry contains an unclosed polygon ring.');
    }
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

/** Validates one geometry's shape, descending into collection children. */
function inspectGeometry(
  value: unknown,
  allowedTypes?: ReadonlySet<string>,
): ImportValidationResult | null {
  if (!isPlainObject(value)) {
    return fail('Forecast geometry is not a valid object.');
  }

  const geometry = value as { type?: unknown; coordinates?: unknown; geometries?: unknown };
  if (
    typeof geometry.type !== 'string'
    || !SUPPORTED_GEOMETRY_TYPES.has(geometry.type)
    || (allowedTypes !== undefined && !allowedTypes.has(geometry.type))
  ) {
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
