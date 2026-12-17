/** Pure camera math for the continuous map world: framing, journey timing, and easing. */
import type { FocusStop } from './derive';
import { WORLD_ASPECT, WORLD_WIDTH, worldFromLonLat, type MapPoint } from './mapProjection';

export type MapMode = 'cover' | 'ambient' | 'journey' | 'highlight';

export interface MapFrame {
  lon: number;
  lat: number;
  zoom?: number;
}

export interface MapCamera {
  x: number;
  y: number;
  zoom: number;
}

export interface MapViewport {
  width: number;
  height: number;
  narrow: boolean;
  /** Where the camera centre lands for cover, ambient, and highlight scenes. */
  focusX: number;
  focusY: number;
  /** Where the camera centre lands while the journey camera follows the trail. */
  journeyFocusY: number;
  fitScale: number;
}

export interface JourneyClock {
  startTime: number | null;
  progress: number;
  lastMonth: number;
  doneNotified: boolean;
  totalMs: number;
}

export interface MapSceneInput {
  mode: MapMode;
  stops: ReadonlyArray<FocusStop>;
  reducedMotion: boolean;
  active: boolean;
  frame?: MapFrame | null;
}

export interface ResolvedFrame {
  target: MapCamera;
  progress: number;
  journeyPlaying: boolean;
  tau: number;
  activeMonth: number | null;
  done: boolean;
}

interface ResolveFrameOptions {
  scene: MapSceneInput;
  view: MapViewport;
  clock: JourneyClock;
  points: ReadonlyArray<MapPoint>;
  now: number;
}

export const JOURNEY_INTRO_MS = 650;
const JOURNEY_SEGMENT_MS = 920;
const JOURNEY_PAUSE_MS = 180;

/** Clamps a number into the inclusive range. */
export const clampValue = ({ value, min, max }: { value: number; min: number; max: number }): number =>
  Math.min(max, Math.max(min, value));

/** Smooth cubic ease used between journey stops. */
const easeInOut = ({ t }: { t: number }): number =>
  t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;

/** Pixels per world unit when the continental frame fits the viewport. */
const fitScaleFor = ({ width, height }: { width: number; height: number }): number =>
  Math.min(width / WORLD_WIDTH, height / (WORLD_WIDTH * WORLD_ASPECT));

/** Camera focus points and fit scale for the current map size. */
export const buildViewport = ({ width, height }: { width: number; height: number }): MapViewport => {
  const narrow = width < 760;
  return {
    width,
    height,
    narrow,
    focusX: narrow ? width * 0.5 : width * 0.67,
    focusY: narrow ? height * 0.7 : height * 0.52,
    journeyFocusY: narrow ? height * 0.56 : height * 0.52,
    fitScale: fitScaleFor({ width, height }),
  };
};

/** Projects every focus stop into world coordinates. */
export const pointsOf = ({ stops }: { stops: ReadonlyArray<FocusStop> }): MapPoint[] =>
  stops.map((stop) => worldFromLonLat(stop.lon, stop.lat));

/** Camera framing that fits the whole trail in the free map region. */
export const trailFrameTarget = ({
  stops,
  viewport,
}: {
  stops: ReadonlyArray<FocusStop>;
  viewport: MapViewport;
}): MapCamera => {
  const points = pointsOf({ stops });
  if (points.length === 0) return { x: WORLD_WIDTH / 2, y: 270, zoom: 1 };
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const padding = 16;
  const spanX = Math.max(60, maxX - minX + padding * 2);
  const spanY = Math.max(60, maxY - minY + padding * 2);
  const regionWidth = viewport.narrow ? viewport.width * 0.86 : viewport.width * 0.5;
  const regionHeight = viewport.narrow ? viewport.height * 0.5 : viewport.height * 0.76;
  const zoom = Math.min(
    regionWidth / (spanX * viewport.fitScale),
    regionHeight / (spanY * viewport.fitScale),
  );
  return {
    x: (minX + maxX) / 2,
    y: (minY + maxY) / 2,
    zoom: clampValue({ value: zoom, min: 1, max: 4 }),
  };
};

/** Camera framing from an explicit lon/lat/zoom target, lifted on narrow screens. */
export const coverFrameTarget = ({
  viewport,
  frame,
}: {
  viewport: MapViewport;
  frame?: MapFrame | null;
}): MapCamera => {
  const base = frame ?? { lon: -96, lat: 37.6, zoom: 1.06 };
  const point = worldFromLonLat(base.lon, base.lat);
  const mobileLift = viewport.narrow ? 1.22 : 1;
  return { x: point.x, y: point.y, zoom: (base.zoom ?? 1.06) * mobileLift };
};

/** Slow ambient drift applied to the cover camera. */
const coverDriftTarget = ({ target, now }: { target: MapCamera; now: number }): MapCamera => ({
  x: target.x + Math.sin(now / 7200) * 4.5,
  y: target.y + Math.cos(now / 9600) * 2.6,
  zoom: target.zoom * (1 + Math.sin(now / 8600) * 0.012),
});

/** Zoom level used while the camera follows the trail. */
const followZoomFor = ({ narrow }: { narrow: boolean }): number => (narrow ? 2.75 : 2.15);

