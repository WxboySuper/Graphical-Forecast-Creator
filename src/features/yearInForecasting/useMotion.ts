/**
 * Motion hooks for the recap. Every hook has a "final" mode: it returns the resting value at once.
 * Final mode covers prefers-reduced-motion and the review view, and the share card never reads
 * these hooks, so export never waits on an animation.
 */
import { useEffect, useState } from 'react';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** True when the user asks the OS for less motion. Safe when matchMedia is missing. */
export const usePrefersReducedMotion = (): boolean => {
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(REDUCED_MOTION_QUERY).matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const query = window.matchMedia(REDUCED_MOTION_QUERY);
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  return reduced;
};

/**
 * Tease-then-land: false while the scene is inactive, false for `delayMs` after it becomes active,
 * then true. In final mode it is true at once.
 */
export const useLanded = (active: boolean, final: boolean, delayMs = 900): boolean => {
  const [landed, setLanded] = useState(final);

  useEffect(() => {
    if (final) {
      setLanded(true);
      return undefined;
    }
    if (!active) {
      setLanded(false);
      return undefined;
    }
    const timer = window.setTimeout(() => setLanded(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [active, final, delayMs]);

  return final || landed;
};

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

/** Counts from 0 to `target` once `landed` is true. Final mode returns `target` directly. */
export const useCountUp = (target: number, landed: boolean, final: boolean, durationMs = 1100): number => {
  const [value, setValue] = useState(final ? target : 0);

  useEffect(() => {
    if (final) {
      setValue(target);
      return undefined;
    }
    if (!landed) {
      setValue(0);
      return undefined;
    }
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      setValue(Math.round(target * easeOutCubic(progress)));
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, landed, final, durationMs]);

  return value;
};

/**
 * Sweep position in months, from 0 (January) to `lastIndex` (December). It plays once when the
 * scene becomes active, rests at the end, and returns `lastIndex` at once in final mode.
 * The caller can set it directly for scrubbing; a scrub also stops playback via `stop`.
 */
export const useSweep = (
  active: boolean,
  final: boolean,
  lastIndex: number,
  durationMs = 6400
): { position: number; setPosition: (next: number) => void; stop: () => void } => {
  const [position, setPositionState] = useState(final ? lastIndex : 0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (final) {
      setPositionState(lastIndex);
      setPlaying(false);
      return undefined;
    }
    if (!active) {
      setPlaying(false);
      setPositionState(0);
      return undefined;
    }
    setPositionState(0);
    setPlaying(true);
    return undefined;
  }, [active, final, lastIndex]);

  useEffect(() => {
    if (!playing) return undefined;
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      setPositionState(lastIndex * easeOutCubic(progress));
      if (progress < 1) {
        frame = requestAnimationFrame(step);
      } else {
        setPlaying(false);
      }
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing, lastIndex, durationMs]);

  return {
    position,
    setPosition: (next: number) => {
      setPlaying(false);
      setPositionState(next);
    },
    stop: () => setPlaying(false),
  };
};
