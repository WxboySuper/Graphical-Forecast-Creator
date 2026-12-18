/** Pure wheel and swipe intent math for one-gesture-per-scene navigation. */

export type GestureDirection = -1 | 0 | 1;

const WHEEL_THRESHOLD = 32;
const WHEEL_LOCK_MS = 1150;
const WHEEL_QUIET_MS = 240;
const WHEEL_LINE_PX = 16;
const SWIPE_MIN_PX = 56;
const SWIPE_MAX_MS = 950;

export interface WheelState {
  accum: number;
  lastTime: number;
  lockUntil: number;
}

export interface SwipeStart {
  x: number;
  y: number;
  time: number;
}

export interface SwipeEnd {
  x: number;
  y: number;
  time: number;
}

/** Normalizes wheel deltas to pixels for pixel, line, and page delta modes. */
export const normalizeWheelDelta = ({
  deltaY,
  deltaMode,
  pageHeight,
}: {
  deltaY: number;
  deltaMode: number;
  pageHeight: number;
}): number => {
  if (deltaMode === 1) return deltaY * WHEEL_LINE_PX;
  if (deltaMode === 2) return deltaY * pageHeight;
  return deltaY;
};

/**
 * Advances the wheel accumulator and returns a direction once per notch or gesture.
 * The lock slides with momentum events and re-arms only after a quiet gap.
 */
export const wheelDirection = ({
  state,
  deltaY,
  now,
}: {
  state: WheelState;
  deltaY: number;
  now: number;
}): GestureDirection => {
  if (now < state.lockUntil) {
    state.accum = 0;
    state.lastTime = now;
    state.lockUntil = Math.max(state.lockUntil, now + WHEEL_QUIET_MS);
    return 0;
  }
  if (now - state.lastTime > WHEEL_QUIET_MS) state.accum = 0;
  state.lastTime = now;
  state.accum += deltaY;
  if (Math.abs(state.accum) < WHEEL_THRESHOLD) return 0;
  const direction: GestureDirection = state.accum > 0 ? 1 : -1;
  state.accum = 0;
  state.lockUntil = now + WHEEL_LOCK_MS;
  return direction;
};

/** Returns +1 for a left/up swipe (next scene) and -1 for right/down (previous scene). */
export const swipeDirection = ({ start, end }: { start: SwipeStart; end: SwipeEnd }): GestureDirection => {
  if (end.time - start.time > SWIPE_MAX_MS) return 0;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.abs(dx) < SWIPE_MIN_PX && Math.abs(dy) < SWIPE_MIN_PX) return 0;
  const horizontal = Math.abs(dx) > Math.abs(dy);
  const primary = horizontal ? dx : dy;
  return primary < 0 ? 1 : -1;
};
