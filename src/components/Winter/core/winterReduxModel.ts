/**
 * Translates between the Winter editor's legacy document shapes and the
 * stored `WinterForecast` contract in `src/types/winter.ts`. The Redux slice
 * owns layers, categories, and areas; editor-only values (active category,
 * free-text threshold label, selections) stay on the UI side and are projected
 * back when the legacy components read the document.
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
import type { WinterForecastDoc, WinterArea, WinterLayer, WinterTimelineEntry, WinterWindow } from './winterTypes';

export { isEqual } from './winterValueEquality';
export { parseThresholds, formatThresholds, legacyLayersToStored, storedLayersToLegacy } from './winterLayerMapping';
export { storedAreasToLegacy, legacyAreasToStored } from './winterAreaMapping';
export { editorOverridesFromLayers, syncOverridesWithEdit };
export type { WinterEditorFields, ActiveCategoryOverrides, ThresholdOverrides } from './winterEditorTypes';

/** Builds the stored forecast for a legacy document, keeping only valid stored fields. */
export const legacyDocToStoredForecast = (
  doc: WinterForecastDoc,
  previous: WinterForecast,
  preservePrevious = true,
): WinterForecast => ({
  windows: [],
  layers: legacyLayersToStored(doc.layers, preservePrevious ? previous.layers : []),
  areas: legacyAreasToStored(doc.areas, preservePrevious ? previous.areas : []),
  timeline: [],
  discussion: doc.discussion.slice(0, 50000),
  amountUnit: doc.amountUnit ?? previous.amountUnit,
});

/** Builds editor fields from a stored forecast when no legacy draft exists. */
export const storedForecastToLegacyFields = (forecast: WinterForecast): WinterEditorFields => ({
  title: '',
  activeWindowId: forecast.windows[0]?.id ?? null,
  activeLayerId: forecast.layers[0]?.id ?? null,
  windows: forecast.windows.map((window: StoredWindow): WinterWindow => ({
    id: window.id,
    name: window.name,
    type: window.kind,
    starts: window.startsAt,
    ends: window.kind === 'event' ? '' : window.endsAt,
  })),
  timeline: forecast.timeline.map((entry: StoredTimelineEntry): WinterTimelineEntry => ({
    id: entry.id,
    time: entry.at,
    title: entry.title,
    note: entry.detail ?? '',
    windowId: entry.windowId,
  })),
  discussion: forecast.discussion,
});

/** Builds the legacy document from precomputed layer and area projections. */
export const projectWinterDocParts = (
  editor: WinterEditorFields,
  layers: WinterLayer[],
  areas: WinterArea[],
  amountUnit: WinterAmountUnit,
): WinterForecastDoc => ({
  version: 1,
  title: editor.title,
  amountUnit,
  activeWindowId: editor.activeWindowId,
  activeLayerId: editor.activeLayerId,
  windows: editor.windows,
  layers,
  areas,
  timeline: editor.timeline,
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
