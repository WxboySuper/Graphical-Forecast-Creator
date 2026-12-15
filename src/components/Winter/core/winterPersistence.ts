/**
 * On-device persistence for the Winter workspace. The first visit starts from
 * an empty forecast; a saved forecast is restored only when its stored JSON
 * passes sanitization. Malformed or unavailable storage falls back to an empty
 * forecast and never reaches the editor.
 */
import { createBlankDoc, sanitizeWinterDoc } from './winterModel';
import type { WinterForecastDoc } from './winterTypes';

export const WINTER_STORAGE_KEY = 'gfc-winter-workspace-draft-v1';

/** Parses stored or imported JSON into a safe Winter forecast, or null when unusable. */
export const parseStoredDoc = (raw: string | null): WinterForecastDoc | null => {
  if (!raw) return null;
  try {
    return sanitizeWinterDoc(JSON.parse(raw));
  } catch {
    return null;
  }
};

/** Loads the local Winter draft, falling back to an empty forecast on a first visit or bad data. */
export const loadWinterDoc = (): WinterForecastDoc => {
  if (typeof window === 'undefined') return createBlankDoc();
  try {
    return parseStoredDoc(window.localStorage.getItem(WINTER_STORAGE_KEY)) ?? createBlankDoc();
  } catch {
    return createBlankDoc();
  }
};

/** Writes the Winter draft to local storage. Returns false when storage is unavailable. */
export const saveWinterDoc = (doc: WinterForecastDoc): boolean => {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(WINTER_STORAGE_KEY, JSON.stringify(doc));
    return true;
  } catch {
    return false;
  }
};
