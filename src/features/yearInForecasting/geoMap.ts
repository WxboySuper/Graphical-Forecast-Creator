/**
 * Real cartographic boundary projection, loader, and bright high-contrast 2D canvas map renderer.
 */
import { getGeoBoundarySource } from '../../config/geoBoundarySources';
import type { MonthlyFocusPoint } from './types';

type CoordinateRing = number[][];

interface GeoFeature {
  properties?: Record<string, unknown>;
  geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: CoordinateRing[] | CoordinateRing[][] } | null;
}

interface GeoCollection {
  features: GeoFeature[];
}

export interface ProjectedBoundaries {
  stateRings: [number, number][][];
  lakeRings: [number, number][][];
  countryRings: [number, number][][];
}

export interface MapRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const MAP_VIEWBOX_WIDTH = 1000;
export const MAP_VIEWBOX_HEIGHT = 640;

const DEG_TO_RAD = Math.PI / 180;
const ALBERS_N = 0.5 * (Math.sin(29.5 * DEG_TO_RAD) + Math.sin(45.5 * DEG_TO_RAD));
const ALBERS_C = Math.cos(29.5 * DEG_TO_RAD) ** 2 + 2 * ALBERS_N * Math.sin(29.5 * DEG_TO_RAD);
const ALBERS_R0 = Math.sqrt(ALBERS_C - 2 * ALBERS_N * Math.sin(37.5 * DEG_TO_RAD)) / ALBERS_N;

const EXCLUDE_NON_CONUS_STATES = /^(Alaska|Hawaii|Puerto Rico)$/;
const KEEP_NORTH_AMERICA = /^(USA|CAN|MEX|United States of America|Canada|Mexico)$/;

let cachedBoundariesPromise: Promise<ProjectedBoundaries> | null = null;

/** Projects (lon, lat) in degrees to CONUS viewport coordinates [x, y]. */
export function projectConusAlbers(lon: number, lat: number): [number, number] {
  const rho = Math.sqrt(Math.max(0, ALBERS_C - 2 * ALBERS_N * Math.sin(lat * DEG_TO_RAD))) / ALBERS_N;
  const theta = ALBERS_N * (lon * DEG_TO_RAD + 96 * DEG_TO_RAD);
  const projectedX = 505 + rho * Math.sin(theta) * 1220;
  const projectedY = 336 - (ALBERS_R0 - rho * Math.cos(theta)) * 1220;
  return [Math.round(projectedX * 100) / 100, Math.round(projectedY * 100) / 100];
}

/** Checks if a coordinate ring intersects the CONUS bounding box. */
function isConusRing(ring: CoordinateRing): boolean {
  return (
    ring.length >= 3 &&
    ring.some(([lon, lat]) => lon >= -129 && lon <= -64 && lat >= 22 && lat <= 52)
  );
}

/** Extracts and projects polygon rings matching a feature predicate. */
function projectRings(collection: GeoCollection, keepFeature: (feature: GeoFeature) => boolean): [number, number][][] {
  const output: [number, number][][] = [];
  for (const feature of collection.features) {
    const geometry = feature.geometry;
    if (!geometry || !keepFeature(feature)) continue;
    const polygons =
      geometry.type === 'Polygon'
        ? [geometry.coordinates as CoordinateRing[]]
        : (geometry.coordinates as CoordinateRing[][]);

    for (const polygon of polygons) {
      for (const ring of polygon) {
        if (isConusRing(ring)) {
          output.push(ring.map(([lon, lat]) => projectConusAlbers(lon, lat)));
        }
      }
    }
  }
  return output;
}

/** Fetches one vendored GeoJSON boundary dataset. */
function fetchBoundaryJson(key: 'usStates' | 'lakes' | 'worldCountries'): Promise<GeoCollection> {
  return fetch(getGeoBoundarySource(key).url).then((response) => {
    if (!response.ok) throw new Error(`${response.status}`);
    return response.json() as Promise<GeoCollection>;
  });
}

/** Loads and caches real CONUS state, lake, and country boundaries from `/geodata`. */
export function loadRealBoundaries(): Promise<ProjectedBoundaries> {
  if (!cachedBoundariesPromise) {
    cachedBoundariesPromise = Promise.all([
      fetchBoundaryJson('usStates'),
      fetchBoundaryJson('lakes'),
      fetchBoundaryJson('worldCountries'),
    ])
      .then(([states, lakes, countries]) => ({
        stateRings: projectRings(states, (feature) => !EXCLUDE_NON_CONUS_STATES.test(String(feature.properties?.name ?? ''))),
        lakeRings: projectRings(lakes, () => true),
        countryRings: projectRings(
          countries,
          (feature) =>
            KEEP_NORTH_AMERICA.test(String(feature.properties?.ADMIN ?? feature.properties?.name ?? '')) ||
            KEEP_NORTH_AMERICA.test(String(feature.properties?.ADM0_A3 ?? '')),
        ),
      }))
      .catch((error: unknown) => {
        cachedBoundariesPromise = null;
        throw error;
      });
  }
  return cachedBoundariesPromise;
}

/** Clears the cached boundary promise for isolated unit tests. */
export const resetBoundariesCacheForTest = (): void => {
  cachedBoundariesPromise = null;
};

type TransformTuple = [number, number, number];

