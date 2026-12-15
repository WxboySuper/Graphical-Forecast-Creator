/**
 * Real cartographic boundary projection, loader, and shared 2D canvas map renderer.
 */
import { getGeoBoundarySource } from '../../config/geoBoundarySources';
import type { MonthlyFocusPoint } from './types';

type Ring = number[][];
interface GeoFeature { properties?: Record<string, unknown>; geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: Ring[] | Ring[][] } | null; }
interface GeoCollection { features: GeoFeature[]; }
export interface ProjectedBoundaries { stateRings: [number, number][][]; lakeRings: [number, number][][]; countryRings: [number, number][][]; }

export const MAP_VIEWBOX_WIDTH = 1000;
export const MAP_VIEWBOX_HEIGHT = 640;

const RAD = Math.PI / 180, N = 0.5 * (Math.sin(29.5 * RAD) + Math.sin(45.5 * RAD));
const C = Math.cos(29.5 * RAD) ** 2 + 2 * N * Math.sin(29.5 * RAD);
const R0 = Math.sqrt(C - 2 * N * Math.sin(37.5 * RAD)) / N;

/** Projects (lon, lat) in degrees to CONUS viewport coordinates [x, y]. */
export function projectConusAlbers(lon: number, lat: number): [number, number] {
  const rho = Math.sqrt(Math.max(0, C - 2 * N * Math.sin(lat * RAD))) / N, th = N * (lon * RAD + 96 * RAD);
  return [Math.round((505 + rho * Math.sin(th) * 1220) * 100) / 100, Math.round((336 - (R0 - rho * Math.cos(th)) * 1220) * 100) / 100];
}

function projectRings(col: GeoCollection, keep: (f: GeoFeature) => boolean): [number, number][][] {
  const out: [number, number][][] = [];
  for (const f of col.features) {
    const g = f.geometry;
    if (!g || !keep(f)) continue;
    for (const poly of g.type === 'Polygon' ? [g.coordinates as Ring[]] : (g.coordinates as Ring[][])) {
      for (const ring of poly) {
        if (ring.length >= 3 && ring.some(([lon, lat]) => lon >= -129 && lon <= -64 && lat >= 22 && lat <= 52)) {
          out.push(ring.map(([lon, lat]) => projectConusAlbers(lon, lat)));
        }
      }
    }
  }
  return out;
}

const EXCLUDE_ST = /^(Alaska|Hawaii|Puerto Rico)$/;
const KEEP_NA = /^(USA|CAN|MEX|United States of America|Canada|Mexico)$/;
let cache: Promise<ProjectedBoundaries> | null = null;
const getGeo = (k: 'usStates' | 'lakes' | 'worldCountries') =>
  fetch(getGeoBoundarySource(k).url).then((r) => { if (!r.ok) throw Error(`${r.status}`); return r.json() as Promise<GeoCollection>; });

/** Loads and caches real CONUS state, lake, and country boundaries from `/geodata`. */
export function loadRealBoundaries(): Promise<ProjectedBoundaries> {
  return cache ??= Promise.all([getGeo('usStates'), getGeo('lakes'), getGeo('worldCountries')])
    .then(([st, lk, co]) => ({
      stateRings: projectRings(st, (f) => !EXCLUDE_ST.test(String(f.properties?.name ?? ''))),
      lakeRings: projectRings(lk, () => true),
      countryRings: projectRings(co, (f) => KEEP_NA.test(String(f.properties?.ADMIN ?? f.properties?.name ?? '')) || KEEP_NA.test(String(f.properties?.ADM0_A3 ?? ''))),
    }))
    .catch((e) => { cache = null; throw e; });
}

export const resetBoundariesCacheForTest = (): void => { cache = null; };

/** Draws real boundaries + monthly centre trajectory onto any 2D canvas rectangle. */
export function drawTrajectoryMap(
  ctx: CanvasRenderingContext2D,
  box: { x: number; y: number; width: number; height: number },
  b: ProjectedBoundaries | null,
  centres: readonly MonthlyFocusPoint[],
  activeIdx?: number,
): void {
  const sc = Math.min(box.width / MAP_VIEWBOX_WIDTH, box.height / MAP_VIEWBOX_HEIGHT);
  const ox = box.x + (box.width - MAP_VIEWBOX_WIDTH * sc) / 2, oy = box.y + (box.height - MAP_VIEWBOX_HEIGHT * sc) / 2;
  const go = (arr: [number, number][], close?: boolean, s = 1, dx = 0, dy = 0) => {
    ctx.beginPath();
    arr.forEach(([x, y], i) => (i ? ctx.lineTo(dx + x * s, dy + y * s) : ctx.moveTo(dx + x * s, dy + y * s)));
    if (close) ctx.closePath();
  };

  if (b) {
    ctx.save(); ctx.beginPath(); ctx.rect(box.x, box.y, box.width, box.height); ctx.clip();
    ([
      [b.countryRings, '#142336', 'rgba(148,163,184,0.35)', 1.25],
      [b.stateRings, 0, 'rgba(148,163,184,0.42)', 1],
      [b.lakeRings, '#0a1420', 'rgba(56,189,248,0.28)', 0.9],
    ] as const).forEach(([rings, fill, st, lw]) => {
      if (fill) ctx.fillStyle = fill;
      ctx.strokeStyle = st; ctx.lineWidth = lw;
      for (const r of rings) if (r.length) { go(r, true, sc, ox, oy); if (fill) ctx.fill(); ctx.stroke(); }
    });
    ctx.restore();
  }

  const pts = centres.map((p) => { const [px, py] = projectConusAlbers(p.lon, p.lat); return [ox + px * sc, oy + py * sc] as [number, number]; });
  if (!pts.length) return;
  const strokeLine = (arr: [number, number][], st: string, lw: number, dash?: number[]) => {
    ctx.save(); ctx.strokeStyle = st; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (dash) ctx.setLineDash(dash);
    go(arr); ctx.stroke(); ctx.restore();
  };

  if (activeIdx !== undefined) {
    const [ax, ay] = pts[activeIdx];
    strokeLine([[box.x, ay], [box.x + box.width, ay]], 'rgba(56,189,248,0.38)', 1.4, [6, 6]);
    strokeLine([[ax, box.y], [ax, box.y + box.height]], 'rgba(56,189,248,0.38)', 1.4, [6, 6]);
    strokeLine(pts, 'rgba(148,163,184,0.35)', 2.2, [5, 5]);
  }
  const end = activeIdx !== undefined ? activeIdx + 1 : pts.length;
  if (end > 1) strokeLine(pts.slice(0, end), '#38bdf8', 4);

  const hi = activeIdx ?? 6;
  pts.forEach(([x, y], i) => {
    const drawDot = (r: number, fill: string, st?: string) => {
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
      if (st) { ctx.strokeStyle = st; ctx.lineWidth = 2; ctx.stroke(); }
    };
    if (i === hi && activeIdx !== undefined) drawDot(16, 'rgba(56,189,248,0.24)');
    drawDot(i === hi ? 8.5 : 5, i === hi ? '#fff' : (activeIdx === undefined || i < hi ? '#38bdf8' : 'rgba(148,163,184,0.45)'), '#0a1420');
  });
}
