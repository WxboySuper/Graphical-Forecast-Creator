/**
 * Forecast Grade history persistence helpers. This module defines the local
 * storage format and loads, validates, and saves historical grade snapshots.
 */
import type { GradeAccountTier, GradeCard, GradeSnapshot } from '../../types/forecastGrade';
import { isGradeSnapshot } from './gradeSnapshotValidation';
import { isWithinHistoryRetention } from '../historyRetention';

/**
 * Local persistence for Forecast Grade history (PR 05 — sources-history).
 *
 * Grade cards are the trend-only history kept for signed-in accounts: about 13
 * months, and never fewer than the latest 25. Snapshots are immutable full
 * records stored for premium accounts to enable restore, kept for the latest 25
 * cards only. Every completed run prepends a new card. Signed-out sessions keep
 * no history.
 */

/** Cards the UI shows, and cards that keep a premium snapshot. */
export const GRADE_HISTORY_LIMIT = 25;

const CARDS_PREFIX = 'gfc-forecast-grade-cards-v1';
const SNAPSHOT_PREFIX = 'gfc-forecast-grade-snapshot-v1';

/** Stable per-account storage scope. Signed-out sessions are not persisted. */
export const accountScope = (tier: GradeAccountTier, userId?: string): string | null => {
  if (tier === 'signed-out' || !userId) {
    return null;
  }
  return `user:${userId}`;
};

/** Returns the storage key for a scope's grade card list. */
const cardsKey = (scope: string): string => `${CARDS_PREFIX}:${scope}`;

/** Returns the storage key for one card's premium snapshot. */
const snapshotKey = (scope: string, cardId: string): string =>
  `${SNAPSHOT_PREFIX}:${scope}:${cardId}`;

/** Returns local storage when available, or null when access is blocked. */
const safeStorage = (): Storage | null => {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
};

/** Reads every retained grade card for a scope, newest first. */
const parseGradeCards = (raw: string, strict: boolean): GradeCard[] => {
  const parsed: unknown = JSON.parse(raw);
  if (strict && !Array.isArray(parsed)) throw new Error('Invalid grade history');
  return Array.isArray(parsed) ? (parsed as GradeCard[]).filter((card) => Boolean(card?.id)) : [];
};

const readGradeCards = (scope: string, strict: boolean): GradeCard[] => {
  const storage = safeStorage();
  if (!storage) {
    if (strict) throw new Error('Grade history unavailable');
    return [];
  }
  const raw = storage.getItem(cardsKey(scope));
  return raw ? parseGradeCards(raw, strict) : [];
};

export const loadGradeCards = (scope: string | null, strict = false): GradeCard[] => {
  if (!scope) {
    return [];
  }
  try {
    return readGradeCards(scope, strict);
  } catch (error) {
    if (strict) throw error;
    return [];
  }
};

/**
 * Persists a card list for a scope. Returns whether `setItem` completed
 * successfully so the caller can defer side effects that should only happen once
 * history is durably updated.
 */
const persistCards = (scope: string, cards: GradeCard[]): boolean => {
  const storage = safeStorage();
  if (!storage) {
    return false;
  }
  try {
    storage.setItem(cardsKey(scope), JSON.stringify(cards));
    return true;
  } catch {
    // Ignore quota / serialization failures; history is best-effort.
    return false;
  }
};

/** Persists a snapshot under the card id, returning whether the write succeeded. */
const persistSnapshot = (params: { scope: string; cardId: string; snapshot: GradeSnapshot }): boolean => {
  const storage = safeStorage();
  if (!storage) {
    return false;
  }
  try {
    storage.setItem(snapshotKey(params.scope, params.cardId), JSON.stringify(params.snapshot));
    return true;
  } catch {
    // Snapshot persistence is best-effort.
    return false;
  }
};

/** Removes snapshots for the supplied card ids. Best-effort. */
const evictSnapshots = (params: { scope: string; cardIds: string[] }): void => {
  const storage = safeStorage();
  if (!storage) {
    return;
  }
  for (const id of params.cardIds) {
    try {
      storage.removeItem(snapshotKey(params.scope, id));
    } catch {
      // Ignore.
    }
  }
};

/**
 * Persists the retained card list. On a full quota, retries with progressively
 * shorter lists down to the display limit, since a new card can be larger than
 * the card it replaces even at the same list length.
 */
const persistRetainedCards = (params: { scope: string; cards: GradeCard[] }): boolean => {
  const smallest = Math.min(params.cards.length, GRADE_HISTORY_LIMIT);
  for (let length = params.cards.length; length >= smallest; length -= 1) {
    if (persistCards(params.scope, params.cards.slice(0, length))) return true;
  }
  return false;
};

export interface RecordGradeOptions {
  scope: string | null;
  card: GradeCard;
  /** Immutable snapshot stored only for premium accounts. */
  snapshot?: GradeSnapshot;
}

/**
 * Records a completed run and returns the latest cards for display. When a
 * snapshot is supplied (premium), it is written under the card id for restore.
 * Cards past the latest 25 stay as trend-only records while inside the retention
 * window, and their snapshots are removed to bound storage, but only after the
 * new card list is durably persisted — otherwise a failed write would orphan the
 * live snapshots. `hasSnapshot` never claims a snapshot that was not stored.
 */
export const recordGradeResult = ({ scope, card, snapshot }: RecordGradeOptions): GradeCard[] => {
  if (!scope) {
    return [];
  }
  const existing = loadGradeCards(scope);
  const snapshotPersisted = snapshot
    ? persistSnapshot({ scope, cardId: card.id, snapshot })
    : false;
  const next = [snapshot && !snapshotPersisted ? { ...card, hasSnapshot: false } : card, ...existing];
  const recent = next.slice(0, GRADE_HISTORY_LIMIT);
  const older = next.slice(GRADE_HISTORY_LIMIT);
  const retained = [
    ...recent,
    ...older
      .filter((entry) => isWithinHistoryRetention(entry.createdAt))
      .map((entry) => ({ ...entry, hasSnapshot: false })),
  ];

  const cardsPersisted = persistRetainedCards({ scope, cards: retained });

  if (cardsPersisted) {
    evictSnapshots({ scope, cardIds: older.map((entry) => entry.id) });
  }

  return recent;
};

export interface LoadGradeSnapshotParams {
  scope: string | null;
  cardId: string;
}

/** Loads the immutable full snapshot for a card, if one was stored (premium). */
export const loadGradeSnapshot = ({ scope, cardId }: LoadGradeSnapshotParams): GradeSnapshot | null => {
  if (!scope) {
    return null;
  }
  const storage = safeStorage();
  if (!storage) {
    return null;
  }
  try {
    const raw = storage.getItem(snapshotKey(scope, cardId));
    if (!raw) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    return isGradeSnapshot(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

/** Clears all grade history for a scope (cards and snapshots). */
export const clearGradeHistory = (scope: string | null): void => {
  if (!scope) {
    return;
  }
  const storage = safeStorage();
  if (!storage) {
    return;
  }
  const cards = loadGradeCards(scope);
  try {
    storage.removeItem(cardsKey(scope));
    for (const card of cards) {
      storage.removeItem(snapshotKey(scope, card.id));
    }
  } catch {
    // Ignore.
  }
};
