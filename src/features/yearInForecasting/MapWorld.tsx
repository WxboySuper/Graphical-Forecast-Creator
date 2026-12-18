/**
 * The continuous map world behind every scene.
 *
 * One SVG map stays mounted for the whole experience. Camera targets and journey timing
 * come from `mapCamera.ts`, DOM writes for the trail come from `trailDom.ts`, and this
 * component only owns the animation loop and the SVG markup.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { FocusStop } from './derive';
import { MONTH_SHORT } from './format';
import {
  buildViewport,
  cameraHasSettled,
  clampValue,
  easeCamera,
  notifyJourney,
  pointsOf,
  resolveMapFrame,
  type JourneyClock,
  type MapCamera,
  type MapFrame,
  type MapMode,
  type MapSceneInput,
  type MapViewport,
} from './mapCamera';
import { peekBaseMapPaths, worldFromLonLat, type BaseMapPaths } from './mapProjection';
import { applyTrailState, highlightSetFor, trailProgressFor } from './trailDom';

export type { MapFrame, MapMode } from './mapCamera';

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

interface PaintCameraOptions {
  camera: MapCamera;
  view: MapViewport;
  journeyPlaying: boolean;
  cameraGroup: SVGGElement | null;
  stops: ReadonlyArray<FocusStop>;
  stopRefs: ReadonlyArray<SVGGElement | null>;
}

/** SVG path for one straight trail segment between two stops. */
const segmentPath = ({ from, to }: { from: FocusStop; to: FocusStop }): string => {
  const start = worldFromLonLat(from.lon, from.lat);
  const end = worldFromLonLat(to.lon, to.lat);
  return `M${start.x.toFixed(1)} ${start.y.toFixed(1)}L${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
};

/** Fresh journey clock state before a playback starts. */
const emptyClock = (): JourneyClock => ({
  startTime: null,
  progress: 0,
  lastMonth: -1,
  doneNotified: false,
  totalMs: 0,
});

/** Writes the camera transform and screen-space stop positions to the DOM. */
const paintCamera = ({ camera, view, journeyPlaying, cameraGroup, stops, stopRefs }: PaintCameraOptions): void => {
  const scale = view.fitScale * camera.zoom;
  const focusX = view.focusX;
  const focusY = journeyPlaying ? view.journeyFocusY : view.focusY;
  const translateX = focusX - camera.x * scale;
  const translateY = focusY - camera.y * scale;
  cameraGroup?.setAttribute(
    'transform',
    `translate(${translateX.toFixed(2)} ${translateY.toFixed(2)}) scale(${scale.toFixed(5)})`,
  );
  stops.forEach((stop, index) => {
    const element = stopRefs[index];
    if (!element) return;
    const point = worldFromLonLat(stop.lon, stop.lat);
    const stopX = focusX + (point.x - camera.x) * scale;
    const stopY = focusY + (point.y - camera.y) * scale;
    element.setAttribute('transform', `translate(${stopX.toFixed(1)} ${stopY.toFixed(1)})`);
  });
};

/** Tracks the map container's CSS size so the camera works in real pixels. */
const useContainerSize = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const node = containerRef.current;
    if (!node) return undefined;
    /** Measures the container and stores its rounded size when it changes. */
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

  return { containerRef, viewport };
};

/** Continuous SVG map with the easing camera, trail, and month stops. */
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
  const { containerRef, viewport } = useContainerSize();
  const cameraGroupRef = useRef<SVGGElement>(null);
  const segmentRefs = useRef<Array<SVGPathElement | null>>([]);
  const stopRefs = useRef<Array<SVGGElement | null>>([]);
  const cameraRef = useRef<MapCamera | null>(null);
  const clockRef = useRef<JourneyClock>(emptyClock());

  const sceneRef = useRef<MapWorldProps>({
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
  });

  // Only committed props reach the animation loop, even if React discards a render.
  useEffect(() => {
    sceneRef.current = {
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
    };
  }, [mode, stops, map, reducedMotion, active, journeyKey, highlightMonths, frame, onJourneyMonth, onJourneyDone]);

  useEffect(() => {
    clockRef.current = emptyClock();
  }, [journeyKey, active]);

  useEffect(() => {
    if (viewport.width === 0 || viewport.height === 0) return undefined;
    const view = buildViewport({ width: viewport.width, height: viewport.height });
    let frameId = 0;
    let previousTime = performance.now();

    /** Schedules one frame unless one is already queued. */
    const schedule = () => {
      if (frameId === 0) frameId = requestAnimationFrame(tick);
    };

    /** One animation frame: resolve the camera, paint it, and update the trail DOM. */
    const tick = (now: number) => {
      frameId = 0;
      const scene = sceneRef.current;
      const clock = clockRef.current;
      const dt = clampValue({ value: now - previousTime, min: 0, max: 80 });
      previousTime = now;
      const sceneInput: MapSceneInput = {
        mode: scene.mode,
        stops: scene.stops,
        reducedMotion: scene.reducedMotion,
        active: scene.active,
        frame: scene.frame,
      };
      const resolved = resolveMapFrame({ scene: sceneInput, view, clock, points: pointsOf({ stops: scene.stops }), now });
      const eased = easeCamera({
        current: cameraRef.current,
        target: resolved.target,
        dtSeconds: dt / 1000,
        tau: resolved.tau,
        instant: scene.reducedMotion,
      });
      const settled = cameraHasSettled({ camera: eased, target: resolved.target });
      const camera = settled ? { ...resolved.target } : eased;
      cameraRef.current = camera;
      paintCamera({
        camera,
        view,
        journeyPlaying: resolved.journeyPlaying,
        cameraGroup: cameraGroupRef.current,
        stops: scene.stops,
        stopRefs: stopRefs.current,
      });

      applyTrailState({
        refs: { segments: segmentRefs.current, stops: stopRefs.current },
        progress: trailProgressFor({ resolved, reducedMotion: scene.reducedMotion, stopCount: scene.stops.length }),
        stops: scene.stops,
        journeyMode: resolved.journeyPlaying,
        rootMode: resolved.journeyPlaying ? 'journey' : scene.mode,
        highlighted: highlightSetFor({ mode: scene.mode, highlightMonths: scene.highlightMonths }),
        scale: view.fitScale * camera.zoom,
      });
      notifyJourney({ resolved, clock, onMonth: scene.onJourneyMonth, onDone: scene.onJourneyDone });
      const journeyStillRunning = resolved.journeyPlaying && !resolved.done;
      if (journeyStillRunning || !settled) schedule();
    };

    schedule();
    return () => {
      if (frameId !== 0) cancelAnimationFrame(frameId);
    };
  }, [
    viewport.width,
    viewport.height,
    mode,
    stops,
    reducedMotion,
    active,
    journeyKey,
    highlightMonths,
    frame,
  ]);

  const style = {
    '--yif-map-stop-count': Math.max(1, stops.length),
  } as CSSProperties;

  const readyMap = map ?? peekBaseMapPaths();

  return (
    <div className="yif-map" ref={containerRef} data-mode={mode} style={style} aria-hidden="true">
      <svg className="yif-map__svg" width={viewport.width} height={viewport.height}>
        <g ref={cameraGroupRef}>
          {readyMap ? (
            <>
              <path className="yif-map__land" d={readyMap.countries} />
              <path className="yif-map__lakes" d={readyMap.lakes} />
              <path className="yif-map__countries" d={readyMap.countries} />
              <path className="yif-map__states" d={readyMap.states} />
            </>
          ) : null}
          {stops.slice(0, -1).map((stop, index) => (
            <path
              key={`seg-${stop.month}`}
              ref={(element) => {
                segmentRefs.current[index] = element;
              }}
              className="yif-map__segment"
              d={segmentPath({ from: stop, to: stops[index + 1] })}
              pathLength={1}
            />
          ))}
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
                {MONTH_SHORT[stop.month].toUpperCase()}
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