/** Segment index and linear progress within the current journey segment. */
const segmentPosition = ({
  elapsed,
  segmentCount,
}: {
  elapsed: number;
  segmentCount: number;
}): { segment: number; fraction: number } => {
  const cycle = JOURNEY_SEGMENT_MS + JOURNEY_PAUSE_MS;
  const intoCycle = elapsed - JOURNEY_INTRO_MS;
  const segment = Math.min(segmentCount - 1, Math.floor(intoCycle / cycle));
  const fraction = clampValue({ value: (intoCycle - segment * cycle) / JOURNEY_SEGMENT_MS, min: 0, max: 1 });
  return { segment, fraction };
};

/** Camera at the first focus stop. */
const startOfTrail = ({ points, zoom }: { points: ReadonlyArray<MapPoint>; zoom: number }): MapCamera => ({
  x: points[0].x,
  y: points[0].y,
  zoom,
});

/** Interpolates the camera between two focus stops. */
const movingTarget = ({
  points,
  segment,
  eased,
  zoom,
}: {
  points: ReadonlyArray<MapPoint>;
  segment: number;
  eased: number;
  zoom: number;
}): MapCamera => {
  const from = points[segment];
  const to = points[segment + 1];
  return { x: from.x + (to.x - from.x) * eased, y: from.y + (to.y - from.y) * eased, zoom };
};

interface JourneyOptions {
  clock: JourneyClock;
  scene: MapSceneInput;
  view: MapViewport;
  points: ReadonlyArray<MapPoint>;
  now: number;
}

/** Final framed state once the whole journey is visible. */
const finishJourney = ({ scene, view, clock }: { scene: MapSceneInput; view: MapViewport; clock: JourneyClock }): ResolvedFrame => {
  const segmentCount = scene.stops.length - 1;
  clock.totalMs = JOURNEY_INTRO_MS + segmentCount * (JOURNEY_SEGMENT_MS + JOURNEY_PAUSE_MS);
  return {
    target: trailFrameTarget({ stops: scene.stops, viewport: view }),
    progress: segmentCount,
    journeyPlaying: true,
    tau: 0.42,
    activeMonth: null,
    done: true,
  };
};

/** Camera target and progress for the journey playback. */
const resolveJourneyFrame = ({ clock, scene, view, points, now }: JourneyOptions): ResolvedFrame => {
  const finished = finishJourney({ scene, view, clock });
  if (scene.reducedMotion) return finished;
  clock.startTime ??= now;
  const elapsed = now - clock.startTime;
  const segmentCount = scene.stops.length - 1;
  const zoom = followZoomFor({ narrow: view.narrow });
  if (elapsed < JOURNEY_INTRO_MS) {
    return { target: startOfTrail({ points, zoom }), progress: 0, journeyPlaying: true, tau: 0.42, activeMonth: 0, done: false };
  }
  if (elapsed >= clock.totalMs) return finished;
  const { segment, fraction } = segmentPosition({ elapsed, segmentCount });
  const eased = easeInOut({ t: fraction });
  return {
    target: movingTarget({ points, segment, eased, zoom }),
    progress: segment + eased,
    journeyPlaying: true,
    tau: 0.42,
    activeMonth: clampValue({ value: Math.round(segment + eased), min: 0, max: scene.stops.length - 1 }),
    done: false,
  };
};

/** True when the journey camera should follow the trail. */
const isJourneyScene = ({ scene }: { scene: MapSceneInput }): boolean => {
  if (scene.mode !== 'journey') return false;
  if (!scene.active) return false;
  return scene.stops.length >= 2;
};

/** Camera target for cover, ambient, and highlight scenes. */
const ambientTargetFor = ({ scene, view, now }: { scene: MapSceneInput; view: MapViewport; now: number }): MapCamera => {
  const base = coverFrameTarget({ viewport: view, frame: scene.frame });
  if (scene.mode !== 'cover') return base;
  if (scene.reducedMotion) return base;
  return coverDriftTarget({ target: base, now });
};

/** Resolves the camera target and journey state for the current animation frame. */
export const resolveMapFrame = ({ scene, view, clock, points, now }: ResolveFrameOptions): ResolvedFrame => {
  if (isJourneyScene({ scene })) {
    return resolveJourneyFrame({ clock, scene, view, points, now });
  }
  const target = ambientTargetFor({ scene, view, now });
  return { target, progress: scene.stops.length, journeyPlaying: false, tau: 0.85, activeMonth: null, done: false };
};

/** Fires the journey month and completion callbacks once each when state changes. */
export const notifyJourney = ({
  resolved,
  clock,
  onMonth,
  onDone,
}: {
  resolved: ResolvedFrame;
  clock: JourneyClock;
  onMonth?: (stopIndex: number) => void;
  onDone?: () => void;
}): void => {
  if (resolved.activeMonth !== null && resolved.activeMonth !== clock.lastMonth) {
    clock.lastMonth = resolved.activeMonth;
    onMonth?.(resolved.activeMonth);
  }
  if (resolved.done && !clock.doneNotified) {
    clock.doneNotified = true;
    onDone?.();
  }
};

/** Eases the camera toward its target. `instant` snaps it in one step for reduced motion. */
export const easeCamera = ({
  current,
  target,
  dtSeconds,
  tau,
  instant,
}: {
  current: MapCamera | null;
  target: MapCamera;
  dtSeconds: number;
  tau: number;
  instant: boolean;
}): MapCamera => {
  if (!current) return { ...target };
  const alpha = instant ? 1 : 1 - Math.exp(-dtSeconds / tau);
  return {
    x: current.x + (target.x - current.x) * alpha,
    y: current.y + (target.y - current.y) * alpha,
    zoom: current.zoom + (target.zoom - current.zoom) * alpha,
  };
};
