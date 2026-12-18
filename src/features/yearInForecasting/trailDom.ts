/** DOM updates for the map trail and stop markers, kept pure of React so the camera loop stays lean. */
import type { FocusStop } from './derive';
import { clampValue, type MapMode } from './mapCamera';

export interface TrailDomRefs {
  segments: ReadonlyArray<SVGPathElement | null>;
  stops: ReadonlyArray<SVGGElement | null>;
}

export interface TrailStateOptions {
  refs: TrailDomRefs;
  progress: number;
  stops: ReadonlyArray<FocusStop>;
  journeyMode: boolean;
  rootMode: MapMode;
  highlighted: ReadonlySet<number> | null;
  scale: number;
}

interface SegmentOptions extends TrailStateOptions {
  segment: SVGPathElement;
  index: number;
}

interface StopVisual {
  opacity: number;
  active: boolean;
  visited: boolean;
  highlight: boolean;
  dim: boolean;
}

interface StopVisualOptions {
  stop: FocusStop;
  index: number;
  progress: number;
  segmentCount: number;
  journeyMode: boolean;
  rootMode: MapMode;
  highlighted: ReadonlySet<number> | null;
}

const HIDDEN_STOP: StopVisual = { opacity: 0, active: false, visited: false, highlight: false, dim: false };

/** Dash offset for a segment given scene mode and journey progress. */
const segmentOffset = ({
  rootMode,
  journeyMode,
  progress,
  index,
}: {
  rootMode: MapMode;
  journeyMode: boolean;
  progress: number;
  index: number;
}): number => {
  if (rootMode === 'cover') return 1;
  if (journeyMode) return 1 - clampValue({ value: progress - index, min: 0, max: 1 });
  return 0;
};

/** True or false when a highlight set is active, otherwise null. */
const segmentIsLit = ({
  stops,
  highlighted,
  index,
}: {
  stops: ReadonlyArray<FocusStop>;
  highlighted: ReadonlySet<number> | null;
  index: number;
}): boolean | null => {
  if (!highlighted) return null;
  return highlighted.has(stops[index].month) && highlighted.has(stops[index + 1].month);
};

/** Applies dash offset, screen-space width, and highlight classes to one segment. */
const updateSegment = ({
  segment,
  index,
  stops,
  progress,
  journeyMode,
  rootMode,
  highlighted,
  scale,
}: SegmentOptions): void => {
  const lit = segmentIsLit({ stops, highlighted, index });
  segment.classList.toggle('is-highlight', lit === true);
  segment.classList.toggle('is-dim', lit === false);
  segment.style.strokeDashoffset = String(segmentOffset({ rootMode, journeyMode, progress, index }));
  const widthPx = lit === true ? 3.4 : lit === false ? 2 : 2.6;
  segment.style.strokeWidth = String(widthPx / Math.max(scale, 0.0001));
};

/** Opacity and classes for one stop during the journey playback. */
const journeyStopVisual = ({
  index,
  progress,
  segmentCount,
}: {
  index: number;
  progress: number;
  segmentCount: number;
}): StopVisual => {
  const activeIndex = Math.round(progress);
  const finished = progress >= segmentCount - 0.001;
  return {
    opacity: clampValue({ value: (progress - index + 0.85) * 1.6, min: 0, max: 1 }),
    active: !finished && index === activeIndex,
    visited: finished || index < activeIndex,
    highlight: false,
    dim: false,
  };
};

/** Opacity and classes for one stop in ambient and highlight scenes. */
const highlightedStopVisual = ({
  stop,
  highlighted,
}: {
  stop: FocusStop;
  highlighted: ReadonlySet<number> | null;
}): StopVisual => {
  const lit = highlighted?.has(stop.month) ?? false;
  return { opacity: 1, active: false, visited: false, highlight: lit, dim: highlighted !== null && !lit };
};

/** Picks the stop appearance for the current map mode. */
const stopVisual = (options: StopVisualOptions): StopVisual => {
  if (options.rootMode === 'cover') return HIDDEN_STOP;
  if (options.journeyMode) {
    return journeyStopVisual({ index: options.index, progress: options.progress, segmentCount: options.segmentCount });
  }
  return highlightedStopVisual({ stop: options.stop, highlighted: options.highlighted });
};

/** Writes opacity and state classes to one stop element. */
const applyStopVisual = ({ element, visual }: { element: SVGGElement; visual: StopVisual }): void => {
  element.style.opacity = String(visual.opacity);
  element.classList.toggle('is-active', visual.active);
  element.classList.toggle('is-visited', visual.visited);
  element.classList.toggle('is-highlight', visual.highlight);
  element.classList.toggle('is-dim', visual.dim);
};

/** Resolves which months should be emphasised for a highlight-mode scene. */
export const highlightSetFor = ({
  mode,
  highlightMonths,
}: {
  mode: MapMode;
  highlightMonths?: readonly number[] | null;
}): ReadonlySet<number> | null => {
  if (mode !== 'highlight') return null;
  if (!highlightMonths) return null;
  if (highlightMonths.length === 0) return null;
  return new Set(highlightMonths);
};

/** Trail progress passed to the DOM: live journey progress, or fully drawn for settled scenes. */
export const trailProgressFor = ({
  resolved,
  reducedMotion,
  stopCount,
}: {
  resolved: { journeyPlaying: boolean; progress: number };
  reducedMotion: boolean;
  stopCount: number;
}): number => {
  if (resolved.journeyPlaying && !reducedMotion) return resolved.progress;
  return stopCount;
};

/** Applies trail segment progress and stop emphasis for one animation frame. */
export const applyTrailState = (options: TrailStateOptions): void => {
  const { refs, stops } = options;
  stops.slice(0, -1).forEach((_stop, index) => {
    const segment = refs.segments[index];
    if (segment) updateSegment({ ...options, segment, index });
  });
  const segmentCount = Math.max(0, stops.length - 1);
  stops.forEach((stop, index) => {
    const element = refs.stops[index];
    if (!element) return;
    const visual = stopVisual({
      stop,
      index,
      progress: options.progress,
      segmentCount,
      journeyMode: options.journeyMode,
      rootMode: options.rootMode,
      highlighted: options.highlighted,
    });
    applyStopVisual({ element, visual });
  });
};
