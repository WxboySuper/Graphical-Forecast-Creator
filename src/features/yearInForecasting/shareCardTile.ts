/** Draws one offset-print map tile on the share card: real boundaries, the year trail, and a focus dot. */
import { YIF_COLORS } from './brand';
import type { FocusStop } from './derive';
import type { LonLat } from './fixtures';
import { worldFromLonLat, type BaseMapPaths, type MapPoint } from './mapProjection';
import { drawText, fillRect, measureText, type Ctx } from './shareCardPaint';

export interface TileSpec {
  x: number;
  y: number;
  width: number;
  height: number;
  centre: LonLat;
  zoom: number;
  focusMonth: number;
  map: BaseMapPaths | null;
  stops: FocusStop[];
  label: string;
  sublabel: string;
  /** Colour of the hard offset block behind the tile. */
  accent?: string;
}

interface TileFrame {
  spec: TileSpec;
  camera: MapPoint;
  scale: number;
}

interface ScreenPoint {
  x: number;
  y: number;
}

/** Camera centre, scale, and spec for one tile. */
const tileFrameFor = ({ spec }: { spec: TileSpec }): TileFrame => ({
  spec,
  camera: worldFromLonLat(spec.centre.lon, spec.centre.lat),
  scale: (spec.width / 1000) * spec.zoom,
});

/** Projects a world point into card pixels. */
const tilePoint = ({ frame, point }: { frame: TileFrame; point: MapPoint }): ScreenPoint => ({
  x: frame.spec.x + frame.spec.width / 2 + (point.x - frame.camera.x) * frame.scale,
  y: frame.spec.y + frame.spec.height / 2 + (point.y - frame.camera.y) * frame.scale,
});

/** Projects one focus stop into card pixels. */
const stopPoint = ({ frame, stop }: { frame: TileFrame; stop: FocusStop }): ScreenPoint =>
  tilePoint({ frame, point: worldFromLonLat(stop.lon, stop.lat) });

/** Hard offset colour block behind the tile, like a misregistered print plate. */
const paintTileOffset = ({ ctx, spec }: { ctx: Ctx; spec: TileSpec }): void => {
  const offset = Math.max(7, Math.round(spec.width * 0.018));
  fillRect(ctx, {
    x: spec.x + offset,
    y: spec.y + offset,
    width: spec.width,
    height: spec.height,
    fill: spec.accent ?? YIF_COLORS.lime,
  });
};

/** Real country, lake, and state boundaries inside a tile. */
const paintTileMap = ({ ctx, spec, frame }: { ctx: Ctx; spec: TileSpec; frame: TileFrame }): void => {
  const { map } = spec;
  if (!map) return;
  const originX = spec.x + spec.width / 2 - frame.camera.x * frame.scale;
  const originY = spec.y + spec.height / 2 - frame.camera.y * frame.scale;
  ctx.save();
  ctx.translate(originX, originY);
  ctx.scale(frame.scale, frame.scale);
  ctx.lineJoin = 'round';
  const countries = new Path2D(map.countries);
  ctx.fillStyle = YIF_COLORS.land;
  ctx.fill(countries);
  if (map.lakes) {
    ctx.fillStyle = YIF_COLORS.lake;
    ctx.fill(new Path2D(map.lakes));
  }
  ctx.strokeStyle = YIF_COLORS.countryLine;
  ctx.lineWidth = 1.5 / frame.scale;
  ctx.stroke(countries);
  ctx.strokeStyle = YIF_COLORS.stateLine;
  ctx.lineWidth = 1.6 / frame.scale;
  ctx.stroke(new Path2D(map.states));
  ctx.restore();
};

