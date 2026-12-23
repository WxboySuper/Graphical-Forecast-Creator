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

const parse = (value: string): unknown => {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

/** Joins two lists by identity, letting `current` win a clash. */
const union = (previous: Item[], current: Item[], identity: (item: Item) => string): Item[] =>
  Array.from(new Map([...previous, ...current].map((item) => [identity(item), item])).values());

/** Combines an old and a new value for one key, or returns null to keep the new one. */
const merge = (key: string, previous: string, current: string): string | null => {
  const before = parse(previous);
  const after = parse(current);
  if (key.startsWith('gfc-forecast-ledger-v1:') && Array.isArray(before) && Array.isArray(after)) {
    // Oldest save first, so the latest save of a forecast wins.
    const ordered = [...before, ...after].sort((a, b) => String(a.savedAt).localeCompare(String(b.savedAt)));
    return JSON.stringify(union(ordered, [], (item) => `${item.workspaceId}|${item.date}`));
  }
  if (key.startsWith('gfc-forecast-grade-cards-v1:') && Array.isArray(before) && Array.isArray(after)) {
    const cards = union(before, after, (item) => String(item.id));
    return JSON.stringify(cards.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))));
  }
  if (key.startsWith('gfc-cycle-history:')) {
    const oldCycles = (before as { cycles?: unknown } | null)?.cycles;
    if (!Array.isArray(oldCycles)) return null;
    const newCycles = (after as { cycles?: unknown } | null)?.cycles;
    if (!Array.isArray(newCycles)) return previous;
    // Saved cycles are kept oldest first.
    return JSON.stringify({ ...(after as Item), cycles: union(oldCycles, newCycles, (item) => String(item.id)) });
  }
  return null;
};

/** Returns where an old account's key belongs under the new id, or null for any other key. */
const targetKey = (key: string, oldId: string, newId: string): string | null => {
  const oldScope = `:${getStorageScope(oldId)}`;
  if (key.endsWith(oldScope)) return `${key.slice(0, -oldScope.length)}:${getStorageScope(newId)}`;
  // Grade history uses `:user:<id>`, with a card id after it for snapshots.
  const marker = `:user:${oldId}`;
  if (key.endsWith(marker) || key.includes(`${marker}:`)) return key.replace(marker, `:user:${newId}`);
  return null;
};

const copyKey = (key: string, target: string): void => {
  const previous = localStorage.getItem(key);
  if (previous === null) return;
  const current = localStorage.getItem(target);
  const next = current === null ? previous : merge(target, previous, current);
  if (next !== null) localStorage.setItem(target, next);
};

/**
 * Copies history from `oldId` to `newId`, once per device. A failed write (full
 * storage) leaves it unfinished, so the next sign-in tries again.
 */
export const carryOverAccountHistory = (oldId: string, newId: string): void => {
  if (oldId === newId) return;
  try {
    const doneKey = `${DONE_PREFIX}:${newId}`;
    if (localStorage.getItem(doneKey) !== null) return;
    const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index) as string);
    const moves = keys
      .map((key) => [key, targetKey(key, oldId, newId)] as const)
      .filter((move): move is readonly [string, string] => move[1] !== null);
    if (moves.length === 0) return;
    let complete = true;
    moves.forEach(([key, target]) => {
      try {
        copyKey(key, target);
      } catch {
        complete = false;
      }
    });
    if (localStorage.getItem(CYCLE_CLAIM_KEY) === oldId) localStorage.setItem(CYCLE_CLAIM_KEY, newId);
    if (complete) localStorage.setItem(doneKey, oldId);
    window.dispatchEvent(new Event(HISTORY_CARRIED_OVER_EVENT));
  } catch {
    // Storage blocked: sign-in must still work.
  }
};
