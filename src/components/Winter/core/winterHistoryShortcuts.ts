/**
 * Keyboard undo and redo for Winter drawing history. The chords match Severe
 * (Ctrl/Cmd+Z, Ctrl+Y, Ctrl/Cmd+Shift+Z). Text entry keeps its own keys, and
 * the check also covers contenteditable, which the Severe typing check misses
 * and which the Winter discussion editor uses.
 */

export type WinterHistoryAction = 'undo' | 'redo' | null;

/** Returns the history action a keydown means, or null when it is not an undo or redo chord. */
export const getWinterHistoryAction = (
  event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey'>,
): WinterHistoryAction => {
  if (!(event.ctrlKey || event.metaKey) || !event.key) return null;
  const key = event.key.toLowerCase();
  if (key === 'y') return 'redo';
  if (key !== 'z') return null;
  return event.shiftKey ? 'redo' : 'undo';
};

const TEXT_ENTRY_SELECTOR = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/** True when the keydown target takes typed text, so history shortcuts must leave it alone. */
export const isWinterTextEntryTarget = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest(TEXT_ENTRY_SELECTOR) !== null;
