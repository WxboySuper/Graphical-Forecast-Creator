/**
 * Validation for saved Winter forecasts. Saved data is untrusted, so loading
 * runs these checks before anything reaches Redux. Each check looks at one
 * value on its own. Nothing here compares windows with each other, categories
 * with each other, or thresholds with each other, and nothing limits how
 * many windows, layers, categories, areas, or timeline entries a forecast
 * holds. Those calls belong to the forecaster.
 */
import type {
  WinterAmountUnit,
  WinterArea,
  WinterCategory,
  WinterForecast,
  WinterLayer,
  WinterLayerDisplayMode,
  WinterPrecipitationType,
  WinterTimeWindow,
  WinterTimeWindowKind,
  WinterTimelineEntry,
} from '../types/winter';
import { isRecord } from './forecastWorkspaceEnvelope';

export const MAX_WINTER_DISCUSSION_LENGTH = 50000;
export const MAX_WINTER_AREA_VERTICES = 5000;

const FORECAST_KEYS = ['windows', 'layers', 'areas', 'timeline', 'discussion', 'amountUnit'];
const WINDOW_KEYS = ['id', 'name', 'kind', 'startsAt', 'endsAt'];
const CATEGORY_KEYS = ['id', 'label', 'color', 'minAmount', 'maxAmount'];
const LAYER_KEYS = ['id', 'windowId', 'name', 'precipitationType', 'displayMode', 'categories', 'thresholds', 'visible'];
const AREA_KEYS = ['id', 'layerId', 'windowId', 'categoryId', 'threshold', 'geometry', 'createdAt', 'updatedAt'];
const TIMELINE_ENTRY_KEYS = ['id', 'windowId', 'at', 'title', 'detail'];

const WINDOW_KINDS: readonly WinterTimeWindowKind[] = ['period', 'event'];
const PRECIPITATION_TYPES: readonly WinterPrecipitationType[] = ['snow', 'ice'];
const DISPLAY_MODES: readonly WinterLayerDisplayMode[] = ['probabilistic', 'categorical'];
const AMOUNT_UNITS: readonly WinterAmountUnit[] = ['inches', 'centimeters'];

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const hasOnlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(value).every((key) => keys.includes(key));
const isIsoTime = (value: unknown): value is string =>
  typeof value === 'string' && ISO_TIME.test(value) && Number.isFinite(Date.parse(value));
const isId = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= 128;
const isNullableId = (value: unknown): boolean => value === null || isId(value);
const isName = (value: unknown): boolean =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= 200;
const isLabel = (value: unknown): boolean =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= 120;
const isHexColor = (value: unknown): boolean => typeof value === 'string' && HEX_COLOR.test(value);
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);
const isAmount = (value: unknown): boolean => value === null || (isFiniteNumber(value) && value >= 0);
const isPercent = (value: unknown): boolean => isFiniteNumber(value) && value >= 0 && value <= 100;
const isNullablePercent = (value: unknown): boolean => value === null || isPercent(value);
const isEnum = <T extends string>(value: unknown, allowed: readonly T[]): value is T =>
  typeof value === 'string' && allowed.includes(value as T);

const hasUniqueIds = (values: ReadonlyArray<{ id: string }>): boolean =>
  new Set(values.map((value) => value.id)).size === values.length;

const isLongitude = (value: unknown): boolean => isFiniteNumber(value) && value >= -180 && value <= 180;
const isLatitude = (value: unknown): boolean => isFiniteNumber(value) && value >= -90 && value <= 90;
const isPosition = (value: unknown): boolean => {
  if (!Array.isArray(value) || value.length !== 2) return false;
  const [longitude, latitude] = value;
  return isLongitude(longitude) && isLatitude(latitude);
};
const isClosedRing = (ring: unknown): boolean => {
  if (!Array.isArray(ring)) return false;
  if (ring.length < 4 || !ring.every(isPosition)) return false;
  return JSON.stringify(ring[0]) === JSON.stringify(ring[ring.length - 1]);
};
const countVertices = (rings: unknown[]): number =>
  rings.reduce<number>((total, ring) => total + (Array.isArray(ring) ? ring.length : 0), 0);

/** Polygon and MultiPolygon only, with closed rings and a shared vertex budget per area. */
const isWinterGeometry = (value: unknown): boolean => {
  if (!isRecord(value) || !hasOnlyKeys(value, ['type', 'coordinates'])) return false;
  if (!Array.isArray(value.coordinates) || value.coordinates.length === 0) return false;
  if (value.type === 'Polygon') {
    return value.coordinates.every(isClosedRing) && countVertices(value.coordinates) <= MAX_WINTER_AREA_VERTICES;
  }
  if (value.type === 'MultiPolygon') {
    const polygons = value.coordinates;
    if (!polygons.every((polygon) => Array.isArray(polygon) && polygon.length > 0 && polygon.every(isClosedRing))) return false;
    const vertices = polygons.reduce((total, polygon) => total + countVertices(polygon as unknown[]), 0);
    return vertices <= MAX_WINTER_AREA_VERTICES;
  }
  return false;
};

export const isWinterTimeWindow = (value: unknown): value is WinterTimeWindow => {
  if (!isRecord(value) || !hasOnlyKeys(value, WINDOW_KEYS)) return false;
  if (!isId(value.id) || !isName(value.name) || !isEnum(value.kind, WINDOW_KINDS)) return false;
  if (!isIsoTime(value.startsAt) || !isIsoTime(value.endsAt)) return false;
  return Date.parse(value.startsAt) <= Date.parse(value.endsAt);
};

