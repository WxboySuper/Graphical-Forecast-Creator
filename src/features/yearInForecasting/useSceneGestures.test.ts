/** Wheel navigation yields to scrollable content inside the active scene. */
import { hasScrollableAncestorWithinScene } from './useSceneGestures';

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
