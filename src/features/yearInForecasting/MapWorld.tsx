/**
 * The continuous map world behind every scene.
 *
 * One SVG map stays mounted for the whole experience. The camera glides between scene
 * targets, drifts slowly on the cover, and in `journey` mode travels month by month along
 * the focus centres while the trail draws beneath it. All per-frame camera, dot, and trail
 * updates write straight to the DOM so React only re-renders when a journey month changes.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { FocusStop } from './derive';
import { monthShort } from './format';
import {
  peekBaseMapPaths,
  WORLD_ASPECT,
  WORLD_WIDTH,
  worldFromLonLat,
  type BaseMapPaths,
  type MapPoint,
} from './mapProjection';

export type MapMode = 'cover' | 'ambient' | 'journey' | 'highlight';

export interface MapFrame {
  lon: number;
  lat: number;
  zoom?: number;
}

export interface MapWorldProps {
  mode: MapMode;
  stops: FocusStop[];
  map: BaseMapPaths | null;
  reducedMotion: boolean;
  /** False when no scene currently owns the map (kept for symmetry; the map is always shown). */
  active: boolean;
  /** Bump to restart the journey playback. */
  journeyKey: number;
  /** Month indices to emphasise in `highlight` mode. */
  highlightMonths?: readonly number[] | null;
  /** Camera target for cover, ambient, and highlight modes. */
  frame?: MapFrame | null;
  onJourneyMonth?: (stopIndex: number) => void;
  onJourneyDone?: () => void;
}

interface Camera {
  x: number;
  y: number;
  zoom: number;
}

const JOURNEY_INTRO_MS = 650;
const JOURNEY_SEGMENT_MS = 920;
const JOURNEY_PAUSE_MS = 180;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

const easeInOut = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;

const fitScaleFor = (width: number, height: number): number =>
  Math.min(width / WORLD_WIDTH, height / (WORLD_WIDTH * WORLD_ASPECT));

interface Viewport {
  width: number;
  height: number;
  narrow: boolean;
  focusX: number;
  /** Where the camera centre lands for cover, ambient, and highlight scenes. */
  focusY: number;
  /** Where the camera centre lands while the journey camera follows the trail. */
  journeyFocusY: number;
  fitScale: number;
}

const buildViewport = (width: number, height: number): Viewport => {
  const narrow = width < 760;
  return {
    width,
    height,
    narrow,
    focusX: narrow ? width * 0.5 : width * 0.67,
    focusY: narrow ? height * 0.7 : height * 0.52,
    journeyFocusY: narrow ? height * 0.56 : height * 0.52,
    fitScale: fitScaleFor(width, height),
  };
};

const pointsOf = (stops: ReadonlyArray<FocusStop>): MapPoint[] =>
  stops.map((stop) => worldFromLonLat(stop.lon, stop.lat));

const trailFrameTarget = (stops: ReadonlyArray<FocusStop>, viewport: Viewport): Camera => {
  const points = pointsOf(stops);
  if (points.length === 0) return { x: WORLD_WIDTH / 2, y: 270, zoom: 1 };
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }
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
    zoom: clamp(zoom, 1, 4),
  };
};

const coverFrameTarget = (viewport: Viewport, frame: MapFrame | null | undefined): Camera => {
  const base = frame ?? { lon: -96, lat: 37.6, zoom: 1.06 };
  const point = worldFromLonLat(base.lon, base.lat);
  const mobileLift = viewport.narrow ? 1.22 : 1;
  return { x: point.x, y: point.y, zoom: (base.zoom ?? 1.06) * mobileLift };
};

