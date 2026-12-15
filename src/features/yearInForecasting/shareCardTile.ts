/** Draws one framed map tile on the share card: real boundaries, the year trail, and a focus dot. */
import { YIF_COLORS } from './brand';
import type { FocusStop } from './derive';
import type { LonLat } from './fixtures';
import { worldFromLonLat, type BaseMapPaths, type MapPoint } from './mapProjection';
import { drawText, fillRoundRect, measureText, type Ctx } from './shareCardPaint';

export interface TileSpec {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  centre: LonLat;
  zoom: number;
  focusMonth: number;
  map: BaseMapPaths | null;
  stops: FocusStop[];
  label: string;
  sublabel: string;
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

/** Projects a world point into tile-local pixels. */
const tilePoint = ({ frame, point }: { frame: TileFrame; point: MapPoint }): ScreenPoint => ({
  x: frame.spec.x + frame.spec.width / 2 + (point.x - frame.camera.x) * frame.scale,
  y: frame.spec.y + frame.spec.height / 2 + (point.y - frame.camera.y) * frame.scale,
});

/** Projects one focus stop into tile-local pixels. */
const stopPoint = ({ frame, stop }: { frame: TileFrame; stop: FocusStop }): ScreenPoint =>
  tilePoint({ frame, point: worldFromLonLat(stop.lon, stop.lat) });

/** Soft drop shading under a map tile. */
const paintTileShadow = ({ ctx, spec }: { ctx: Ctx; spec: TileSpec }): void => {
  ctx.save();
  ctx.shadowColor = 'rgba(2, 8, 16, 0.65)';
  ctx.shadowBlur = 44;
  ctx.shadowOffsetY = 20;
  fillRoundRect(ctx, { x: spec.x, y: spec.y, width: spec.width, height: spec.height, radius: spec.radius, fill: '#0d2238' });
  ctx.restore();
};

/** Base gradient and centre glow of a map tile. */
const paintTileSurface = ({ ctx, spec }: { ctx: Ctx; spec: TileSpec }): void => {
  const base = ctx.createLinearGradient(spec.x, spec.y, spec.x + spec.width, spec.y + spec.height);
  base.addColorStop(0, '#12304c');
  base.addColorStop(1, '#0a1c30');
  ctx.fillStyle = base;
  ctx.fillRect(spec.x, spec.y, spec.width, spec.height);

  const centreX = spec.x + spec.width / 2;
  const centreY = spec.y + spec.height / 2;
  const glow = ctx.createRadialGradient(centreX, centreY, 0, centreX, centreY, spec.width * 0.62);
  glow.addColorStop(0, 'rgba(64, 144, 206, 0.44)');
  glow.addColorStop(1, 'rgba(64, 144, 206, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(spec.x, spec.y, spec.width, spec.height);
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
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.24)';
  ctx.lineWidth = 1.3 / frame.scale;
  ctx.stroke(countries);
  ctx.strokeStyle = 'rgba(153, 204, 255, 0.42)';
  ctx.lineWidth = 1.5 / frame.scale;
  ctx.stroke(new Path2D(map.states));
  ctx.restore();
};

/** Year trail line inside a tile. */
const paintTileTrail = ({ ctx, frame, stops }: { ctx: Ctx; frame: TileFrame; stops: FocusStop[] }): void => {
  if (stops.length < 2) return;
  const points = stops.map((stop) => stopPoint({ frame, stop }));
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  points.slice(1).forEach((point) => ctx.lineTo(point.x, point.y));
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.62)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
};

/** Haloed marker for the tile's own month. */
const paintFocusMarker = ({ ctx, point }: { ctx: Ctx; point: ScreenPoint }): void => {
  ctx.beginPath();
  ctx.arc(point.x, point.y, 19, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(125, 211, 252, 0.2)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(point.x, point.y, 10, 0, Math.PI * 2);
  ctx.fillStyle = YIF_COLORS.ink;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(point.x, point.y, 16, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(238, 243, 245, 0.75)';
  ctx.lineWidth = 2;
  ctx.stroke();
};

/** Small marker for the other months. */
const paintPlainMarker = ({ ctx, point }: { ctx: Ctx; point: ScreenPoint }): void => {
  ctx.beginPath();
  ctx.arc(point.x, point.y, 5, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(238, 243, 245, 0.62)';
  ctx.fill();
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

/** Corner pill with the month and centre latitude. */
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
  const style = { size: 24, weight: 600, family: 'mono', tracking: 2 } as const;
  const text = `${label} · ${sublabel}`;
  const pillWidth = measureText(ctx, { text, x: 0, y: 0, ...style }) + 36;
  fillRoundRect(ctx, {
    x: position.x,
    y: position.y,
    width: pillWidth,
    height: 46,
    radius: 23,
    fill: 'rgba(5, 15, 26, 0.78)',
    stroke: 'rgba(125, 211, 252, 0.34)',
  });
  drawText(ctx, { text, x: position.x + 18, y: position.y + 31, ...style, color: YIF_COLORS.ink });
};

/** Subtle inner border around a map tile. */
const paintTileBorder = ({ ctx, spec }: { ctx: Ctx; spec: TileSpec }): void => {
  ctx.beginPath();
  ctx.roundRect(spec.x + 1, spec.y + 1, spec.width - 2, spec.height - 2, spec.radius - 1);
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.4)';
  ctx.lineWidth = 2;
  ctx.stroke();
};

/** Draws a rounded, clipped map tile with its trail and corner label. */
export const drawMapTile = ({ ctx, spec }: { ctx: Ctx; spec: TileSpec }): void => {
  const frame = tileFrameFor({ spec });
  paintTileShadow({ ctx, spec });
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(spec.x, spec.y, spec.width, spec.height, spec.radius);
  ctx.clip();
  paintTileSurface({ ctx, spec });
  paintTileMap({ ctx, spec, frame });
  paintTileTrail({ ctx, frame, stops: spec.stops });
  paintTileStops({ ctx, frame, stops: spec.stops, focusMonth: spec.focusMonth });
  paintTileLabel({
    ctx,
    position: { x: spec.x + 20, y: spec.y + 20 },
    label: spec.label,
    sublabel: spec.sublabel,
  });
  ctx.restore();
  paintTileBorder({ ctx, spec });
};
