/**
 * Real cartographic boundary projection, loader, and bright high-contrast 2D canvas map renderer.
 */
import { getGeoBoundarySource } from '../../config/geoBoundarySources';
import type { MonthlyFocusPoint } from './types';

type CoordinateRing = number[][];
type Point2D = [number, number];

interface GeoFeature {
  properties?: Record<string, unknown>;
  geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: CoordinateRing[] | CoordinateRing[][] } | null;
}

export interface ProjectedBoundaries {
  stateRings: Point2D[][];
  lakeRings: Point2D[][];
  countryRings: Point2D[][];
}

export interface MapRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const MAP_VIEWBOX_WIDTH = 1000;
export const MAP_VIEWBOX_HEIGHT = 640;

const RAD = Math.PI / 180;
const [ALB_N, ALB_C, ALB_R0] = [0.6028370046288244, 1.351221325417899, 1.3032624269880215];

let cache: Promise<ProjectedBoundaries> | null = null;

/** Projects longitude and latitude in degrees to CONUS Albers viewport coordinates. */
export function projectConusAlbers(lon: number, lat: number): Point2D {
  const rho = Math.sqrt(Math.max(0, ALB_C - 2 * ALB_N * Math.sin(lat * RAD))) / ALB_N;
  const th = ALB_N * (lon + 96) * RAD;
  return [505 + rho * Math.sin(th) * 1220, 336 - (ALB_R0 - rho * Math.cos(th)) * 1220];
}

/** Returns true if any coordinate in a polygon ring falls inside CONUS. */
function ringInsideConus(ring: CoordinateRing): boolean {
  if (ring.length < 3) return false;
  return ring.some(([lon, lat]) => lon >= -129 && lon <= -64 && lat >= 22 && lat <= 52);
}

/** Extracts projected CONUS polygon rings from a single GeoJSON feature. */
function projectFeatureRings(feat: GeoFeature, keep: (feature: GeoFeature) => boolean): Point2D[][] {
  const geom = feat.geometry;
  if (!geom || !keep(feat)) return [];
  const polys = geom.type[0] === 'P' ? [geom.coordinates as CoordinateRing[]] : (geom.coordinates as CoordinateRing[][]);
  const out: Point2D[][] = [];
  for (const poly of polys) {
    for (const ring of poly) {
      if (ringInsideConus(ring)) out.push(ring.map(([lon, lat]) => projectConusAlbers(lon, lat)));
    }
  }
  return out;
}

/** Extracts and projects GeoJSON polygon rings inside CONUS. */
function projectRings(features: GeoFeature[], keep: (feature: GeoFeature) => boolean): Point2D[][] {
  return features.flatMap((feat) => projectFeatureRings(feat, keep));
}

const isConusState = (feat: GeoFeature): boolean =>
  !/^(Alaska|Hawaii|Puerto Rico)$/.test(String(feat.properties?.name ?? ''));

const isNorthAmericaCountry = (feat: GeoFeature): boolean => {
  const props = feat.properties;
  const label = String(props?.ADMIN ?? props?.name ?? props?.ADM0_A3 ?? '');
  return /^(USA|CAN|MEX|United States of America|Canada|Mexico)$/.test(label);
};

/** Loads and caches real CONUS state, lake, and country boundaries from `/geodata`. */
export function loadRealBoundaries(): Promise<ProjectedBoundaries> {
  if (cache) return cache;
  const get = (key: 'usStates' | 'lakes' | 'worldCountries') =>
    fetch(getGeoBoundarySource(key).url).then((resp) => {
      if (!resp.ok) throw new Error(`${resp.status}`);
      return resp.json() as Promise<{ features: GeoFeature[] }>;
    });
  cache = Promise.all([get('usStates'), get('lakes'), get('worldCountries')])
    .then(([st, lk, cn]) => ({
      stateRings: projectRings(st.features, isConusState),
      lakeRings: projectRings(lk.features, () => true),
      countryRings: projectRings(cn.features, isNorthAmericaCountry),
    }))
    .catch((err: unknown) => { cache = null; throw err; });
  return cache;
}

/** Clears cached boundaries for isolated unit tests. */
export const resetBoundariesCacheForTest = (): void => { cache = null; };

interface Transform2D {
  sc: number;
  dx: number;
  dy: number;
}

interface LayerStyle {
  edge: string;
  fill: string | null;
  lw: number;
}

const IDENTITY_TRANSFORM: Transform2D = { sc: 1, dx: 0, dy: 0 };

function tracePoints(ctx: CanvasRenderingContext2D, pts: readonly Point2D[], xf: Transform2D = IDENTITY_TRANSFORM): void {
  ctx.beginPath();
  pts.forEach(([px, py], i) => (i ? ctx.lineTo(xf.dx + px * xf.sc, xf.dy + py * xf.sc) : ctx.moveTo(xf.dx + px * xf.sc, xf.dy + py * xf.sc)));
}

