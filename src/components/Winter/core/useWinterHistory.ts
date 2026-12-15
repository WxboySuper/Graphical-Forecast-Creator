/**
 * Area undo/redo history for the Winter workspace. Entries snapshot both the
 * area list and the layer list at edit time so undoing a deleted area after a
 * layer or category change restores the layer/category it still references.
 */
import { useCallback, useRef, useState } from 'react';
import type { WinterArea, WinterForecastDoc, WinterLayer } from './winterTypes';

const MAX_HISTORY = 50;
const COALESCE_WINDOW_MS = 1500;

interface HistoryEntry {
  areas: WinterArea[];
  layers: WinterLayer[];
}

interface HistoryStacks {
  past: HistoryEntry[];
  future: HistoryEntry[];
}

export interface WinterAreaHistoryController {
  commitAreas: (
    previous: WinterForecastDoc,
    updater: (areas: WinterArea[]) => WinterArea[],
    coalesceKey?: string,
  ) => WinterForecastDoc | null;
  undo: (current: WinterForecastDoc) => WinterForecastDoc | null;
  redo: (current: WinterForecastDoc) => WinterForecastDoc | null;
  reset: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

/** Restores any layers/categories missing after undo but referenced by the restored areas. */
// @codescene(disable:"Complex Method", disable:"Bumpy Road Ahead")
// skipcq: JS-D1001
const restoreMissingLayers = (
  currentLayers: WinterLayer[],
  snapshotLayers: WinterLayer[],
  areas: WinterArea[],
): WinterLayer[] => {
  const currentById = new Map(currentLayers.map((layer) => [layer.id, layer]));
  const restored: WinterLayer[] = snapshotLayers.map((snapshotLayer) => currentById.get(snapshotLayer.id) ?? snapshotLayer);
  for (const layer of currentLayers) {
    if (!restored.some((item) => item.id === layer.id)) restored.push(layer);
  }
  const required = new Map<string, Set<string>>();
  for (const area of areas) {
    if (!area.categoryId) continue;
    const set = required.get(area.layerId) ?? new Set<string>();
    set.add(area.categoryId);
    required.set(area.layerId, set);
  }
  return restored.map((layer) => {
    const needed = required.get(layer.id);
    if (!needed) return layer;
    const missing = [...needed].filter((categoryId) => !layer.categories.some((category) => category.id === categoryId));
    if (missing.length === 0) return layer;
    const snapshot = snapshotLayers.find((item) => item.id === layer.id);
    const restoredCategories = missing.flatMap((categoryId) => {
      const category = snapshot?.categories.find((item) => item.id === categoryId);
      return category ? [category] : [];
    });
    if (restoredCategories.length === 0) return layer;
    const order = new Map((snapshot?.categories ?? []).map((category, index) => [category.id, index]));
    const categories = [...layer.categories, ...restoredCategories]
      .map((category, index) => ({ category, index }))
      .sort((a, b) => {
        const orderA = order.get(a.category.id) ?? Number.MAX_SAFE_INTEGER;
        const orderB = order.get(b.category.id) ?? Number.MAX_SAFE_INTEGER;
        return orderA === orderB ? a.index - b.index : orderA - orderB;
      })
      .map(({ category }) => category);
    return { ...layer, categories };
  });
};

/** Keeps bounded past/future area snapshots for the active Winter forecast. */
// @codescene(disable:"Complex Method", disable:"Large Method", disable:"Overall Code Complexity")
export const useWinterHistory = (): WinterAreaHistoryController => {
  const [history, setHistory] = useState<HistoryStacks>({ past: [], future: [] });
  const historyRef = useRef<HistoryStacks>({ past: [], future: [] });
  const lastEditRef = useRef<{ key: string; at: number } | null>(null);

  // skipcq: JS-D1001
  const reset = useCallback(() => {
    const empty: HistoryStacks = { past: [], future: [] };
    historyRef.current = empty;
    lastEditRef.current = null;
    setHistory(empty);
  }, []);

  // skipcq: JS-D1001
  const commitAreas = useCallback((
    previous: WinterForecastDoc,
    updater: (areas: WinterArea[]) => WinterArea[],
    coalesceKey?: string,
  ): WinterForecastDoc | null => {
    const nextAreas = updater(previous.areas);
    if (nextAreas === previous.areas) return null;
    const now = Date.now();
    const last = lastEditRef.current;
    const merges = Boolean(coalesceKey) && last !== null && last.key === coalesceKey && now - last.at < COALESCE_WINDOW_MS;
    const stacks = historyRef.current;
    const entry: HistoryEntry = { areas: previous.areas, layers: previous.layers };
    const past = merges ? stacks.past : [...stacks.past, entry].slice(-MAX_HISTORY);
    const nextStacks: HistoryStacks = { past, future: [] };
    historyRef.current = nextStacks;
    setHistory(nextStacks);
    lastEditRef.current = coalesceKey ? { key: coalesceKey, at: now } : null;
    return { ...previous, areas: nextAreas };
  }, []);

  // skipcq: JS-D1001
  const undo = useCallback((current: WinterForecastDoc): WinterForecastDoc | null => {
    const previous = historyRef.current.past[historyRef.current.past.length - 1];
    if (!previous) return null;
    const currentEntry: HistoryEntry = { areas: current.areas, layers: current.layers };
    const nextStacks: HistoryStacks = {
      past: historyRef.current.past.slice(0, -1),
      future: [...historyRef.current.future, currentEntry],
    };
    historyRef.current = nextStacks;
    setHistory(nextStacks);
    lastEditRef.current = null;
    const layers = restoreMissingLayers(current.layers, previous.layers, previous.areas);
    return { ...current, layers, areas: previous.areas };
  }, []);

  // skipcq: JS-D1001
  const redo = useCallback((current: WinterForecastDoc): WinterForecastDoc | null => {
    const nextEntry = historyRef.current.future[historyRef.current.future.length - 1];
    if (!nextEntry) return null;
    const currentEntry: HistoryEntry = { areas: current.areas, layers: current.layers };
    const nextStacks: HistoryStacks = {
      past: [...historyRef.current.past, currentEntry].slice(-MAX_HISTORY),
      future: historyRef.current.future.slice(0, -1),
    };
    historyRef.current = nextStacks;
    setHistory(nextStacks);
    lastEditRef.current = null;
    const layers = restoreMissingLayers(current.layers, nextEntry.layers, nextEntry.areas);
    return { ...current, layers, areas: nextEntry.areas };
  }, []);

  return {
    commitAreas,
    undo,
    redo,
    reset,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
  };
};
