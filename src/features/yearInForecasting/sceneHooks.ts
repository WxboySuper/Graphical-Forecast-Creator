/** Small hooks that schedule scene reveals and purely visual count-ups. */
import { useEffect, useState } from 'react';

/** Reacts to a CSS media query, e.g. `(prefers-reduced-motion: reduce)`. */
export const useMediaQuery = (query: string): boolean => {
  const [matches, setMatches] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    if (typeof list.addEventListener === 'function') {
      list.addEventListener('change', update);
      return () => list.removeEventListener('change', update);
    }
    list.addListener(update);
    return () => list.removeListener(update);
  }, [query]);

  return matches;
};

/**
 * Flips to true after `delayMs` once the scene is active. With reduced motion it flips
 * immediately, so every scene shows its final, fully populated layout without animation.
 */
export const useSceneReveal = (active: boolean, reducedMotion: boolean, delayMs = 0): boolean => {
  const [revealed, setRevealed] = useState(reducedMotion);

  useEffect(() => {
    if (!active) return undefined;
    if (reducedMotion) {
      setRevealed(true);
      return undefined;
    }
    if (delayMs <= 0) {
      setRevealed(true);
      return undefined;
    }
    const timer = window.setTimeout(() => setRevealed(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [active, reducedMotion, delayMs]);

  return reducedMotion || revealed;
};

const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;

/**
 * Purely visual count from zero to `target`. Reduced motion (and a missing rAF) returns the
 * target immediately, and the real value is always present for assistive tech elsewhere.
 */
export const useCountUp = (
  target: number,
  active: boolean,
  reducedMotion: boolean,
  delayMs = 0,
  durationMs = 850,
): number => {
  const [value, setValue] = useState<number>(reducedMotion ? target : 0);

  useEffect(() => {
    if (reducedMotion || !active) {
      setValue(target);
      return undefined;
    }
    if (typeof requestAnimationFrame !== 'function') {
      setValue(target);
      return undefined;
    }
    let frameId = 0;
    let startTime: number | null = null;
    setValue(0);
    const tick = (now: number) => {
      if (startTime === null) startTime = now;
      const elapsed = now - startTime - delayMs;
      if (elapsed < 0) {
        frameId = requestAnimationFrame(tick);
        return;
      }
      const progress = Math.min(1, elapsed / durationMs);
      setValue(Math.round(easeOutCubic(progress) * target));
      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      }
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [target, active, reducedMotion, delayMs, durationMs]);

  return reducedMotion ? target : value;
};