/** Traces a polyline or closed polygon path onto a 2D canvas context. */
function tracePointsPath(
  ctx: CanvasRenderingContext2D,
  points: readonly [number, number][],
  closePath: boolean,
  [scaleFactor, offsetX, offsetY]: TransformTuple,
): void {
  ctx.beginPath();
  points.forEach(([pointX, pointY], pointIndex) => {
    const drawX = offsetX + pointX * scaleFactor;
    const drawY = offsetY + pointY * scaleFactor;
    if (pointIndex === 0) {
      ctx.moveTo(drawX, drawY);
    } else {
      ctx.lineTo(drawX, drawY);
    }
  });
  if (closePath) ctx.closePath();
}

/** Strokes a polyline with optional dash pattern onto a 2D canvas context. */
function strokePolyline(
  ctx: CanvasRenderingContext2D,
  points: readonly [number, number][],
  [strokeStyle, lineWidth, dashPattern]: [string, number, number[]?],
): void {
  ctx.save();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (dashPattern) ctx.setLineDash(dashPattern);
  tracePointsPath(ctx, points, false, [1, 0, 0]);
  ctx.stroke();
  ctx.restore();
}

/** Draws a filled circle with an optional stroke ring. */
function drawMarkerDot(
  ctx: CanvasRenderingContext2D,
  center: [number, number],
  [radius, fillStyle, strokeStyle]: [number, string, string?],
): void {
  ctx.beginPath();
  ctx.arc(center[0], center[1], radius, 0, Math.PI * 2);
  ctx.fillStyle = fillStyle;
  ctx.fill();
  if (strokeStyle) {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }
}

/** Draws projected cartographic land, state borders, and lakes inside a map rectangle. */
function drawBaseGeography(
  ctx: CanvasRenderingContext2D,
  bounds: MapRect,
  boundaries: ProjectedBoundaries,
  xform: TransformTuple,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(bounds.x, bounds.y, bounds.width, bounds.height);
  ctx.clip();

  const layers: ReadonlyArray<[[number, number][][], string | null, string, number]> = [
    [boundaries.countryRings, '#F4F1EA', '#334155', 1.5],
    [boundaries.stateRings, null, '#64748B', 1.1],
    [boundaries.lakeRings, '#CBE0DF', '#475569', 0.9],
  ];
  for (const [rings, fill, stroke, lineWidth] of layers) {
    if (fill) ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    for (const ring of rings) {
      if (ring.length === 0) continue;
      tracePointsPath(ctx, ring, true, xform);
      if (fill) ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Draws real bright-atlas boundaries and monthly centre trajectory onto a 2D canvas rectangle. */
export function drawTrajectoryMap(
  ctx: CanvasRenderingContext2D,
  bounds: MapRect,
  boundaries: ProjectedBoundaries | null,
  centres: readonly MonthlyFocusPoint[],
  activeIdx?: number,
): void {
  const scaleFactor = Math.min(bounds.width / MAP_VIEWBOX_WIDTH, bounds.height / MAP_VIEWBOX_HEIGHT);
  const offsetX = bounds.x + (bounds.width - MAP_VIEWBOX_WIDTH * scaleFactor) / 2;
  const offsetY = bounds.y + (bounds.height - MAP_VIEWBOX_HEIGHT * scaleFactor) / 2;

  ctx.save();
  ctx.fillStyle = '#D5E3E0';
  ctx.fillRect(bounds.x, bounds.y, bounds.width, bounds.height);
  ctx.restore();

  if (boundaries) {
    drawBaseGeography(ctx, bounds, boundaries, [scaleFactor, offsetX, offsetY]);
  }

  const canvasPoints = centres.map((point) => {
    const [projX, projY] = projectConusAlbers(point.lon, point.lat);
    return [offsetX + projX * scaleFactor, offsetY + projY * scaleFactor] as [number, number];
  });
  if (canvasPoints.length === 0) return;

  if (activeIdx !== undefined) {
    const [activeX, activeY] = canvasPoints[activeIdx];
    strokePolyline(ctx, [[bounds.x, activeY], [bounds.x + bounds.width, activeY]], ['rgba(109, 40, 217, 0.42)', 1.5, [6, 6]]);
    strokePolyline(ctx, [[activeX, bounds.y], [activeX, bounds.y + bounds.height]], ['rgba(109, 40, 217, 0.42)', 1.5, [6, 6]]);
    strokePolyline(ctx, canvasPoints, ['rgba(19, 20, 23, 0.24)', 2.2, [5, 5]]);
  }

  const visibleCount = activeIdx !== undefined ? activeIdx + 1 : canvasPoints.length;
  if (visibleCount > 1) {
    strokePolyline(ctx, canvasPoints.slice(0, visibleCount), ['#0F766E', 4.2]);
  }

  const highlightIdx = activeIdx ?? Math.min(6, canvasPoints.length - 1);
  canvasPoints.forEach((coord, pointIndex) => {
    if (pointIndex === highlightIdx) {
      drawMarkerDot(ctx, coord, [17, 'rgba(109,40,217,.22)']);
      drawMarkerDot(ctx, coord, [9, '#6D28D9', '#FFF']);
    } else {
      const visited = activeIdx === undefined || pointIndex < highlightIdx;
      drawMarkerDot(ctx, coord, [5.5, visited ? '#0F766E' : 'rgba(71,85,105,.45)', '#F4F1EA']);
    }
  });
}