/** Traces the projected trail polyline on the target path. */
const traceTrail = ({ ctx, points, offsetX = 0, offsetY = 0 }: { ctx: Ctx; points: ScreenPoint[]; offsetX?: number; offsetY?: number }): void => {
  ctx.beginPath();
  points.forEach((point, index) => {
    const px = point.x + offsetX;
    const py = point.y + offsetY;
    if (index === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
};

/** Year trail line with a lime ghost plate offset behind the magenta line. */
const paintTileTrail = ({ ctx, frame, stops }: { ctx: Ctx; frame: TileFrame; stops: FocusStop[] }): void => {
  if (stops.length < 2) return;
  const points = stops.map((stop) => stopPoint({ frame, stop }));
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  traceTrail({ ctx, points, offsetX: 7, offsetY: 5 });
  ctx.strokeStyle = YIF_COLORS.lime;
  ctx.lineWidth = 4.5;
  ctx.stroke();
  traceTrail({ ctx, points });
  ctx.strokeStyle = YIF_COLORS.magenta;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();
};

/** Marker for the tile's own month: lime plate, ink ring, magenta centre. */
const paintFocusMarker = ({ ctx, point }: { ctx: Ctx; point: ScreenPoint }): void => {
  ctx.beginPath();
  ctx.arc(point.x, point.y, 18, 0, Math.PI * 2);
  ctx.fillStyle = YIF_COLORS.lime;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(point.x, point.y, 11, 0, Math.PI * 2);
  ctx.fillStyle = YIF_COLORS.paperLift;
  ctx.fill();
  ctx.strokeStyle = YIF_COLORS.ink;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(point.x, point.y, 5, 0, Math.PI * 2);
  ctx.fillStyle = YIF_COLORS.magenta;
  ctx.fill();
};

/** Small ink marker for the other months. */
const paintPlainMarker = ({ ctx, point }: { ctx: Ctx; point: ScreenPoint }): void => {
  ctx.beginPath();
  ctx.arc(point.x, point.y, 4, 0, Math.PI * 2);
  ctx.fillStyle = YIF_COLORS.ink;
  ctx.globalAlpha = 0.72;
  ctx.fill();
  ctx.globalAlpha = 1;
};

/** Focus marker for the tile's month and plain markers for the rest. */
const paintTileStops = ({
  ctx,
  frame,
  stops,
  focusMonth,
}: {
  ctx: Ctx;
  frame: TileFrame;
  stops: FocusStop[];
  focusMonth: number;
}): void => {
  stops.forEach((stop) => {
    const point = stopPoint({ frame, stop });
    if (stop.month === focusMonth) paintFocusMarker({ ctx, point });
    else paintPlainMarker({ ctx, point });
  });
};

/** Square ink label plate with the month and centre latitude. */
const paintTileLabel = ({
  ctx,
  position,
  label,
  sublabel,
}: {
  ctx: Ctx;
  position: ScreenPoint;
  label: string;
  sublabel: string;
}): void => {
  const style = { size: 16, weight: 600, family: 'mono', tracking: 1.2 } as const;
  const text = `${label} · ${sublabel}`;
  const plateWidth = measureText(ctx, { text, x: 0, y: 0, ...style }) + 24;
  fillRect(ctx, {
    x: position.x + 12,
    y: position.y + 12,
    width: plateWidth,
    height: 32,
    fill: YIF_COLORS.ink,
  });
  drawText(ctx, { text, x: position.x + 24, y: position.y + 33, ...style, color: YIF_COLORS.bone });
};

/** Draws a square, paper-backed map tile with an offset plate, real map, trail, and ink label. */
export const drawMapTile = ({ ctx, spec }: { ctx: Ctx; spec: TileSpec }): void => {
  const frame = tileFrameFor({ spec });
  paintTileOffset({ ctx, spec });
  ctx.save();
  ctx.beginPath();
  ctx.rect(spec.x, spec.y, spec.width, spec.height);
  ctx.clip();
  fillRect(ctx, { x: spec.x, y: spec.y, width: spec.width, height: spec.height, fill: YIF_COLORS.paperLift });
  paintTileMap({ ctx, spec, frame });
  paintTileTrail({ ctx, frame, stops: spec.stops });
  paintTileStops({ ctx, frame, stops: spec.stops, focusMonth: spec.focusMonth });
  paintTileLabel({
    ctx,
    position: { x: spec.x, y: spec.y },
    label: spec.label,
    sublabel: spec.sublabel,
  });
  ctx.restore();
  ctx.strokeStyle = YIF_COLORS.ink;
  ctx.lineWidth = 3;
  ctx.strokeRect(spec.x + 1.5, spec.y + 1.5, spec.width - 3, spec.height - 3);
};
