/** Wheel navigation yields to scrollable content inside the active scene. */
import { createRef, type PointerEvent as ReactPointerEvent } from 'react';
import { act, renderHook } from '@testing-library/react';
import { hasScrollableAncestorWithinScene, useSceneGestures } from './useSceneGestures';

const defineScrollable = (element: HTMLElement, { overflowY, scrollHeight, clientHeight }: { overflowY: string; scrollHeight: number; clientHeight: number }) => {
  element.style.overflowY = overflowY;
  Object.defineProperty(element, 'scrollHeight', { configurable: true, value: scrollHeight });
  Object.defineProperty(element, 'clientHeight', { configurable: true, value: clientHeight });
};

describe('hasScrollableAncestorWithinScene', () => {
  test('blocks scene changes when the wheel starts inside a scrollable rules panel', () => {
    const scene = document.createElement('section');
    scene.className = 'yif-scene';
    defineScrollable(scene, { overflowY: 'auto', scrollHeight: 600, clientHeight: 600 });
    const panel = document.createElement('div');
    panel.className = 'yif-rules__panel';
    defineScrollable(panel, { overflowY: 'auto', scrollHeight: 520, clientHeight: 260 });
    const target = document.createElement('span');
    panel.appendChild(target);
    scene.appendChild(panel);

    expect(hasScrollableAncestorWithinScene(target, scene)).toBe(true);
  });

  test('returns false when neither the target ancestors nor the scene scroll', () => {
    const scene = document.createElement('section');
    scene.className = 'yif-scene';
    defineScrollable(scene, { overflowY: 'auto', scrollHeight: 500, clientHeight: 600 });
    const target = document.createElement('button');
    scene.appendChild(target);

    expect(hasScrollableAncestorWithinScene(target, scene)).toBe(false);
    expect(hasScrollableAncestorWithinScene(null, scene)).toBe(false);
  });
});

const pointerEvent = ({
  clientX,
  clientY,
  target,
}: {
  clientX: number;
  clientY: number;
  target: HTMLElement;
}): ReactPointerEvent<HTMLDivElement> =>
  ({ button: 0, clientX, clientY, target }) as unknown as ReactPointerEvent<HTMLDivElement>;

describe('useSceneGestures pointer cancel', () => {
  test('clears a pending swipe when the pointer is cancelled', () => {
    const goNext = jest.fn();
    const goPrev = jest.fn();
    const rootRef = createRef<HTMLDivElement>();
    const { result } = renderHook(() => useSceneGestures({ rootRef, reviewOpen: false, goNext, goPrev }));
    const target = document.createElement('div');

    expect(typeof result.current.onPointerCancel).toBe('function');
    act(() => {
      result.current.onPointerDown(pointerEvent({ clientX: 260, clientY: 120, target }));
      result.current.onPointerCancel(pointerEvent({ clientX: 260, clientY: 120, target }));
      result.current.onPointerUp(pointerEvent({ clientX: 80, clientY: 120, target }));
    });

    expect(goNext).not.toHaveBeenCalled();
    expect(goPrev).not.toHaveBeenCalled();
  });
});
