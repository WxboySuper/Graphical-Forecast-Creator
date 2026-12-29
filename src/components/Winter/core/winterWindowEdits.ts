/**
 * Pure document edits for editing and deleting Winter time windows and timeline entries.
 * The panels call these through the workspace actions, so both layouts share one behavior.
 */
import type { WinterArea, WinterForecastDoc, WinterTimelineEntry, WinterWindow, WinterWindowType } from './winterTypes';

export interface WindowEditInput {
  id: string;
  name: string;
  type: WinterWindowType;
  starts: string;
  ends: string;
}

export interface TimelineEditInput {
  id: string;
  time: string;
  title: string;
  note: string;
  windowId: string | null;
}

/** Areas drawn in a window, which a window delete removes. */
export const areasInWindow = (doc: Pick<WinterForecastDoc, 'areas'>, windowId: string): WinterArea[] =>
  doc.areas.filter((area) => area.windowId === windowId);

/** Timeline entries linked to a window, which a window delete unlinks. */
export const timelineLinksToWindow = (doc: Pick<WinterForecastDoc, 'timeline'>, windowId: string): WinterTimelineEntry[] =>
  doc.timeline.filter((entry) => entry.windowId === windowId);

/** Replaces one window's name, type, and times. Returns the same document when the id is unknown. */
export const updateWindowInDoc = (doc: WinterForecastDoc, input: WindowEditInput): WinterForecastDoc => {
  if (!doc.windows.some((window) => window.id === input.id)) return doc;
  return {
    ...doc,
    windows: doc.windows.map((window) => (window.id === input.id
      ? { ...window, name: input.name, type: input.type, starts: input.starts, ends: input.ends }
      : window)),
  };
};

/**
 * Deletes a window with its areas. Timeline entries that pointed at it stay, unlinked.
 * When the deleted window was active, the first remaining window becomes active.
 */
export const removeWindowFromDoc = (doc: WinterForecastDoc, windowId: string): WinterForecastDoc => {
  if (!doc.windows.some((window) => window.id === windowId)) return doc;
  const windows: WinterWindow[] = doc.windows.filter((window) => window.id !== windowId);
  return {
    ...doc,
    windows,
    areas: doc.areas.filter((area) => area.windowId !== windowId),
    timeline: doc.timeline.map((entry) => (entry.windowId === windowId ? { ...entry, windowId: null } : entry)),
    activeWindowId: doc.activeWindowId === windowId ? (windows[0]?.id ?? null) : doc.activeWindowId,
  };
};

/** Replaces one timeline entry's fields. Returns the same document when the id is unknown. */
export const updateTimelineInDoc = (doc: WinterForecastDoc, input: TimelineEditInput): WinterForecastDoc => {
  if (!doc.timeline.some((entry) => entry.id === input.id)) return doc;
  return {
    ...doc,
    timeline: doc.timeline.map((entry) => (entry.id === input.id
      ? { ...entry, time: input.time, title: input.title, note: input.note, windowId: input.windowId }
      : entry)),
  };
};

export const removeTimelineFromDoc = (doc: WinterForecastDoc, entryId: string): WinterForecastDoc => {
  if (!doc.timeline.some((entry) => entry.id === entryId)) return doc;
  return { ...doc, timeline: doc.timeline.filter((entry) => entry.id !== entryId) };
};