export const MapWorld: React.FC<MapWorldProps> = ({
  mode,
  stops,
  map,
  reducedMotion,
  active,
  journeyKey,
  highlightMonths,
  frame,
  onJourneyMonth,
  onJourneyDone,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const cameraGroupRef = useRef<SVGGElement>(null);
  const stopRefs = useRef<Array<SVGGElement | null>>([]);
  const segmentRefs = useRef<Array<SVGPathElement | null>>([]);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });

  const sceneRef = useRef({
    mode,
    stops,
    reducedMotion,
    active,
    highlightMonths,
    frame,
    onJourneyMonth,
    onJourneyDone,
  });
  sceneRef.current = { mode, stops, reducedMotion, active, highlightMonths, frame, onJourneyMonth, onJourneyDone };

  const viewportRef = useRef<Viewport | null>(null);
  const cameraRef = useRef<Camera | null>(null);
  const journeyRef = useRef({
    key: journeyKey,
    startTime: null as number | null,
    progress: 0,
    lastMonth: -1,
    doneNotified: false,
    totalMs: JOURNEY_INTRO_MS,
  });

  // Track the container's CSS size so the camera always works in real pixels.
  useEffect(() => {
    const node = containerRef.current;
    if (!node) return undefined;
    const apply = () => {
      const rect = node.getBoundingClientRect();
      const width = Math.max(0, Math.round(rect.width));
      const height = Math.max(0, Math.round(rect.height));
      setViewport((previous) =>
        previous.width === width && previous.height === height ? previous : { width, height },
      );
    };
    apply();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', apply);
      return () => window.removeEventListener('resize', apply);
    }
    const observer = new ResizeObserver(apply);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Restart the journey whenever its key changes or the scene stops being active.
  useEffect(() => {
    journeyRef.current = {
      key: journeyKey,
      startTime: null,
      progress: 0,
      lastMonth: -1,
      doneNotified: false,
      totalMs: JOURNEY_INTRO_MS,
    };
  }, [journeyKey, active]);

  // One animation loop for camera easing, cover drift, journey playback, and trail updates.
  useEffect(() => {
    if (viewport.width === 0 || viewport.height === 0) return undefined;
    const nextViewport = buildViewport(viewport.width, viewport.height);
    viewportRef.current = nextViewport;

    let frameId = 0;
    let previousTime = performance.now();

    const applyTrailState = (
      progress: number,
      stateStops: ReadonlyArray<FocusStop>,
      journeyMode: boolean,
      rootMode: MapMode,
      highlighted: ReadonlySet<number> | null,
      scale: number,
    ) => {
      const segmentCount = Math.max(0, stateStops.length - 1);
      for (let index = 0; index < segmentCount; index += 1) {
        const segment = segmentRefs.current[index];
        if (!segment) continue;
        const from = stateStops[index];
        const to = stateStops[index + 1];
        let offset = 0;
        if (rootMode === 'cover') {
          offset = 1;
        } else if (journeyMode) {
          offset = 1 - clamp(progress - index, 0, 1);
        }
        let widthPx = 2.6;
        if (highlighted) {
          const both = highlighted.has(from.month) && highlighted.has(to.month);
          segment.classList.toggle('is-highlight', both);
          segment.classList.toggle('is-dim', !both);
          if (both) widthPx = 3.4;
          else if (!both) widthPx = 2;
        } else {
          segment.classList.remove('is-highlight', 'is-dim');
        }
        segment.style.strokeDashoffset = String(offset);
        segment.style.strokeWidth = String(widthPx / Math.max(scale, 0.0001));
      }

      for (let index = 0; index < stateStops.length; index += 1) {
        const element = stopRefs.current[index];
        if (!element) continue;
        const stop = stateStops[index];
        let opacity = 1;
        let state = '';
        if (rootMode === 'cover') {
          opacity = 0;
        } else if (journeyMode) {
          opacity = clamp((progress - index + 0.85) * 1.6, 0, 1);
          const activeIndex = Math.round(progress);
          if (progress >= segmentCount - 0.001) {
            state = 'is-visited';
          } else if (index === activeIndex) {
            state = 'is-active';
          } else if (index < activeIndex) {
            state = 'is-visited';
          }
        } else {
          opacity = 1;
          if (highlighted) {
            state = highlighted.has(stop.month) ? 'is-highlight' : 'is-dim';
          }
        }
        element.style.opacity = String(opacity);
        element.classList.toggle('is-active', state === 'is-active');
        element.classList.toggle('is-visited', state === 'is-visited');
        element.classList.toggle('is-highlight', state === 'is-highlight');
        element.classList.toggle('is-dim', state === 'is-dim');
      }
    };

    const tick = (now: number) => {
      const scene = sceneRef.current;
      const view = viewportRef.current ?? nextViewport;
      const dt = clamp(now - previousTime, 0, 80);
      previousTime = now;
      const journey = journeyRef.current;
      const isJourney = scene.mode === 'journey' && scene.active;
      const points = pointsOf(scene.stops);

      let target: Camera;
      let progress = 0;
      let journeyPlaying = false;
      let tau = scene.reducedMotion ? 0.001 : 0.85;

      if (isJourney && scene.stops.length >= 2) {
        journeyPlaying = true;
        const segmentCount = scene.stops.length - 1;
        journey.totalMs = JOURNEY_INTRO_MS + segmentCount * (JOURNEY_SEGMENT_MS + JOURNEY_PAUSE_MS);
        const followZoom = view.narrow ? 2.75 : 2.15;

        if (scene.reducedMotion) {
          progress = segmentCount;
          target = trailFrameTarget(scene.stops, view);
        } else {
          if (journey.startTime === null) {
            journey.startTime = now;
            journey.lastMonth = -1;
            journey.doneNotified = false;
          }
          const elapsed = now - journey.startTime;
          if (elapsed < JOURNEY_INTRO_MS) {
            progress = 0;
            const startPoint = points[0];
            target = { x: startPoint.x, y: startPoint.y, zoom: followZoom };
          } else if (elapsed < journey.totalMs) {
            const cycle = JOURNEY_SEGMENT_MS + JOURNEY_PAUSE_MS;
            const intoCycle = elapsed - JOURNEY_INTRO_MS;
            const segmentIndex = Math.min(segmentCount - 1, Math.floor(intoCycle / cycle));
            const segmentTime = intoCycle - segmentIndex * cycle;
            const fraction = clamp(segmentTime / JOURNEY_SEGMENT_MS, 0, 1);
            const eased = easeInOut(fraction);
            progress = segmentIndex + eased;
            const from = points[segmentIndex];
            const to = points[segmentIndex + 1];
            target = {
              x: from.x + (to.x - from.x) * eased,
              y: from.y + (to.y - from.y) * eased,
              zoom: followZoom,
            };
          } else {
            progress = segmentCount;
            target = trailFrameTarget(scene.stops, view);
          }
          tau = 0.42;
          const activeMonth = clamp(Math.round(progress), 0, scene.stops.length - 1);
          if (activeMonth !== journey.lastMonth) {
            journey.lastMonth = activeMonth;
            scene.onJourneyMonth?.(activeMonth);
          }
          if (progress >= segmentCount - 0.001 && !journey.doneNotified) {
            journey.doneNotified = true;
            scene.onJourneyDone?.();
          }
        }
      } else if (scene.mode === 'cover') {
        target = coverFrameTarget(view, scene.frame);
        if (!scene.reducedMotion) {
          target = {
            x: target.x + Math.sin(now / 7200) * 4.5,
            y: target.y + Math.cos(now / 9600) * 2.6,
            zoom: target.zoom * (1 + Math.sin(now / 8600) * 0.012),
          };
        }
      } else {
        target = coverFrameTarget(view, scene.frame);
      }

      let camera = cameraRef.current;
      if (!camera) {
        camera = { ...target };
        cameraRef.current = camera;
      } else {
        const alpha = scene.reducedMotion ? 1 : 1 - Math.exp(-dt / (1000 * tau));
        camera.x += (target.x - camera.x) * alpha;
        camera.y += (target.y - camera.y) * alpha;
        camera.zoom += (target.zoom - camera.zoom) * alpha;
      }
      const scale = view.fitScale * camera.zoom;
      const focusX = view.focusX;
      const focusY = journeyPlaying ? view.journeyFocusY : view.focusY;
      const translateX = focusX - camera.x * scale;
      const translateY = focusY - camera.y * scale;

      cameraGroupRef.current?.setAttribute(
        'transform',
        `translate(${translateX.toFixed(2)} ${translateY.toFixed(2)}) scale(${scale.toFixed(5)})`,
      );

      for (let index = 0; index < points.length; index += 1) {
        const element = stopRefs.current[index];
        if (!element) continue;
        const screenX = focusX + (points[index].x - camera.x) * scale;
        const screenY = focusY + (points[index].y - camera.y) * scale;
        element.setAttribute('transform', `translate(${screenX.toFixed(1)} ${screenY.toFixed(1)})`);
      }

      const highlighted =
        scene.mode === 'highlight' && scene.highlightMonths && scene.highlightMonths.length > 0
          ? new Set(scene.highlightMonths)
          : null;
      const trailProgress = journeyPlaying && !scene.reducedMotion ? progress : scene.stops.length;
      const rootMode: MapMode = journeyPlaying ? 'journey' : scene.mode;
      applyTrailState(trailProgress, scene.stops, journeyPlaying, rootMode, highlighted, scale);

      frameId = requestAnimationFrame(tick);
    };

    cameraRef.current = null;
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [viewport.width, viewport.height]);

  const style = {
    '--yif-map-stop-count': Math.max(1, stops.length),
  } as CSSProperties;

  const readyMap = map ?? peekBaseMapPaths();

  return (
    <div className="yif-map" ref={containerRef} data-mode={mode} style={style} aria-hidden="true">
      <svg className="yif-map__svg" width={viewport.width} height={viewport.height}>
        <defs>
          <radialGradient id="yif-map-glow" cx="68%" cy="46%" r="62%">
            <stop offset="0%" stopColor="#1d4e7a" stopOpacity="0.42" />
            <stop offset="55%" stopColor="#0e2a46" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#081522" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="yif-map-fade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#081522" stopOpacity="0" />
            <stop offset="100%" stopColor="#081522" stopOpacity="0.92" />
          </linearGradient>
        </defs>
        <rect x="0" y="0" width={viewport.width} height={viewport.height} fill="url(#yif-map-glow)" />
        <g ref={cameraGroupRef}>
          {readyMap ? (
            <>
              <path className="yif-map__land" d={readyMap.countries} />
              <path className="yif-map__lakes" d={readyMap.lakes} />
              <path className="yif-map__countries" d={readyMap.countries} />
              <path className="yif-map__states" d={readyMap.states} />
            </>
          ) : null}
          {stops.slice(0, -1).map((stop, index) => {
            const from = worldFromLonLat(stop.lon, stop.lat);
            const next = stops[index + 1];
            const to = worldFromLonLat(next.lon, next.lat);
            return (
              <path
                key={`seg-${stop.month}`}
                ref={(element) => {
                  segmentRefs.current[index] = element;
                }}
                className="yif-map__segment"
                d={`M${from.x.toFixed(1)} ${from.y.toFixed(1)}L${to.x.toFixed(1)} ${to.y.toFixed(1)}`}
                pathLength={1}
              />
            );
          })}
        </g>
        <g className="yif-map__stops">
          {stops.map((stop, index) => (
            <g
              key={`stop-${stop.month}`}
              ref={(element) => {
                stopRefs.current[index] = element;
              }}
              className="yif-map__stop"
              style={{ opacity: 0 }}
            >
              <circle className="yif-map__stop-halo" r="13" />
              <circle className="yif-map__stop-ring" r="7" />
              <circle className="yif-map__stop-dot" r="3.4" />
              <text className="yif-map__stop-label" y="-15" textAnchor="middle">
                {monthShort(stop.month).toUpperCase()}
              </text>
            </g>
          ))}
        </g>
      </svg>
      <div className="yif-map__vignette" />
    </div>
  );
};

export default MapWorld;
