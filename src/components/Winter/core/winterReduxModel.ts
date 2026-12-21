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
import {
  legacyTimelineToStored,
  legacyWindowsToStored,
  storedTimelineToLegacy,
  storedWindowsToLegacy,
} from './winterScheduleMapping';
import type { WinterForecastDoc, WinterArea, WinterLayer } from './winterTypes';

export { isEqual } from './winterValueEquality';
export { parseThresholds, formatThresholds, legacyLayersToStored, storedLayersToLegacy } from './winterLayerMapping';
export { storedAreasToLegacy, legacyAreasToStored } from './winterAreaMapping';
export {
  legacyTimelineToStored,
  legacyWindowsToStored,
  storedTimelineToLegacy,
  storedWindowsToLegacy,
} from './winterScheduleMapping';
export { editorOverridesFromLayers, syncOverridesWithEdit };
export type { WinterEditorFields, ActiveCategoryOverrides, ThresholdOverrides } from './winterEditorTypes';

/** Builds the stored forecast for a legacy document, keeping only valid stored fields. */
export const legacyDocToStoredForecast = (
  doc: WinterForecastDoc,
  previous: WinterForecast,
  preservePrevious = true,
): WinterForecast => ({
  windows: legacyWindowsToStored(doc.windows, preservePrevious ? previous.windows : []),
  layers: legacyLayersToStored(doc.layers, preservePrevious ? previous.layers : []),
  areas: legacyAreasToStored(doc.areas, preservePrevious ? previous.areas : []),
  timeline: legacyTimelineToStored(doc.timeline, preservePrevious ? previous.timeline : []),
  discussion: doc.discussion.slice(0, 50000),
  amountUnit: doc.amountUnit ?? previous.amountUnit,
});

/** Builds editor fields from a stored forecast when no legacy draft exists. */
export const storedForecastToLegacyFields = (forecast: WinterForecast): WinterEditorFields => ({
  title: '',
  activeWindowId: forecast.windows[0]?.id ?? null,
  activeLayerId: forecast.layers[0]?.id ?? null,
  windows: storedWindowsToLegacy(forecast.windows, []),
  timeline: storedTimelineToLegacy(forecast.timeline, []),
  discussion: forecast.discussion,
});

/** Builds the legacy document from precomputed layer, area, window, and timeline projections. */
export const projectWinterDocParts = (
  editor: WinterEditorFields,
  layers: WinterLayer[],
  areas: WinterArea[],
  amountUnit: WinterAmountUnit,
  windows: StoredWindow[],
  timeline: StoredTimelineEntry[],
): WinterForecastDoc => ({
  version: 1,
  title: editor.title,
  amountUnit,
  activeWindowId: editor.activeWindowId,
  activeLayerId: editor.activeLayerId,
  windows: storedWindowsToLegacy(windows, editor.windows),
  layers,
  areas,
  timeline: storedTimelineToLegacy(timeline, editor.timeline),
  discussion: editor.discussion,
});

/** Builds the legacy document the existing Winter components render from Redux state. */
export const projectWinterDoc = (
  editor: WinterEditorFields,
  forecast: WinterForecast,
  activeCategories: ActiveCategoryOverrides,
  thresholds: ThresholdOverrides,
): WinterForecastDoc => projectWinterDocParts(
  editor,
  storedLayersToLegacy(forecast.layers, activeCategories, thresholds),
  storedAreasToLegacy(forecast.areas),
  forecast.amountUnit,
  forecast.windows,
  forecast.timeline,
);

/** Extracts the legacy editor fields from a document. */
export const editorFieldsFromDoc = (doc: WinterForecastDoc): WinterEditorFields => ({
  title: doc.title,
  activeWindowId: doc.activeWindowId,
  activeLayerId: doc.activeLayerId,
  windows: doc.windows,
  timeline: doc.timeline,
  discussion: doc.discussion,
});
