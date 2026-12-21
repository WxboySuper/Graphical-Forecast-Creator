import type { WinterTimelineEntry, WinterWindow } from './winterTypes';

/**
 * Editor-only document fields. Active selections, title, and discussion stay
 * local; windows and timeline hold the free-text time labels that overlay the
 * stored slice entries.
 */
export interface WinterEditorFields {
  title: string;
  activeWindowId: string | null;
  activeLayerId: string | null;
  windows: WinterWindow[];
  timeline: WinterTimelineEntry[];
  discussion: string;
}

export type ActiveCategoryOverrides = Record<string, string | null>;
export type ThresholdOverrides = Record<string, string>;
