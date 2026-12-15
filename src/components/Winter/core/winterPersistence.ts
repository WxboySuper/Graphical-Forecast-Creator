/**
 * On-device persistence for the Winter workspace. The first visit starts from
 * an empty forecast; a saved forecast is restored only when its stored JSON
 * passes sanitization. Drafts are scoped by signed-in account so shared
 * browsers never show one account's Winter forecast to another. Malformed or
 * unavailable storage falls back to an empty forecast and never reaches the editor.
 */
import { getScopedStorageKey, getStorageScope } from '../../../utils/storageScope';
import { createBlankDoc, sanitizeWinterDoc } from './winterModel';
import type { WinterForecastDoc } from './winterTypes';

export const WINTER_STORAGE_BASE_KEY = 'gfc-winter-workspace-draft-v1';
export const WINTER_STORAGE_KEY = getScopedStorageKey(WINTER_STORAGE_BASE_KEY, 'anonymous');

/** Returns the account-scoped storage key for a Winter local draft. */
export const getWinterStorageKey = (userId?: string | null): string =>
  getScopedStorageKey(WINTER_STORAGE_BASE_KEY, getStorageScope(userId));

/** Parses stored or imported JSON into a safe Winter forecast, or null when unusable. */
export const parseStoredDoc = (raw: string | null): WinterForecastDoc | null => {
  if (!raw) return null;
  try {
    return sanitizeWinterDoc(JSON.parse(raw));
  } catch {
    return null;
  }
};

/** Loads a local Winter draft for the account, falling back to an empty forecast on a first visit or bad data. */
export const loadWinterDoc = (userId?: string | null): WinterForecastDoc => {
  if (typeof window === 'undefined') return createBlankDoc();
  try {
    return parseStoredDoc(window.localStorage.getItem(getWinterStorageKey(userId))) ?? createBlankDoc();
  } catch {
    return createBlankDoc();
  }
};

/** Writes a Winter draft to the account-scoped local key. Returns false when storage is unavailable. */
export const saveWinterDoc = (doc: WinterForecastDoc, userId?: string | null): boolean => {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(getWinterStorageKey(userId), JSON.stringify(doc));
    return true;
  } catch {
    return false;
  }
};
