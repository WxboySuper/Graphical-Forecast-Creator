import type { WinterTimelineEntry, WinterWindow } from './winterTypes';

/**
 * Editor-only document fields. Active selections stay local; windows and
 * timeline hold the free-text time labels that overlay the stored slice
 * entries. Title and discussion live in the Winter slice.
 */
export interface WinterEditorFields {
  activeWindowId: string | null;
  activeLayerId: string | null;
  windows: WinterWindow[];
  timeline: WinterTimelineEntry[];
}

export type ActiveCategoryOverrides = Record<string, string | null>;
export type ThresholdOverrides = Record<string, string>;
