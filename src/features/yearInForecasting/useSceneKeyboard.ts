/** Arrow, page, and space keys move one scene; Escape closes the review drawer. */
import { useEffect } from 'react';
import {
  isEditableTarget,
  isModifiedKeyEvent,
  runSceneIntent,
  sceneIntentForKey,
  type SceneIntentActions,
} from './keyboardNavigation';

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
      const intent = sceneIntentForKey({ key: event.key, target });
      if (!intent) return;
      event.preventDefault();
      runSceneIntent({ intent, actions });
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [actions, onCloseReview, reviewOpen]);
};
