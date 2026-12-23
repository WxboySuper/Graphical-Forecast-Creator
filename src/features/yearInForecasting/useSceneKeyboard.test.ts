/** Vertical scroll keys leave overflowing scene content to the browser instead of changing scenes. */
import { renderHook } from '@testing-library/react';
import type { SceneIntentActions } from './keyboardNavigation';
import { useSceneKeyboard } from './useSceneKeyboard';

const defineScrollable = (
  element: HTMLElement,
  { overflowY, scrollHeight, clientHeight }: { overflowY: string; scrollHeight: number; clientHeight: number },
) => {
  element.style.overflowY = overflowY;
  Object.defineProperty(element, 'scrollHeight', { configurable: true, value: scrollHeight });
  Object.defineProperty(element, 'clientHeight', { configurable: true, value: clientHeight });
};

const renderSceneKeyboard = () => {
  const actions: SceneIntentActions = {
    goNext: jest.fn(),
    goPrev: jest.fn(),
    goToScene: jest.fn(),
    total: 10,
  };
  renderHook(() => useSceneKeyboard({ reviewOpen: false, onCloseReview: jest.fn(), actions }));
  return actions;
};

const createSceneTarget = ({ withPanel = true }: { withPanel?: boolean } = {}) => {
  const scene = document.createElement('section');
  scene.className = 'yif-scene';
  const target = document.createElement('span');
  let panel: HTMLDivElement | null = null;
  if (withPanel) {
    panel = document.createElement('div');
    panel.className = 'yif-rules__panel';
    panel.appendChild(target);
    scene.appendChild(panel);
  } else {
    scene.appendChild(target);
  }
  document.body.appendChild(scene);
  return { scene, panel, target };
};

const press = (target: HTMLElement, key: string): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};

describe('useSceneKeyboard scrollable content', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  test.each(['ArrowDown', 'PageDown', 'ArrowUp', 'PageUp'])(
    'leaves %s to scroll an overflowing rules panel inside the scene',
    (key) => {
      const { scene, panel, target } = createSceneTarget();
      defineScrollable(scene, { overflowY: 'auto', scrollHeight: 600, clientHeight: 600 });
      defineScrollable(panel as HTMLDivElement, { overflowY: 'auto', scrollHeight: 520, clientHeight: 260 });
      const actions = renderSceneKeyboard();

      const event = press(target, key);

      expect(actions.goNext).not.toHaveBeenCalled();
      expect(actions.goPrev).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(false);
    },
  );

  test('leaves ArrowDown to scroll an overflowing scene itself', () => {
    const { scene, target } = createSceneTarget({ withPanel: false });
    defineScrollable(scene, { overflowY: 'auto', scrollHeight: 700, clientHeight: 500 });
    const actions = renderSceneKeyboard();

    const event = press(target, 'ArrowDown');

    expect(actions.goNext).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  test('still navigates when the scene content does not overflow', () => {
    const { scene, panel, target } = createSceneTarget();
    defineScrollable(scene, { overflowY: 'auto', scrollHeight: 500, clientHeight: 600 });
    defineScrollable(panel as HTMLDivElement, { overflowY: 'auto', scrollHeight: 200, clientHeight: 260 });
    const actions = renderSceneKeyboard();

    const event = press(target, 'ArrowDown');

    expect(actions.goNext).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });
});
