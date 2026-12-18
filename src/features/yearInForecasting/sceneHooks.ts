/** Small hooks that schedule scene reveals and purely visual count-ups. */
import { useEffect, useState } from 'react';

export interface SceneRevealOptions {
  active: boolean;
  reducedMotion: boolean;
  delayMs?: number;
}

export interface CountUpOptions {
  target: number;
  active: boolean;
  reducedMotion: boolean;
  delayMs?: number;
  durationMs?: number;
}

interface CountUpFrameOptions {
  target: number;
  delayMs: number;
  durationMs: number;
  onValue: (value: number) => void;
}

/** Reacts to a CSS media query, e.g. `(prefers-reduced-motion: reduce)`. */
export const useMediaQuery = ({ query }: { query: string }): boolean => {
  const [matches, setMatches] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const list = window.matchMedia(query);
    /** Stores the current media query match. */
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
export const useSceneReveal = ({ active, reducedMotion, delayMs = 0 }: SceneRevealOptions): boolean => {
  const [revealed, setRevealed] = useState(reducedMotion);

  useEffect(() => {
    if (!active) return undefined;
    if (reducedMotion || delayMs <= 0) {
      setRevealed(true);
      return undefined;
    }
    const timer = window.setTimeout(() => setRevealed(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [active, reducedMotion, delayMs]);

  return reducedMotion || revealed;
};

/** Cubic ease-out for count-up progress. */
const easeOutCubic = ({ progress }: { progress: number }): number => 1 - (1 - progress) ** 3;

/** Starts the rAF count-up loop and returns a cancel function. */
const startCountUp = ({ target, delayMs, durationMs, onValue }: CountUpFrameOptions): (() => void) => {
  let frameId = 0;
  let startTime: number | null = null;
  /** Advances the count-up and schedules the next frame until done. */
  const tick = (now: number) => {
    startTime ??= now;
    const elapsed = now - startTime - delayMs;
    const progress = Math.min(1, Math.max(0, elapsed / durationMs));
    onValue(Math.round(easeOutCubic({ progress }) * target));
    if (progress < 1) frameId = requestAnimationFrame(tick);
  };
  frameId = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frameId);
};

/** True when the visitor allows motion and rAF is available. */
const canAnimateCount = ({ active, reducedMotion }: { active: boolean; reducedMotion: boolean }): boolean =>
  active && !reducedMotion && typeof requestAnimationFrame === 'function';

/**
 * Purely visual count from zero to `target`. Reduced motion, a missing rAF, or an inactive
 * scene returns the target immediately; the stored value stays at zero while inactive so the
 * first active paint starts at zero instead of flashing the target before counting up. The
 * real value is always present for assistive tech elsewhere.
 */
export const useCountUp = ({
  target,
  active,
  reducedMotion,
  delayMs = 0,
  durationMs = 700,
}: CountUpOptions): number => {
  const [value, setValue] = useState(0);

  useEffect(() => {
    if (!canAnimateCount({ active, reducedMotion })) {
      setValue(0);
      return undefined;
    }
    setValue(0);
    return startCountUp({ target, delayMs, durationMs, onValue: setValue });
  }, [target, active, reducedMotion, delayMs, durationMs]);

  return canAnimateCount({ active, reducedMotion }) ? value : target;
};