function strokePath(ctx: CanvasRenderingContext2D, color: string, width: number, dash?: number[]): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  if (dash) ctx.setLineDash(dash);
  ctx.stroke();
  if (dash) ctx.setLineDash([]);
}

function drawDot(ctx: CanvasRenderingContext2D, pt: Point2D, style: { r: number; fill: string; edge?: string }): void {
  ctx.beginPath();
  ctx.arc(pt[0], pt[1], style.r, 0, 6.283);
  ctx.fillStyle = style.fill;
  ctx.fill();
  if (style.edge) strokePath(ctx, style.edge, 2.2);
}

function drawLayerRings(ctx: CanvasRenderingContext2D, rings: Point2D[][], style: LayerStyle, xf: Transform2D): void {
  if (style.fill) ctx.fillStyle = style.fill;
  for (const ring of rings) {
    if (!ring.length) continue;
    tracePoints(ctx, ring, xf);
    ctx.closePath();
    if (style.fill) ctx.fill();
    strokePath(ctx, style.edge, style.lw);
  }
}

function drawBoundaryLayers(ctx: CanvasRenderingContext2D, bounds: MapRect, boundaries: ProjectedBoundaries, xf: Transform2D): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(bounds.x, bounds.y, bounds.width, bounds.height);
  ctx.clip();
  drawLayerRings(ctx, boundaries.countryRings, { edge: '#334155', fill: '#F4F1EA', lw: 1.5 }, xf);
  drawLayerRings(ctx, boundaries.stateRings, { edge: '#64748B', fill: null, lw: 1.1 }, xf);
  drawLayerRings(ctx, boundaries.lakeRings, { edge: '#475569', fill: '#CBE0DF', lw: 0.9 }, xf);
  ctx.restore();
}

function drawTrajectoryLines(ctx: CanvasRenderingContext2D, bounds: MapRect, pts: readonly Point2D[], activeIdx?: number): void {
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  if (activeIdx !== undefined) {
    const [ax, ay] = pts[activeIdx];
    ctx.beginPath();
    ctx.moveTo(bounds.x, ay); ctx.lineTo(bounds.x + bounds.width, ay);
    ctx.moveTo(ax, bounds.y); ctx.lineTo(ax, bounds.y + bounds.height);
    strokePath(ctx, 'rgba(109,40,217,.42)', 1.5, [6, 6]);
    tracePoints(ctx, pts);
    strokePath(ctx, 'rgba(19,20,23,.24)', 2.2, [5, 5]);
  }
  const vis = activeIdx !== undefined ? activeIdx + 1 : pts.length;
  if (vis > 1) {
    tracePoints(ctx, pts.slice(0, vis));
    strokePath(ctx, '#0F766E', 4.2);
  }
  ctx.restore();
}

function drawTrajectoryDots(ctx: CanvasRenderingContext2D, pts: readonly Point2D[], activeIdx?: number): void {
  const hl = activeIdx ?? Math.min(6, pts.length - 1);
  pts.forEach((coord, i) => {
    if (i === hl) {
      drawDot(ctx, coord, { r: 17, fill: 'rgba(109,40,217,.22)' });
      drawDot(ctx, coord, { r: 9, fill: '#6D28D9', edge: '#FFF' });
      return;
    }
    const isPast = activeIdx === undefined || i < hl;
    drawDot(ctx, coord, { r: 5.5, fill: isPast ? '#0F766E' : 'rgba(71,85,105,.45)', edge: '#F4F1EA' });
  });
}

export interface TrajectoryMapParams {
  bounds: MapRect;
  boundaries: ProjectedBoundaries | null;
  centres: readonly MonthlyFocusPoint[];
  activeIdx?: number;
}

/** Draws real bright-atlas boundaries and monthly centre trajectory onto a 2D canvas rectangle. */
export function drawTrajectoryMap(
  ctx: CanvasRenderingContext2D,
  { bounds, boundaries, centres, activeIdx }: TrajectoryMapParams,
): void {
  const sc = Math.min(bounds.width / MAP_VIEWBOX_WIDTH, bounds.height / MAP_VIEWBOX_HEIGHT);
  const xf: Transform2D = {
    sc,
    dx: bounds.x + (bounds.width - MAP_VIEWBOX_WIDTH * sc) / 2,
    dy: bounds.y + (bounds.height - MAP_VIEWBOX_HEIGHT * sc) / 2,
  };

  ctx.fillStyle = '#D5E3E0';
  ctx.fillRect(bounds.x, bounds.y, bounds.width, bounds.height);
  if (boundaries) drawBoundaryLayers(ctx, bounds, boundaries, xf);

  const pts = centres.map((it): Point2D => {
    const [px, py] = projectConusAlbers(it.lon, it.lat);
    return [xf.dx + px * xf.sc, xf.dy + py * xf.sc];
  });
  if (!pts.length) return;

  drawTrajectoryLines(ctx, bounds, pts, activeIdx);
  drawTrajectoryDots(ctx, pts, activeIdx);
}
