import type { WinterTimelineEntry, WinterWindow } from './winterTypes';

/** Editor-only document fields that stay local until #1918. */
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
