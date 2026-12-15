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

/** Extracts and projects GeoJSON polygon rings inside CONUS. */
function projectRings(features: GeoFeature[], keep: (feature: GeoFeature) => boolean): Point2D[][] {
  const out: Point2D[][] = [];
  for (const feat of features) {
    const geom = feat.geometry;
    if (!geom || !keep(feat)) continue;
    const polys = geom.type[0] === 'P' ? [geom.coordinates as CoordinateRing[]] : (geom.coordinates as CoordinateRing[][]);
    for (const poly of polys) {
      for (const ring of poly) {
        if (ring.length >= 3 && ring.some(([lon, lat]) => lon >= -129 && lon <= -64 && lat >= 22 && lat <= 52)) {
          out.push(ring.map(([lon, lat]) => projectConusAlbers(lon, lat)));
        }
      }
    }
  }
  return out;
}

/** Loads and caches real CONUS state, lake, and country boundaries from `/geodata`. */
export function loadRealBoundaries(): Promise<ProjectedBoundaries> {
  if (!cache) {
    const get = (key: 'usStates' | 'lakes' | 'worldCountries') =>
      fetch(getGeoBoundarySource(key).url).then((resp) => {
        if (!resp.ok) throw new Error(`${resp.status}`);
        return resp.json() as Promise<{ features: GeoFeature[] }>;
      });
    cache = Promise.all([get('usStates'), get('lakes'), get('worldCountries')])
      .then(([st, lk, cn]) => ({
        stateRings: projectRings(st.features, (it) => !/^(Alaska|Hawaii|Puerto Rico)$/.test(String(it.properties?.name ?? ''))),
        lakeRings: projectRings(lk.features, () => true),
        countryRings: projectRings(cn.features, (it) => /^(USA|CAN|MEX|United States of America|Canada|Mexico)$/.test(String(it.properties?.ADMIN ?? it.properties?.name ?? it.properties?.ADM0_A3 ?? ''))),
      }))
      .catch((err: unknown) => { cache = null; throw err; });
  }
  return cache;
}

/** Clears cached boundaries for isolated unit tests. */
export const resetBoundariesCacheForTest = (): void => { cache = null; };

/** Draws real bright-atlas boundaries and monthly centre trajectory onto a 2D canvas rectangle. */
export function drawTrajectoryMap(
  ctx: CanvasRenderingContext2D,
  bounds: MapRect,
  boundaries: ProjectedBoundaries | null,
  centres: readonly MonthlyFocusPoint[],
  activeIdx?: number,
): void {
  const { x: bx, y: by, width: bw, height: bh } = bounds;
  const sc = Math.min(bw / MAP_VIEWBOX_WIDTH, bh / MAP_VIEWBOX_HEIGHT);
  const ox = bx + (bw - MAP_VIEWBOX_WIDTH * sc) / 2;
  const oy = by + (bh - MAP_VIEWBOX_HEIGHT * sc) / 2;
  const trace = (pts: readonly Point2D[], s = 1, dx = 0, dy = 0) => {
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i ? ctx.lineTo(dx + px * s, dy + py * s) : ctx.moveTo(dx + px * s, dy + py * s)));
  };
  const stroke = (c: string, w: number, dash?: number[]) => {
    ctx.strokeStyle = c; ctx.lineWidth = w;
    if (dash) ctx.setLineDash(dash);
    ctx.stroke();
    if (dash) ctx.setLineDash([]);
  };
  const dot = (px: number, py: number, r: number, fill: string, edge?: string) => {
    ctx.beginPath(); ctx.arc(px, py, r, 0, 6.283); ctx.fillStyle = fill; ctx.fill();
    if (edge) stroke(edge, 2.2);
  };

  ctx.fillStyle = '#D5E3E0';
  ctx.fillRect(bx, by, bw, bh);

  if (boundaries) {
    ctx.save(); ctx.beginPath(); ctx.rect(bx, by, bw, bh); ctx.clip();
    for (const [rings, edge, fill, lw] of [
      [boundaries.countryRings, '#334155', '#F4F1EA', 1.5],
      [boundaries.stateRings, '#64748B', null, 1.1],
      [boundaries.lakeRings, '#475569', '#CBE0DF', 0.9],
    ] as ReadonlyArray<[Point2D[][], string, string | null, number]>) {
      if (fill) ctx.fillStyle = fill;
      for (const ring of rings) {
        if (!ring.length) continue;
        trace(ring, sc, ox, oy); ctx.closePath();
        if (fill) ctx.fill();
        stroke(edge, lw);
      }
    }
    ctx.restore();
  }

  const pts = centres.map((it): Point2D => {
    const [px, py] = projectConusAlbers(it.lon, it.lat);
    return [ox + px * sc, oy + py * sc];
  });
  if (!pts.length) return;

  ctx.save(); ctx.lineCap = ctx.lineJoin = 'round';
  if (activeIdx !== undefined) {
    const [ax, ay] = pts[activeIdx];
    ctx.beginPath(); ctx.moveTo(bx, ay); ctx.lineTo(bx + bw, ay); ctx.moveTo(ax, by); ctx.lineTo(ax, by + bh);
    stroke('rgba(109,40,217,.42)', 1.5, [6, 6]);
    trace(pts); stroke('rgba(19,20,23,.24)', 2.2, [5, 5]);
  }
  const vis = activeIdx !== undefined ? activeIdx + 1 : pts.length;
  if (vis > 1) { trace(pts.slice(0, vis)); stroke('#0F766E', 4.2); }
  ctx.restore();

  const hl = activeIdx ?? Math.min(6, pts.length - 1);
  pts.forEach(([px, py], i) => {
    if (i === hl) { dot(px, py, 17, 'rgba(109,40,217,.22)'); dot(px, py, 9, '#6D28D9', '#FFF'); }
    else dot(px, py, 5.5, activeIdx === undefined || i < hl ? '#0F766E' : 'rgba(71,85,105,.45)', '#F4F1EA');
  });
}
