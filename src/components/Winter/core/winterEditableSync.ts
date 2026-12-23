/** Pure helpers that turn editor edits into stored forecast updates and override state. */
import type {
  WinterArea as StoredArea,
  WinterForecast,
  WinterLayer as StoredLayer,
  WinterTimelineEntry as StoredTimelineEntry,
  WinterTimeWindow as StoredWindow,
} from '../../../types/winter';
import type { ActiveCategoryOverrides, ThresholdOverrides } from './winterEditorTypes';
import { syncOverridesWithEdit } from './winterEditorOverrides';
import { legacyAreasToStored, legacyLayersToStored } from './winterReduxModel';
import { legacyTimelineToStored } from './winterTimelineMapping';
import { legacyWindowsToStored } from './winterWindowMapping';
import type { WinterArea, WinterForecastDoc, WinterLayer } from './winterTypes';
import { isEqual } from './winterValueEquality';

const AREA_COALESCE_WINDOW_MS = 1500;

export interface AreaCoalesceMarker {
  key: string;
  at: number;
}

export const shouldCoalesceAreas = (last: AreaCoalesceMarker | null, key: string | undefined, now: number): boolean =>
  Boolean(key) && last !== null && last.key === key && now - last.at < AREA_COALESCE_WINDOW_MS;

export interface ForecastUpdate {
  forecast: WinterForecast;
  layers: StoredLayer[];
  areas: StoredArea[];
  windows: StoredWindow[];
  timeline: StoredTimelineEntry[];
  layersChanged: boolean;
  areasChanged: boolean;
  windowsChanged: boolean;
  timelineChanged: boolean;
  amountUnitChanged: boolean;
  titleChanged: boolean;
  discussionChanged: boolean;
}

interface ForecastChanges {
  layers: StoredLayer[];
  areas: StoredArea[];
  windows: StoredWindow[];
  timeline: StoredTimelineEntry[];
  layersChanged: boolean;
  areasChanged: boolean;
  windowsChanged: boolean;
  timelineChanged: boolean;
}

const withLayers = (forecast: WinterForecast, changes: ForecastChanges): WinterForecast =>
  changes.layersChanged ? { ...forecast, layers: changes.layers } : forecast;

const withAreas = (forecast: WinterForecast, changes: ForecastChanges): WinterForecast =>
  changes.areasChanged ? { ...forecast, areas: changes.areas } : forecast;

const withWindows = (forecast: WinterForecast, changes: ForecastChanges): WinterForecast =>
  changes.windowsChanged ? { ...forecast, windows: changes.windows } : forecast;

const withTimeline = (forecast: WinterForecast, changes: ForecastChanges): WinterForecast =>
  changes.timelineChanged ? { ...forecast, timeline: changes.timeline } : forecast;

const applyForecastChanges = (previous: WinterForecast, changes: ForecastChanges): WinterForecast => {
  const withLayersApplied = withLayers(previous, changes);
  const withAreasApplied = withAreas(withLayersApplied, changes);
  const withWindowsApplied = withWindows(withAreasApplied, changes);
  return withTimeline(withWindowsApplied, changes);
};

/** Maps an edited legacy document to stored collections, keeping unchanged references. */
export const buildForecastUpdate = (
  nextDoc: WinterForecastDoc,
  previousForecast: WinterForecast,
  previousDoc?: WinterForecastDoc,
): ForecastUpdate => {
  const layers = legacyLayersToStored(nextDoc.layers, previousForecast.layers);
  const areas = legacyAreasToStored(nextDoc.areas, previousForecast.areas);
  const windows = legacyWindowsToStored({
    windows: nextDoc.windows,
    previous: previousForecast.windows,
    previousWindows: previousDoc?.windows,
  });
  const timeline = legacyTimelineToStored({
    entries: nextDoc.timeline,
    previous: previousForecast.timeline,
    previousEntries: previousDoc?.timeline,
  });
  const changes: ForecastChanges = {
    layers,
    areas,
    windows,
    timeline,
    layersChanged: !isEqual(previousForecast.layers, layers),
    areasChanged: !isEqual(previousForecast.areas, areas),
    windowsChanged: !isEqual(previousForecast.windows, windows),
    timelineChanged: !isEqual(previousForecast.timeline, timeline),
  };
  const amountUnitChanged = nextDoc.amountUnit !== previousForecast.amountUnit;
  const titleChanged = nextDoc.title !== previousForecast.title;
  const discussionChanged = nextDoc.discussion !== previousForecast.discussion;
  const withCollections = applyForecastChanges(previousForecast, changes);
  const withUnit = amountUnitChanged ? { ...withCollections, amountUnit: nextDoc.amountUnit } : withCollections;
  const forecast = titleChanged || discussionChanged
    ? { ...withUnit, title: nextDoc.title, discussion: nextDoc.discussion }
    : withUnit;
  return { ...changes, amountUnitChanged, titleChanged, discussionChanged, forecast };
};

/** Maps an edited legacy area list to stored areas, keeping the previous forecast when unchanged. */
export const buildAreasUpdate = (
  nextAreasLegacy: WinterArea[],
  previousForecast: WinterForecast,
): { forecast: WinterForecast; areas: StoredArea[]; areasChanged: boolean } => {
  const areas = legacyAreasToStored(nextAreasLegacy, previousForecast.areas);
  const areasChanged = !isEqual(previousForecast.areas, areas);
  return {
    forecast: areasChanged ? { ...previousForecast, areas } : previousForecast,
    areas,
    areasChanged,
  };
};

/** Keeps override objects stable when an edit did not change them. */
export const syncOverridesForDoc = (
  activeCategories: ActiveCategoryOverrides,
  thresholds: ThresholdOverrides,
  currentLayers: WinterLayer[],
  nextLayers: WinterLayer[],
): { activeCategories: ActiveCategoryOverrides; thresholds: ThresholdOverrides } => {
  const synced = syncOverridesWithEdit(activeCategories, thresholds, currentLayers, nextLayers);
  return {
    activeCategories: isEqual(activeCategories, synced.activeCategories) ? activeCategories : synced.activeCategories,
    thresholds: isEqual(thresholds, synced.thresholds) ? thresholds : synced.thresholds,
  };
};
