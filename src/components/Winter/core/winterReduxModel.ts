/**
 * Translates between the Winter editor's legacy document shapes and the
 * stored `WinterForecast` contract in `src/types/winter.ts`. The Redux slice
 * owns layers, categories, areas, windows, and timeline entries; editor-only
 * values (active category, free-text threshold and time labels, selections)
 * stay on the UI side and are projected back when the legacy components read
 * the document.
 */
import type {
  WinterAmountUnit,
  WinterForecast,
  WinterTimelineEntry as StoredTimelineEntry,
  WinterTimeWindow as StoredWindow,
} from '../../../types/winter';
import { legacyAreasToStored, storedAreasToLegacy } from './winterAreaMapping';
import type { ActiveCategoryOverrides, ThresholdOverrides, WinterEditorFields } from './winterEditorTypes';
import { editorOverridesFromLayers, syncOverridesWithEdit } from './winterEditorOverrides';
import { legacyLayersToStored, storedLayersToLegacy } from './winterLayerMapping';
import { legacyTimelineToStored, storedTimelineToLegacy } from './winterTimelineMapping';
import { legacyWindowsToStored, storedWindowsToLegacy } from './winterWindowMapping';
import type { WinterForecastDoc, WinterArea, WinterLayer } from './winterTypes';

export { isEqual } from './winterValueEquality';
export { parseThresholds, formatThresholds, legacyLayersToStored, storedLayersToLegacy } from './winterLayerMapping';
export { storedAreasToLegacy, legacyAreasToStored } from './winterAreaMapping';
export { legacyTimelineToStored, storedTimelineToLegacy } from './winterTimelineMapping';
export { legacyWindowsToStored, storedWindowsToLegacy } from './winterWindowMapping';
export { editorOverridesFromLayers, syncOverridesWithEdit };
export type { WinterEditorFields, ActiveCategoryOverrides, ThresholdOverrides } from './winterEditorTypes';

export interface WinterDocPartsInput {
  title: string;
  discussion: string;
  layers: WinterLayer[];
  areas: WinterArea[];
  amountUnit: WinterAmountUnit;
  windows: StoredWindow[];
  timeline: StoredTimelineEntry[];
}

/** Builds the stored forecast for a legacy document, keeping only valid stored fields. */
export const legacyDocToStoredForecast = (
  doc: WinterForecastDoc,
  previous: WinterForecast,
  preservePrevious = true,
): WinterForecast => ({
  title: doc.title,
  windows: legacyWindowsToStored({
    windows: doc.windows,
    previous: preservePrevious ? previous.windows : [],
  }),
  layers: legacyLayersToStored(doc.layers, preservePrevious ? previous.layers : []),
  areas: legacyAreasToStored(doc.areas, preservePrevious ? previous.areas : []),
  timeline: legacyTimelineToStored({
    entries: doc.timeline,
    previous: preservePrevious ? previous.timeline : [],
  }),
  discussion: doc.discussion,
  amountUnit: doc.amountUnit ?? previous.amountUnit,
});

/** Builds editor fields from a stored forecast when no legacy draft exists. */
export const storedForecastToLegacyFields = (forecast: WinterForecast): WinterEditorFields => ({
  activeWindowId: forecast.windows[0]?.id ?? null,
  activeLayerId: forecast.layers[0]?.id ?? null,
  windows: storedWindowsToLegacy({ windows: forecast.windows, overrides: [] }),
  timeline: storedTimelineToLegacy({ entries: forecast.timeline, overrides: [] }),
});

/**
 * Falls back to the first live window whenever the editor has no live selection. That covers an undo that removes the
 * selected window, and an undo that restores the last window after a delete cleared the selection.
 */
const resolveActiveWindowId = (activeWindowId: string | null, windows: WinterForecast['windows']): string | null =>
  activeWindowId !== null && windows.some((window) => window.id === activeWindowId) ? activeWindowId : (windows[0]?.id ?? null);

/** Builds the legacy document from precomputed layer, area, window, and timeline projections. */
export const projectWinterDocParts = (
  editor: WinterEditorFields,
  parts: WinterDocPartsInput,
): WinterForecastDoc => ({
  version: 1,
  title: parts.title,
  amountUnit: parts.amountUnit,
  activeWindowId: resolveActiveWindowId(editor.activeWindowId, parts.windows),
  activeLayerId: editor.activeLayerId,
  windows: storedWindowsToLegacy({ windows: parts.windows, overrides: editor.windows }),
  layers: parts.layers,
  areas: parts.areas,
  timeline: storedTimelineToLegacy({ entries: parts.timeline, overrides: editor.timeline }),
  discussion: parts.discussion,
});

/** Builds the legacy document the existing Winter components render from Redux state. */
export const projectWinterDoc = (
  editor: WinterEditorFields,
  forecast: WinterForecast,
  activeCategories: ActiveCategoryOverrides,
  thresholds: ThresholdOverrides,
): WinterForecastDoc => projectWinterDocParts(editor, {
  title: forecast.title,
  discussion: forecast.discussion,
  layers: storedLayersToLegacy(forecast.layers, activeCategories, thresholds),
  areas: storedAreasToLegacy(forecast.areas),
  amountUnit: forecast.amountUnit,
  windows: forecast.windows,
  timeline: forecast.timeline,
});

/** Extracts the legacy editor fields from a document. */
export const editorFieldsFromDoc = (doc: WinterForecastDoc): WinterEditorFields => ({
  activeWindowId: doc.activeWindowId,
  activeLayerId: doc.activeLayerId,
  windows: doc.windows,
  timeline: doc.timeline,
});
