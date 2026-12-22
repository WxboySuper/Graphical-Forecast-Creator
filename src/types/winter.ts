/**
 * Winter forecast contracts. These types describe the saved Winter product:
 * the forecaster named time windows, snow and ice layers with user defined
 * categories and thresholds, drawn areas, timeline entries, and an inline
 * discussion. The shapes stay free of layout and editor state so any Winter
 * layout can sit on top of them.
 *
 * Validation lives in `src/utils/winterValidation.ts`. It checks each value
 * on its own. It does not check that one entry agrees with another, so
 * overlapping windows, gaps between windows, overlapping category ranges,
 * and gaps between categories all save as the forecaster left them. Amount
 * values are numbers in the forecast `amountUnit`.
 */
import type { MultiPolygon, Polygon } from 'geojson';

/** Whether a user named window covers a general period or one event. */
export type WinterTimeWindowKind = 'period' | 'event';

/** The precipitation a Winter layer forecasts. */
export type WinterPrecipitationType = 'snow' | 'ice';

/** How a Winter layer values its areas: a probability, or a named category. */
export type WinterLayerDisplayMode = 'probabilistic' | 'categorical';

/** The unit a forecaster writes Winter amounts in. This is a user setting. */
export type WinterAmountUnit = 'inches' | 'centimeters';

/** Drawn geometry an area can carry. */
export type WinterGeometry = Polygon | MultiPolygon;

/**
 * One user named time window. Windows may overlap and may leave gaps. Nothing
 * in the schema orders them or limits how many a forecast holds.
 */
export interface WinterTimeWindow {
  id: string;
  name: string;
  kind: WinterTimeWindowKind;
  /** ISO date-time the window starts. */
  startsAt: string;
  /** ISO date-time the window ends. */
  endsAt: string;
}

/**
 * One user defined category on a layer. `minAmount` and `maxAmount` are
 * amounts in the forecast unit. A null bound is open: null `minAmount` has no
 * lower bound and null `maxAmount` has no upper bound. Category ranges may
 * overlap or leave gaps. The schema never checks one category against
 * another.
 */
export interface WinterCategory {
  id: string;
  label: string;
  /** `#rrggbb` */
  color: string;
  minAmount: number | null;
  maxAmount: number | null;
}

/**
 * One layer of a Winter forecast. A layer linked to a window belongs to that
 * window. A null `windowId` makes the layer forecast wide. In categorical
 * mode areas carry a `categoryId`. In probabilistic mode areas carry a
 * `threshold` percent, and `thresholds` lists the percents the forecaster
 * works with. Both lists may be empty while a layer is being set up, and
 * neither list has a size limit.
 */
export interface WinterLayer {
  id: string;
  windowId: string | null;
  name: string;
  precipitationType: WinterPrecipitationType;
  displayMode: WinterLayerDisplayMode;
  categories: WinterCategory[];
  thresholds: number[];
  visible: boolean;
}

/**
 * One drawn area on one layer. `categoryId` names the category in
 * categorical mode, and `threshold` is the probability percent in
 * probabilistic mode. The unused one is null. `windowId` may be null when
 * the area is not tied to one window.
 */
export interface WinterArea {
  id: string;
  layerId: string;
  windowId: string | null;
  categoryId: string | null;
  threshold: number | null;
  geometry: WinterGeometry;
  createdAt: string;
  updatedAt: string;
}

/** One note on the forecast timeline. The window link is optional. */
export interface WinterTimelineEntry {
  id: string;
  windowId: string | null;
  /** ISO date-time the entry sits at. */
  at: string;
  title: string;
  detail?: string;
}

/** The whole saved Winter product. One forecast holds any number of windows, layers, areas, and timeline entries. */
export interface WinterForecast {
  /** Forecast title. Saves written before titles existed load with an empty title. */
  title: string;
  windows: WinterTimeWindow[];
  layers: WinterLayer[];
  areas: WinterArea[];
  timeline: WinterTimelineEntry[];
  discussion: string;
  amountUnit: WinterAmountUnit;
}

/** Returns an empty Winter forecast in inches, ready for a forecaster to fill in. */
export const createInitialWinterForecast = (): WinterForecast => ({
  title: '',
  windows: [],
  layers: [],
  areas: [],
  timeline: [],
  discussion: '',
  amountUnit: 'inches',
});
