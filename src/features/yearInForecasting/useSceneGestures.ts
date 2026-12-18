/** Wires wheel and pointer gestures on the stage root to next/previous scene actions. */
import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import {
  normalizeWheelDelta,
  swipeDirection,
  wheelDirection,
  type GestureDirection,
  type SwipeStart,
  type WheelState,
} from './gestureMath';

export interface SceneGestureOptions {
  rootRef: RefObject<HTMLDivElement | null>;
  reviewOpen: boolean;
  goNext: () => void;
  goPrev: () => void;
}

const NON_SWIPE_SELECTOR = 'button, a, input, [data-no-swipe], .yif-review';
const SCROLLABLE_OVERFLOW = /(auto|scroll|overlay)/;

/** True when an element has its own vertical overflow that can consume wheel input. */
const elementCanScrollVertically = (element: HTMLElement): boolean => {
  const style = window.getComputedStyle(element);
  return SCROLLABLE_OVERFLOW.test(style.overflowY) && element.scrollHeight > element.clientHeight + 4;
};

/** True when the target or a closer ancestor within the scene has a vertical scroll area. */
export const hasScrollableAncestorWithinScene = (target: HTMLElement | null, scene: HTMLElement): boolean => {
  let node: HTMLElement | null = target;
  while (node) {
    if (elementCanScrollVertically(node)) return true;
    if (node === scene) return false;
    node = node.parentElement;
  }
  return false;
};

/** True when a wheel event should scroll or be ignored instead of changing scenes. */
export const wheelIsBlocked = ({ target, reviewOpen }: { target: HTMLElement | null; reviewOpen: boolean }): boolean => {
  if (reviewOpen) return true;
  if (target?.closest('.yif-review')) return true;
  const scene = target?.closest('.yif-scene') as HTMLElement | null;
  return scene ? hasScrollableAncestorWithinScene(target, scene) : false;
};

/** Moves to the next or previous scene for a gesture direction. */
const moveByDirection = ({ direction, goNext, goPrev }: { direction: GestureDirection; goNext: () => void; goPrev: () => void }): void => {
  if (direction > 0) goNext();
  else if (direction < 0) goPrev();
};

/** Records a swipe start unless the gesture began on a control or drawer. */
const beginSwipe = ({
  event,
  reviewOpen,
}: {
  event: ReactPointerEvent<HTMLDivElement>;
  reviewOpen: boolean;
}): SwipeStart | null => {
  if (reviewOpen) return null;
  if (event.button !== 0) return null;
  const target = event.target as HTMLElement | null;
  if (target?.closest(NON_SWIPE_SELECTOR)) return null;
  const scene = target?.closest('.yif-scene') as HTMLElement | null;
  if (scene && hasScrollableAncestorWithinScene(target, scene)) return null;
  return { x: event.clientX, y: event.clientY, time: performance.now() };
};

/** Resolves a completed swipe into a scene direction. */
const finishSwipe = ({
  start,
  event,
  reviewOpen,
}: {
  start: SwipeStart | null;
  event: ReactPointerEvent<HTMLDivElement>;
  reviewOpen: boolean;
}): GestureDirection => {
  if (!start) return 0;
  if (reviewOpen) return 0;
  return swipeDirection({ start, end: { x: event.clientX, y: event.clientY, time: performance.now() } });
};

/** Attaches the wheel listener and returns its cleanup. */
const attachWheelNavigation = ({
  node,
  wheelRef,
  reviewOpen,
  goNext,
  goPrev,
}: {
  node: HTMLDivElement;
  wheelRef: RefObject<WheelState>;
  reviewOpen: boolean;
  goNext: () => void;
  goPrev: () => void;
}): (() => void) => {
  /** Handles one wheel event, locking after each scene step. */
  const handleWheel = (event: WheelEvent) => {
    const target = event.target as HTMLElement | null;
    if (wheelIsBlocked({ target, reviewOpen })) return;
    const deltaY = normalizeWheelDelta({
      deltaY: event.deltaY,
      deltaMode: event.deltaMode,
      pageHeight: node.clientHeight,
    });
    const direction = wheelDirection({ state: wheelRef.current, deltaY, now: performance.now() });
    moveByDirection({ direction, goNext, goPrev });
  };
  node.addEventListener('wheel', handleWheel, { passive: true });
  return () => node.removeEventListener('wheel', handleWheel);
};

/** Returns pointer handlers and wires wheel navigation on the stage root. */
export const useSceneGestures = ({ rootRef, reviewOpen, goNext, goPrev }: SceneGestureOptions) => {
  const wheelRef = useRef<WheelState>({ accum: 0, lastTime: 0, lockUntil: 0 });
  const swipeRef = useRef<SwipeStart | null>(null);

  useEffect(() => {
    const node = rootRef.current;
    if (!node) return undefined;
    return attachWheelNavigation({ node, wheelRef, reviewOpen, goNext, goPrev });
  }, [goNext, goPrev, reviewOpen, rootRef]);

  /** Starts tracking a swipe gesture from the pointer position. */
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    swipeRef.current = beginSwipe({ event, reviewOpen });
  };

  /** Finishes a swipe gesture and moves a scene when it qualifies. */
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const direction = finishSwipe({ start: swipeRef.current, event, reviewOpen });
    swipeRef.current = null;
    moveByDirection({ direction, goNext, goPrev });
  };

  /** Drops a swipe the browser cancelled (for example after taking over a touch drag). */
  const onPointerCancel = () => {
    swipeRef.current = null;
  };

  return { onPointerDown, onPointerUp, onPointerCancel };
};
