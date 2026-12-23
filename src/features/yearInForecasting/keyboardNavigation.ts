/** Pure keyboard-intent helpers for scene navigation. */

export type SceneIntent = 'next' | 'prev' | 'first' | 'last';

const KEY_INTENTS: Record<string, SceneIntent> = {
  ArrowRight: 'next',
  ArrowDown: 'next',
  PageDown: 'next',
  ArrowLeft: 'prev',
  ArrowUp: 'prev',
  PageUp: 'prev',
  Home: 'first',
  End: 'last',
};

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/** True when keyboard input belongs to a form field or editable element. */
export const isEditableTarget = ({ target }: { target: HTMLElement | null }): boolean => {
  if (!target) return false;
  return EDITABLE_TAGS.has(target.tagName) || target.isContentEditable;
};

/** True for handled, modifier-held, or otherwise claimed key events. */
export const isModifiedKeyEvent = ({ event }: { event: KeyboardEvent }): boolean =>
  event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey;

/** Treats Space on the page body as a next-scene intent. */
const spaceIntent = ({ key, target }: { key: string; target: HTMLElement | null }): SceneIntent | null => {
  const onPageBody = target === null || target === document.body;
  return key === ' ' && onPageBody ? 'next' : null;
};

/** Maps a key press to a scene navigation intent, if any. */
export const sceneIntentForKey = ({ key, target }: { key: string; target: HTMLElement | null }): SceneIntent | null =>
  KEY_INTENTS[key] ?? spaceIntent({ key, target });

export interface SceneIntentActions {
  goNext: () => void;
  goPrev: () => void;
  goToScene: (index: number) => void;
  total: number;
}

/** Runs the navigation action for a resolved scene intent. */
export const runSceneIntent = ({ intent, actions }: { intent: SceneIntent; actions: SceneIntentActions }): void => {
  if (intent === 'next') actions.goNext();
  else if (intent === 'prev') actions.goPrev();
  else if (intent === 'first') actions.goToScene(0);
  else actions.goToScene(actions.total - 1);
};
