/**
 * File: src/components/Map/invalidGeometryCause.ts
 * Purpose: Names why the map refused a stored geometry, without exposing coordinates.
 */

import type { Geometry, Position } from "geojson";

export type InvalidGeometryCause = {
  cause: string;
  geometryType: string;
};

/** True for a lon/lat pair that stays finite after Web Mercator projection. */
const isProjectablePosition = (value: unknown): value is Position =>
  Array.isArray(value)
  && value.length >= 2
  && Number.isFinite(value[0])
  && Number.isFinite(value[1])
  && Math.abs(value[1] as number) < 90;

/** Returns every polygon ring; other geometry types have none. */
const listRings = (geometry: Geometry): unknown[] => {
  if (geometry.type === "Polygon") return geometry.coordinates;
  if (geometry.type === "MultiPolygon") return geometry.coordinates.flat(1);
  return [];
};

/** Flattens nested coordinate arrays into their individual positions. */
const listPositions = (value: unknown): unknown[] =>
  Array.isArray(value) && Array.isArray(value[0])
    ? value.flatMap(listPositions)
    : [value];

/** Names what is wrong with a ring, or null when it is long enough and closed. */
const findRingProblem = (ring: unknown): string | null => {
  if (!Array.isArray(ring) || ring.length < 4) return "short-ring";
  const first = ring[0] as Position;
  const last = ring[ring.length - 1] as Position;
  return first[0] === last[0] && first[1] === last[1] ? null : "unclosed-ring";
};

/** Picks the first matching cause, checking coordinates before ring structure. */
const findCause = (geometry: Geometry): string => {
  const coordinates = (geometry as { coordinates?: unknown }).coordinates;
  if (!Array.isArray(coordinates) || coordinates.length === 0) return "empty-coordinates";
  if (!listPositions(coordinates).every(isProjectablePosition)) return "bad-position";
  return listRings(geometry).map(findRingProblem).find(Boolean) ?? "unreadable";
};

/** Classifies a rejected geometry so reports can be grouped and deduplicated. */
export const describeInvalidGeometry = (
  geometry: Geometry | null | undefined,
): InvalidGeometryCause => {
  if (!geometry) return { cause: "missing-geometry", geometryType: "none" };
  try {
    return { cause: findCause(geometry), geometryType: String(geometry.type) };
  } catch {
    return { cause: "unreadable", geometryType: String(geometry.type) };
  }
};
