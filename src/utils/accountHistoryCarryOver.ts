/**
 * The v3 sign-in switch gives every account a new id, while history saved on this
 * device is filed under the old one. Once the server says which old id an account
 * had, this copies that history under the new id. The old copies stay.
 */
import { getStorageScope } from './storageScope';

/** Fired on `window` after history was copied, so open views can read it again. */
export const HISTORY_CARRIED_OVER_EVENT = 'gfc-history-carried-over';

const DONE_PREFIX = 'gfc-history-carried-over';
const CYCLE_CLAIM_KEY = 'gfc-cycle-history-claim';

type Item = Record<string, unknown>;
type AccountId = string;
type StorageKey = string;
/** The raw text kept under a storage key. */
type StoredValue = string;

const parse = (value: StoredValue): unknown => {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

/** Joins two lists by identity, letting `current` win a clash. */
const union = (previous: Item[], current: Item[], identity: (item: Item) => string): Item[] =>
  Array.from(new Map([...previous, ...current].map((item) => [identity(item), item])).values());

type Merger = (before: unknown, after: unknown) => string | null;

/** Latest save of a forecast wins. */
const mergeLedgers: Merger = (before, after) => {
  if (!Array.isArray(before) || !Array.isArray(after)) return null;
  const ordered = [...before, ...after].sort((a, b) => String(a.savedAt).localeCompare(String(b.savedAt)));
  return JSON.stringify(union(ordered, [], (item) => `${item.workspaceId}|${item.date}`));
};

/** Grade cards are kept newest first. */
const mergeCards: Merger = (before, after) => {
  if (!Array.isArray(before) || !Array.isArray(after)) return null;
  const cards = union(before, after, (item) => String(item.id));
  return JSON.stringify(cards.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))));
};

interface Stats {
  totalCyclesMade: number;
  totalForecastsMade: number;
  forecastStreak?: number;
  lastSavedCycleDate?: string;
}

interface History {
  cycles: Item[];
  lifetimeCycleStats?: Stats;
}

/** Reads both stored formats: a snapshot object, or the older plain list of cycles. */
const readHistory = (value: unknown): History | null => {
  if (Array.isArray(value)) return { cycles: value };
  return Array.isArray((value as History | null)?.cycles) ? (value as History) : null;
};

/** Lifetime totals of a history; a plain list only knows about the cycles it holds. */
const statsOf = ({ cycles, lifetimeCycleStats }: History): Stats =>
  lifetimeCycleStats ?? {
    totalCyclesMade: cycles.length,
    totalForecastsMade: cycles.reduce((total, cycle) => total + ((cycle.stats as Item | undefined)?.forecastDays as number ?? 0), 0),
  };

/** Adds the totals of both accounts and keeps the streak that ends last. */
const addStats = (before: Stats, after: Stats): Stats => {
  const latest = String(before.lastSavedCycleDate ?? '') > String(after.lastSavedCycleDate ?? '') ? before : after;
  return {
    ...latest,
    totalCyclesMade: before.totalCyclesMade + after.totalCyclesMade,
    totalForecastsMade: before.totalForecastsMade + after.totalForecastsMade,
  };
};

/** Saved cycles are kept oldest first. */
const mergeCycles: Merger = (before, after) => {
  const previous = readHistory(before);
  if (!previous) return null;
  const current = readHistory(after);
  if (!current) return JSON.stringify(previous);
  return JSON.stringify({
    cycles: union(previous.cycles, current.cycles, (item) => String(item.id)),
    lifetimeCycleStats: addStats(statsOf(previous), statsOf(current)),
  });
};

const MERGERS: Array<[string, Merger]> = [
  ['gfc-forecast-ledger-v1:', mergeLedgers],
  ['gfc-forecast-grade-cards-v1:', mergeCards],
  ['gfc-cycle-history:', mergeCycles],
];

/** Combines an old and a new value for one key, or returns null to keep the new one. */
const merge = (key: StorageKey, previous: StoredValue, current: StoredValue): string | null => {
  const merger = MERGERS.find(([prefix]) => key.startsWith(prefix))?.[1];
  return merger ? merger(parse(previous), parse(current)) : null;
};

/** Returns where an old account's key belongs under the new id, or null for any other key. */
const targetKey = (key: StorageKey, oldId: AccountId, newId: AccountId): string | null => {
  const oldScope = `:${getStorageScope(oldId)}`;
  if (key.endsWith(oldScope)) return `${key.slice(0, -oldScope.length)}:${getStorageScope(newId)}`;
  // Grade history uses `:user:<id>`, with a card id after it for snapshots.
  const marker = `:user:${oldId}`;
  if (key.endsWith(marker) || key.includes(`${marker}:`)) return key.replace(marker, `:user:${newId}`);
  return null;
};

const copyKey = (key: StorageKey, target: StorageKey): void => {
  const previous = localStorage.getItem(key);
  if (previous === null) return;
  const current = localStorage.getItem(target);
  const next = current === null ? previous : merge(target, previous, current);
  if (next !== null) localStorage.setItem(target, next);
};

const storedKeys = (): string[] =>
  Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index) as string);

/** Old keys already copied to this account, so nothing is added twice or brought back after a delete. */
const readDone = (newId: AccountId): string[] => {
  const value = parse(localStorage.getItem(`${DONE_PREFIX}:${newId}`) ?? '[]');
  return Array.isArray(value) ? (value as string[]) : [];
};

/** Keys filed under an id from before the switch. New ids all start with `user_`. */
const OLD_ACCOUNT_KEY = /:user[-:](?!user_)/;

/** True when this device holds older account history that `newId` has not taken over. */
export const hasUncarriedHistory = (newId: AccountId): boolean => {
  try {
    const done = new Set(readDone(newId));
    return storedKeys().some((key) => !key.startsWith(DONE_PREFIX) && OLD_ACCOUNT_KEY.test(key) && !done.has(key));
  } catch {
    return false;
  }
};

/**
 * Records one key, then copies it. Recording first means a full storage can never
 * leave a copy unrecorded, which a retry would add to the totals again.
 */
const carryKey = (key: StorageKey, target: StorageKey, newId: AccountId): void => {
  const doneKey = `${DONE_PREFIX}:${newId}`;
  const done = readDone(newId);
  try {
    localStorage.setItem(doneKey, JSON.stringify([...done, key]));
  } catch {
    return;
  }
  try {
    copyKey(key, target);
  } catch {
    localStorage.setItem(doneKey, JSON.stringify(done));
  }
};

/**
 * Copies history from `oldId` to `newId`, once per key. A failed write (full
 * storage) leaves that key for the next sign-in.
 */
export const carryOverAccountHistory = (oldId: AccountId, newId: AccountId): void => {
  if (oldId === newId) return;
  try {
    const done = new Set(readDone(newId));
    const moves = storedKeys()
      .filter((key) => !done.has(key))
      .map((key) => [key, targetKey(key, oldId, newId)] as const)
      .filter((move): move is readonly [string, string] => move[1] !== null);
    if (localStorage.getItem(CYCLE_CLAIM_KEY) === oldId) localStorage.setItem(CYCLE_CLAIM_KEY, newId);
    if (moves.length === 0) return;
    moves.forEach(([key, target]) => carryKey(key, target, newId));
    window.dispatchEvent(new Event(HISTORY_CARRIED_OVER_EVENT));
  } catch {
    // Storage blocked: sign-in must still work.
  }
};
