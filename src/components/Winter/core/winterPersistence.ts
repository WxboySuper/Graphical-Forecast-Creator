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
const SESSION_FALLBACK_PREFIX = 'gfc-winter-recovery:';

/** Returns the per-tab recovery key used when a local storage write fails. */
// skipcq: JS-D1001
const getFallbackKey = (key: string): string => `${SESSION_FALLBACK_PREFIX}${key}`;

/** Returns the account-scoped storage key for a Winter local draft. */
export const getWinterStorageKey = (userId?: string | null): string =>
  getScopedStorageKey(WINTER_STORAGE_BASE_KEY, getStorageScope(userId));

/** Parses stored or imported JSON into a safe Winter forecast, or null when unusable. */
export const parseStoredDoc = (raw: string | null): WinterForecastDoc | null => {
  if (!raw) return null;
  try {
    return sanitizeWinterDoc(JSON.parse(raw), { preserveIds: true });
  } catch {
    return null;
  }
};

/** Result of reading the legacy local Winter draft, with whether a stored draft was found. */
export interface WinterDocLoadOutcome {
  doc: WinterForecastDoc;
  stored: boolean;
}

/** Loads a local Winter draft for the account, falling back to an empty forecast on a first visit or bad data. */
export const loadWinterDocOutcome = (userId?: string | null): WinterDocLoadOutcome => {
  if (typeof window === 'undefined') return { doc: createBlankDoc(), stored: false };
  const key = getWinterStorageKey(userId);
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(key);
  } catch {
    raw = null;
  }
  const stored = parseStoredDoc(raw);
  if (stored) return { doc: stored, stored: true };
  try {
    raw = window.sessionStorage.getItem(getFallbackKey(key));
  } catch {
    raw = null;
  }
  const recovered = parseStoredDoc(raw);
  return recovered ? { doc: recovered, stored: true } : { doc: createBlankDoc(), stored: false };
};

/** Loads a local Winter draft for the account, falling back to an empty forecast on a first visit or bad data. */
export const loadWinterDoc = (userId?: string | null): WinterForecastDoc => loadWinterDocOutcome(userId).doc;

/**
 * Writes a Winter draft to the account-scoped local key. If local storage is
 * unavailable, keeps a per-tab session recovery copy and returns false so the
 * UI still warns that the write was not durable.
 */
export const saveWinterDoc = (doc: WinterForecastDoc, userId?: string | null): boolean => {
  if (typeof window === 'undefined') return false;
  const key = getWinterStorageKey(userId);
  const serialized = JSON.stringify(doc);
  try {
    window.localStorage.setItem(key, serialized);
    try { window.sessionStorage.removeItem(getFallbackKey(key)); } catch { /* recovery copy is best-effort */ }
    return true;
  } catch {
    try {
      window.sessionStorage.setItem(getFallbackKey(key), serialized);
    } catch {
      // No recovery storage available; callers surface the save error.
    }
    return false;
  }
};
