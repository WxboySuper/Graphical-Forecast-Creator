/**
 * Winter workspace data shapes: time windows, snow and ice layers with custom
 * categories, polygons drawn per window and layer, storm timeline entries, and
 * the inline discussion. All shapes are local JSON-friendly values.
 */
import type { Polygon } from 'geojson';
import type { WinterAmountUnit } from '../../../types/winter';

export type WinterWindowType = 'period' | 'event';

export interface WinterWindow {
  id: string;
  name: string;
  type: WinterWindowType;
  /** Free-text start time (or the single time for an event). */
  starts: string;
  /** Free-text end time; empty for events. */
  ends: string;
}

export type WinterLayerKind = 'snow' | 'ice';
export type WinterLayerMode = 'categorical' | 'probabilistic';

export interface WinterCategory {
  id: string;
  label: string;
  color: string;
  /** Lower bound; null means open-ended below. */
  min: number | null;
  /** Upper bound; null means open-ended ("12+ in"). */
  max: number | null;
}

export interface WinterLayer {
  id: string;
  name: string;
  kind: WinterLayerKind;
  mode: WinterLayerMode;
  threshold: string;
  /** Probability values in percent for probabilistic layers, when entered separately. */
  thresholds?: number[];
  visible: boolean;
  activeCategoryId: string | null;
  categories: WinterCategory[];
}

export interface WinterArea {
  id: string;
  /** Null means the area is not tied to one time window. */
  windowId: string | null;
  layerId: string;
  categoryId: string | null;
  /** Probability percent on probabilistic layers; null when unused. */
  threshold?: number | null;
  /** Stored in EPSG:4326 longitude/latitude, like other GFC products. */
  geometry: Polygon;
}

export interface WinterTimelineEntry {
  id: string;
  time: string;
  title: string;
  note: string;
  /** Optional link to a time window. */
  windowId: string | null;
}

export interface WinterForecastDoc {
  version: 1;
  title: string;
  amountUnit: WinterAmountUnit;
  activeWindowId: string | null;
  activeLayerId: string | null;
  windows: WinterWindow[];
  layers: WinterLayer[];
  areas: WinterArea[];
  timeline: WinterTimelineEntry[];
  discussion: string;
}

export type WinterTool = 'select' | 'draw';

/** Reports a short status, success, or error message to the workspace chrome. */
export type WinterNotify = (message: string, type?: 'info' | 'success' | 'warning' | 'error') => void;

export interface WinterCloudState {
  /** Premium active, a lapsed Stripe subscription, or no Premium ever. */
  plan: 'active' | 'lapsed' | 'free';
  /** Local time of the last successful cloud save in this session, or null before one. */
  lastCloudSave: string | null;
  saving: boolean;
}
