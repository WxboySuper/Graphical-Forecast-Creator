/** Wires wheel and pointer gestures on the stage root to next/previous scene actions. */
import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { swipeDirection, wheelDirection, type GestureDirection, type SwipeStart, type WheelState } from './gestureMath';

export interface SceneGestureOptions {
  rootRef: RefObject<HTMLDivElement | null>;
  reviewOpen: boolean;
  goNext: () => void;
  goPrev: () => void;
}

const NON_SWIPE_SELECTOR = 'button, a, input, [data-no-swipe], .yif-review';

const wheelIsBlocked = ({ target, reviewOpen }: { target: HTMLElement | null; reviewOpen: boolean }): boolean => {
  if (reviewOpen) return true;
  if (target?.closest('.yif-review')) return true;
  const scene = target?.closest('.yif-scene') as HTMLElement | null;
  return Boolean(scene && scene.scrollHeight > scene.clientHeight + 4);
};

const moveByDirection = ({ direction, goNext, goPrev }: { direction: GestureDirection; goNext: () => void; goPrev: () => void }): void => {
  if (direction > 0) goNext();
  else if (direction < 0) goPrev();
};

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
  return { x: event.clientX, y: event.clientY, time: performance.now() };
};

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
  const handleWheel = (event: WheelEvent) => {
    const target = event.target as HTMLElement | null;
    if (wheelIsBlocked({ target, reviewOpen })) return;
    const direction = wheelDirection({ state: wheelRef.current, deltaY: event.deltaY, now: performance.now() });
    moveByDirection({ direction, goNext, goPrev });
  };
  node.addEventListener('wheel', handleWheel, { passive: true });
  return () => node.removeEventListener('wheel', handleWheel);
};

export const useSceneGestures = ({ rootRef, reviewOpen, goNext, goPrev }: SceneGestureOptions) => {
  const wheelRef = useRef<WheelState>({ accum: 0, lastTime: 0, lockUntil: 0 });
  const swipeRef = useRef<SwipeStart | null>(null);

  useEffect(() => {
    const node = rootRef.current;
    if (!node) return undefined;
    return attachWheelNavigation({ node, wheelRef, reviewOpen, goNext, goPrev });
  }, [goNext, goPrev, reviewOpen, rootRef]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    swipeRef.current = beginSwipe({ event, reviewOpen });
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const direction = finishSwipe({ start: swipeRef.current, event, reviewOpen });
    swipeRef.current = null;
    moveByDirection({ direction, goNext, goPrev });
  };

  return { onPointerDown, onPointerUp };
};
