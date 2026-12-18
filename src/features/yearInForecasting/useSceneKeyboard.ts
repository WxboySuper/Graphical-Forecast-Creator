/** Arrow, page, and space keys move one scene; Escape closes the review drawer. */
import { useEffect } from 'react';
import {
  isEditableTarget,
  isModifiedKeyEvent,
  runSceneIntent,
  sceneIntentForKey,
  type SceneIntentActions,
} from './keyboardNavigation';
import { hasScrollableAncestorWithinScene } from './useSceneGestures';

const SCROLL_KEYS = new Set(['ArrowDown', 'PageDown', 'ArrowUp', 'PageUp']);

/** True when a vertical scroll key should scroll scene content instead of changing scenes. */
const scrollKeyIsBlocked = ({ key, target }: { key: string; target: HTMLElement | null }): boolean => {
  if (!SCROLL_KEYS.has(key)) return false;
  const scene = target?.closest('.yif-scene') as HTMLElement | null;
  return scene ? hasScrollableAncestorWithinScene(target, scene) : false;
};

export interface SceneKeyboardOptions {
  reviewOpen: boolean;
  onCloseReview: () => void;
  actions: SceneIntentActions;
}

/** Registers the window keydown listener for scene navigation and review close. */
export const useSceneKeyboard = ({ reviewOpen, onCloseReview, actions }: SceneKeyboardOptions): void => {
  useEffect(() => {
    /** Handles one keydown event for review close or scene navigation. */
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isModifiedKeyEvent({ event })) return;
      if (reviewOpen) {
        if (event.key === 'Escape') {
          event.preventDefault();
          onCloseReview();
        }
        return;
      }
      const target = event.target as HTMLElement | null;
      if (isEditableTarget({ target })) return;
      if (scrollKeyIsBlocked({ key: event.key, target })) return;
      const intent = sceneIntentForKey({ key: event.key, target });
      if (!intent) return;
      event.preventDefault();
      runSceneIntent({ intent, actions });
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [actions, onCloseReview, reviewOpen]);
};
