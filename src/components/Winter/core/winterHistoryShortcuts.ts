/**
 * Keyboard undo and redo for Winter drawing history. The chords match Severe
 * (Ctrl/Cmd+Z, Ctrl+Y, Ctrl/Cmd+Shift+Z). Text entry keeps its own keys, and
 * the check also covers contenteditable, which the Severe typing check misses
 * and which the Winter discussion editor uses.
 */
import { useEffect } from 'react';

export type WinterHistoryAction = 'undo' | 'redo' | null;

const historyActionForKey = (key: string, shiftKey: boolean): WinterHistoryAction => {
  if (key === 'y') return 'redo';
  if (key === 'z') return shiftKey ? 'redo' : 'undo';
  return null;
};

/** Returns the history action a keydown means, or null when it is not an undo or redo chord. */
export const getWinterHistoryAction = (
  event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey'>,
): WinterHistoryAction => {
  if (!event.key) return null;
  if (!(event.ctrlKey || event.metaKey)) return null;
  return historyActionForKey(event.key.toLowerCase(), event.shiftKey);
};

const TEXT_ENTRY_SELECTOR = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/** True when the keydown target takes typed text, so history shortcuts must leave it alone. */
export const isWinterTextEntryTarget = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest(TEXT_ENTRY_SELECTOR) !== null;

/** Routes Winter undo/redo chords to the controller while it is enabled. */
export const useWinterHistoryShortcuts = (enabled: boolean, undo: () => void, redo: () => void): void => {
  useEffect(() => {
    if (!enabled) return undefined;
    // skipcq: JS-D1001
    const handleHistoryKey = (event: KeyboardEvent): void => {
      const action = getWinterHistoryAction(event);
      if (!action || isWinterTextEntryTarget(event.target)) return;
      event.preventDefault();
      if (action === 'undo') undo();
      else redo();
    };
    window.addEventListener('keydown', handleHistoryKey);
    return () => window.removeEventListener('keydown', handleHistoryKey);
  }, [enabled, undo, redo]);
};