export const isWinterCategory = (value: unknown): value is WinterCategory => {
  if (!isRecord(value) || !hasOnlyKeys(value, CATEGORY_KEYS)) return false;
  if (!isId(value.id) || !isLabel(value.label) || !isHexColor(value.color)) return false;
  if (!isAmount(value.minAmount) || !isAmount(value.maxAmount)) return false;
  if (typeof value.minAmount === 'number' && typeof value.maxAmount === 'number' && value.minAmount > value.maxAmount) return false;
  return true;
};

const isCategories = (value: unknown): value is WinterCategory[] => {
  if (!Array.isArray(value) || !value.every(isWinterCategory)) return false;
  return hasUniqueIds(value);
};

const isThresholds = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every(isPercent);

export const isWinterLayer = (value: unknown): value is WinterLayer => {
  if (!isRecord(value) || !hasOnlyKeys(value, LAYER_KEYS)) return false;
  if (!isId(value.id) || !isNullableId(value.windowId) || !isName(value.name)) return false;
  if (!isEnum(value.precipitationType, PRECIPITATION_TYPES) || !isEnum(value.displayMode, DISPLAY_MODES)) return false;
  if (typeof value.visible !== 'boolean') return false;
  return isCategories(value.categories) && isThresholds(value.thresholds);
};

export const isWinterArea = (value: unknown): value is WinterArea => {
  if (!isRecord(value) || !hasOnlyKeys(value, AREA_KEYS)) return false;
  if (!isId(value.id) || !isId(value.layerId)) return false;
  if (!isNullableId(value.windowId) || !isNullableId(value.categoryId)) return false;
  if (!isNullablePercent(value.threshold)) return false;
  if (!isIsoTime(value.createdAt) || !isIsoTime(value.updatedAt)) return false;
  return isWinterGeometry(value.geometry);
};

export const isWinterTimelineEntry = (value: unknown): value is WinterTimelineEntry => {
  if (!isRecord(value) || !hasOnlyKeys(value, TIMELINE_ENTRY_KEYS)) return false;
  if (!isId(value.id) || !isNullableId(value.windowId) || !isIsoTime(value.at)) return false;
  if (!isName(value.title)) return false;
  return value.detail === undefined || (typeof value.detail === 'string' && value.detail.length <= 1000);
};

const isCollectionOf = <T>(value: unknown, check: (entry: unknown) => entry is T): value is T[] =>
  Array.isArray(value) && value.every(check) && hasUniqueIds(value as Array<{ id: string }>);

export const validateWinterForecast = (value: unknown): value is WinterForecast => {
  if (!isRecord(value) || !hasOnlyKeys(value, FORECAST_KEYS)) return false;
  if (!isEnum(value.amountUnit, AMOUNT_UNITS)) return false;
  if (typeof value.discussion !== 'string' || value.discussion.length > MAX_WINTER_DISCUSSION_LENGTH) return false;
  return isCollectionOf(value.windows, isWinterTimeWindow)
    && isCollectionOf(value.layers, isWinterLayer)
    && isCollectionOf(value.areas, isWinterArea)
    && isCollectionOf(value.timeline, isWinterTimelineEntry);
};

const getCollectionError = <T>(
  value: Record<string, unknown>,
  key: string,
  check: (entry: unknown) => entry is T,
  label: string,
  singularLabel: string,
): string | null => {
  const entries = value[key];
  if (!Array.isArray(entries)) return `Winter ${label} must be a list.`;
  if (!entries.every(check)) return `A Winter ${singularLabel} has invalid fields.`;
  return hasUniqueIds(entries as Array<{ id: string }>) ? null : `Winter ${label} IDs must be unique.`;
};

/**
 * Returns the first reason a value is not a Winter forecast, or null when it
 * is one. References between entries are not checked. A timeline entry or a
 * layer may name a window that is not in the forecast, and an area may name a
 * layer or category that is not there. Editors clean those links up. Loading
 * a forecast must not reject one over a stale link.
 */
export const getWinterValidationError = (value: unknown): string | null => {
  if (!isRecord(value)) return 'Winter forecast must be an object.';
  if (!hasOnlyKeys(value, FORECAST_KEYS)) return 'Winter forecast contains unsupported fields.';
  if (!isEnum(value.amountUnit, AMOUNT_UNITS)) return 'Winter amount unit is unsupported.';
  if (typeof value.discussion !== 'string') return 'Winter discussion must be text.';
  if (value.discussion.length > MAX_WINTER_DISCUSSION_LENGTH) {
    return `Winter discussion exceeds ${MAX_WINTER_DISCUSSION_LENGTH} characters.`;
  }
  const errors = [
    getCollectionError(value, 'windows', isWinterTimeWindow, 'windows', 'window'),
    getCollectionError(value, 'layers', isWinterLayer, 'layers', 'layer'),
    getCollectionError(value, 'areas', isWinterArea, 'areas', 'area'),
    getCollectionError(value, 'timeline', isWinterTimelineEntry, 'timeline entries', 'timeline entry'),
  ];
  return errors.find((error) => error !== null) ?? null;
};
