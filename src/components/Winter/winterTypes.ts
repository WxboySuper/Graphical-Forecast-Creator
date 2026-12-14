/**
 * Domain types for the Winter forecast workspace.
 * Everything stays forecaster-defined: windows, layers, custom categories,
 * polygons, timeline entries, and discussion carry no preset limits.
 */
import type { Polygon } from 'geojson';

export type WinterUnits = 'us' | 'metric';
export type WinterWindowKind = 'period' | 'event';
export type WinterLayerType = 'snow' | 'ice';
export type WinterLayerMode = 'categorical' | 'probabilistic';
export type WinterRailTab = 'forecast' | 'timeline' | 'discuss';
export type WinterMapTool = 'select' | 'draw';
export type WinterSubscriptionState = 'active' | 'lapsed';

export interface WinterCategory {
  id: string;
  label: string;
  color: string;
  min: string;
  max: string;
}

export interface WinterPolygon {
  id: string;
  categoryId: string;
  geometry: Polygon;
}

export interface WinterLayer {
  id: string;
  name: string;
  type: WinterLayerType;
  mode: WinterLayerMode;
  visible: boolean;
  activeCategoryId: string | null;
  categories: WinterCategory[];
  polygons: WinterPolygon[];
}

export interface WinterWindow {
  id: string;
  name: string;
  kind: WinterWindowKind;
  span: string;
  activeLayerId: string | null;
  layers: WinterLayer[];
}

export interface WinterTimelineEntry {
  id: string;
  time: string;
  windowId: string | null;
  note: string;
}

export interface WinterCloudForecast {
  id: string;
  name: string;
  updatedAt: string;
}

export interface WinterForecastState {
  units: WinterUnits;
  activeWindowId: string | null;
  windows: WinterWindow[];
  timeline: WinterTimelineEntry[];
  discussion: string;
  subscriptionState: WinterSubscriptionState;
  cloudLibrary: WinterCloudForecast[];
}
