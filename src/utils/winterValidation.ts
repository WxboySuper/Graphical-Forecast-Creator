/**
 * Validation for saved Winter forecasts. Saved data is untrusted, so loading
 * runs these checks before anything reaches Redux. Each check looks at one
 * value on its own. Nothing here compares windows with each other, categories
 * with each other, or thresholds with each other, and nothing limits how
 * many windows, layers, categories, areas, or timeline entries a forecast
 * holds. Those calls belong to the forecaster.
 *
 * Validators follow one shape: small field checks first, then a record
 * check that reads as a list of checks. Each helper stays tiny enough to
 * read on its own.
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
export const MAX_WINTER_NAME_LENGTH = 200;
export const MAX_WINTER_LABEL_LENGTH = 120;
export const MAX_WINTER_TIMELINE_DETAIL_LENGTH = 1000;
export const MAX_WINTER_TITLE_LENGTH = 120;

const FORECAST_KEYS = ['title', 'windows', 'layers', 'areas', 'timeline', 'discussion', 'amountUnit'];
const WINDOW_KEYS = ['id', 'name', 'kind', 'startsAt', 'endsAt'];
const CATEGORY_KEYS = ['id', 'label', 'color', 'minAmount', 'maxAmount'];
const LAYER_KEYS = ['id', 'windowId', 'name', 'precipitationType', 'displayMode', 'categories', 'thresholds', 'visible'];
const AREA_KEYS = ['id', 'layerId', 'windowId', 'categoryId', 'threshold', 'geometry', 'createdAt', 'updatedAt'];
const TIMELINE_ENTRY_KEYS = ['id', 'windowId', 'at', 'title', 'detail'];
const GEOMETRY_KEYS = ['type', 'coordinates'];

const WINDOW_KINDS: readonly WinterTimeWindowKind[] = ['period', 'event'];
const PRECIPITATION_TYPES: readonly WinterPrecipitationType[] = ['snow', 'ice'];
const DISPLAY_MODES: readonly WinterLayerDisplayMode[] = ['probabilistic', 'categorical'];
const AMOUNT_UNITS: readonly WinterAmountUnit[] = ['inches', 'centimeters'];

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

type WinterRecord = Record<string, unknown>;

/** True when a record carries no keys outside the allowed list. */
const hasOnlyKeys = (value: WinterRecord, keys: readonly string[]): boolean =>
  Object.keys(value).every((key) => keys.includes(key));

/** True when value is an ISO date-time string that parses. */
const isIsoTime = (value: unknown): value is string =>
  typeof value === 'string' && ISO_TIME.test(value) && Number.isFinite(Date.parse(value));

/** True when value is a usable entry id. */
const isId = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= 128;

/** True when value is null or a usable entry id. */
const isNullableId = (value: unknown): boolean => value === null || isId(value);

/** True when value is a non-empty name within the length limit. */
const isName = (value: unknown): boolean => {
  if (typeof value !== 'string') return false;
  if (value.trim().length === 0) return false;
  return value.length <= MAX_WINTER_NAME_LENGTH;
};

/** True when value is a non-empty label within the length limit. */
const isLabel = (value: unknown): boolean => {
  if (typeof value !== 'string') return false;
  if (value.trim().length === 0) return false;
  return value.length <= MAX_WINTER_LABEL_LENGTH;
};

/** True when value is a #rrggbb color string. */
const isHexColor = (value: unknown): boolean => typeof value === 'string' && HEX_COLOR.test(value);

/** True when value is a finite number. */
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** True when value is null or a finite amount chosen by the forecaster. */
const isAmount = (value: unknown): boolean => value === null || isFiniteNumber(value);

/** True when value is one of the allowed strings. */
const isEnum = <T extends string>(value: unknown, allowed: readonly T[]): value is T =>
  typeof value === 'string' && allowed.includes(value as T);

/** True when value is an array with at least one entry. */
const isNonEmptyArray = (value: unknown): value is unknown[] =>
  Array.isArray(value) && value.length > 0;

/** True when value is discussion text within the length limit. */
const isDiscussion = (value: unknown): boolean =>
  typeof value === 'string' && value.length <= MAX_WINTER_DISCUSSION_LENGTH;

/** True when every entry id appears once. */
const hasUniqueIds = (values: ReadonlyArray<{ id: string }>): boolean =>
  new Set(values.map((value) => value.id)).size === values.length;

/** True when value is a longitude from -180 to 180. */
const isLongitude = (value: unknown): boolean => isFiniteNumber(value) && value >= -180 && value <= 180;

/** True when value is a latitude from -90 to 90. */
const isLatitude = (value: unknown): boolean => isFiniteNumber(value) && value >= -90 && value <= 90;

/** True when value is one longitude and latitude pair. */
const isPosition = (value: unknown): boolean => {
  if (!Array.isArray(value)) return false;
  if (value.length !== 2) return false;
  const [longitude, latitude] = value;
  return isLongitude(longitude) && isLatitude(latitude);
};

/** True when value is a closed ring of at least four positions. */
const isClosedRing = (ring: unknown): boolean => {
  if (!Array.isArray(ring)) return false;
  if (ring.length < 4) return false;
  if (!ring.every(isPosition)) return false;
  return JSON.stringify(ring[0]) === JSON.stringify(ring[ring.length - 1]);
};

/** Counts every position across a list of rings. */
const countVertices = (rings: unknown[]): number =>
  rings.reduce<number>((total, ring) => total + (Array.isArray(ring) ? ring.length : 0), 0);

/** True when rings are closed and within the vertex budget. */
const isPolygonRings = (coordinates: unknown[]): boolean =>
  coordinates.every(isClosedRing) && countVertices(coordinates) <= MAX_WINTER_AREA_VERTICES;

/** True when value is a non-empty list of closed rings. */
const isRingSet = (polygon: unknown): boolean =>
  Array.isArray(polygon) && polygon.length > 0 && polygon.every(isClosedRing);

/** Counts every position across a MultiPolygon. */
const countMultiPolygonVertices = (coordinates: unknown[]): number =>
  coordinates.reduce<number>((total, polygon) => total + countVertices(polygon as unknown[]), 0);

/** True when polygons are closed rings within the vertex budget. */
const isMultiPolygonRings = (coordinates: unknown[]): boolean =>
  coordinates.every(isRingSet) && countMultiPolygonVertices(coordinates) <= MAX_WINTER_AREA_VERTICES;

/** Polygon and MultiPolygon only, with closed rings and a shared vertex budget per area. */
const isWinterGeometry = (value: unknown): boolean => {
  if (!isRecord(value)) return false;
  if (!hasOnlyKeys(value, GEOMETRY_KEYS)) return false;
  if (!isNonEmptyArray(value.coordinates)) return false;
  if (value.type === 'Polygon') return isPolygonRings(value.coordinates);
  if (value.type === 'MultiPolygon') return isMultiPolygonRings(value.coordinates);
  return false;
};

/** True when id, name, and kind are all valid. */
const isWindowIdentity = (value: WinterRecord): boolean =>
  [isId(value.id), isName(value.name), isEnum(value.kind, WINDOW_KINDS)].every(Boolean);

/** True when both times are ISO and start is no later than end. */
const isWindowTimes = (value: WinterRecord): boolean => {
  if (!isIsoTime(value.startsAt)) return false;
  if (!isIsoTime(value.endsAt)) return false;
  return Date.parse(value.startsAt) <= Date.parse(value.endsAt);
};

/** True when value is a valid Winter time window. */
export const isWinterTimeWindow = (value: unknown): value is WinterTimeWindow => {
  if (!isRecord(value)) return false;
  if (!hasOnlyKeys(value, WINDOW_KEYS)) return false;
  if (!isWindowIdentity(value)) return false;
  return isWindowTimes(value);
};

/** True when id, label, and color are all valid. */
const isCategoryIdentity = (value: WinterRecord): boolean =>
  [isId(value.id), isLabel(value.label), isHexColor(value.color)].every(Boolean);

/** True when both bounds are finite amounts, with no range or sign restrictions. */
const isAmountRange = (value: WinterRecord): boolean =>
  [isAmount(value.minAmount), isAmount(value.maxAmount)].every(Boolean);

/** True when value is a valid Winter category. */
export const isWinterCategory = (value: unknown): value is WinterCategory => {
  if (!isRecord(value)) return false;
  if (!hasOnlyKeys(value, CATEGORY_KEYS)) return false;
  if (!isCategoryIdentity(value)) return false;
  return isAmountRange(value);
};

/** True when value is a list of categories with unique ids. */
const isCategories = (value: unknown): value is WinterCategory[] => {
  if (!Array.isArray(value)) return false;
  if (!value.every(isWinterCategory)) return false;
  return hasUniqueIds(value);
};

/** True when value is a list of finite thresholds chosen by the forecaster. */
const isThresholds = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every(isFiniteNumber);

/** True when id, window link, and name are all valid. */
const isLayerIdentity = (value: WinterRecord): boolean =>
  [isId(value.id), isNullableId(value.windowId), isName(value.name)].every(Boolean);

/** True when precipitation type, display mode, and visibility are valid. */
const isLayerSettings = (value: WinterRecord): boolean =>
  [isEnum(value.precipitationType, PRECIPITATION_TYPES), isEnum(value.displayMode, DISPLAY_MODES), typeof value.visible === 'boolean'].every(Boolean);

/** True when value is a valid Winter layer. */
export const isWinterLayer = (value: unknown): value is WinterLayer => {
  if (!isRecord(value)) return false;
  if (!hasOnlyKeys(value, LAYER_KEYS)) return false;
  if (!isLayerIdentity(value)) return false;
  if (!isLayerSettings(value)) return false;
  return isCategories(value.categories) && isThresholds(value.thresholds);
};

/** True when id, layer link, window link, category link, and threshold are valid. */
const isAreaIdentity = (value: WinterRecord): boolean =>
  [isId(value.id), isId(value.layerId), isNullableId(value.windowId), isNullableId(value.categoryId), value.threshold === null || isFiniteNumber(value.threshold)].every(Boolean);

/** True when both audit times are ISO date-times. */
const isAreaTimes = (value: WinterRecord): boolean =>
  isIsoTime(value.createdAt) && isIsoTime(value.updatedAt);

/** True when value is a valid Winter area. */
export const isWinterArea = (value: unknown): value is WinterArea => {
  if (!isRecord(value)) return false;
  if (!hasOnlyKeys(value, AREA_KEYS)) return false;
  if (!isAreaIdentity(value)) return false;
  if (!isAreaTimes(value)) return false;
  return isWinterGeometry(value.geometry);
};

/** True when id, window link, time, and title are all valid. */
const isTimelineIdentity = (value: WinterRecord): boolean =>
  [isId(value.id), isNullableId(value.windowId), isIsoTime(value.at), isName(value.title)].every(Boolean);

/** True when detail is absent or short text. */
const isTimelineDetail = (value: WinterRecord): boolean => {
  if (value.detail === undefined) return true;
  if (typeof value.detail !== 'string') return false;
  return value.detail.length <= MAX_WINTER_TIMELINE_DETAIL_LENGTH;
};

/** True when value is a valid Winter timeline entry. */
export const isWinterTimelineEntry = (value: unknown): value is WinterTimelineEntry => {
  if (!isRecord(value)) return false;
  if (!hasOnlyKeys(value, TIMELINE_ENTRY_KEYS)) return false;
  if (!isTimelineIdentity(value)) return false;
  return isTimelineDetail(value);
};

/** True when value is a list of valid entries with unique ids. */
const isCollectionOf = <T>(value: unknown, check: (entry: unknown) => entry is T): value is T[] =>
  Array.isArray(value) && value.every(check) && hasUniqueIds(value as Array<{ id: string }>);

/** True when title is absent (saves from before titles existed) or text within the length limit. */
const isTitle = (value: unknown): boolean =>
  value === undefined || (typeof value === 'string' && value.length <= MAX_WINTER_TITLE_LENGTH);

/** True when amount unit, title, and discussion are valid. */
const isForecastHeader = (value: WinterRecord): boolean =>
  isEnum(value.amountUnit, AMOUNT_UNITS) && isDiscussion(value.discussion) && isTitle(value.title);

/** True when value is a valid Winter forecast. */
export const validateWinterForecast = (value: unknown): value is WinterForecast => {
  if (!isRecord(value)) return false;
  if (!hasOnlyKeys(value, FORECAST_KEYS)) return false;
  if (!isForecastHeader(value)) return false;
  return isCollectionOf(value.windows, isWinterTimeWindow)
    && isCollectionOf(value.layers, isWinterLayer)
    && isCollectionOf(value.areas, isWinterArea)
    && isCollectionOf(value.timeline, isWinterTimelineEntry);
};

interface CollectionErrorSpec<T> {
  check: (entry: unknown) => entry is T;
  key: string;
  label: string;
  singularLabel: string;
}

/** Returns why a collection fails validation, or null when it passes. */
const getCollectionError = <T>(value: WinterRecord, spec: CollectionErrorSpec<T>): string | null => {
  const entries = value[spec.key];
  if (!Array.isArray(entries)) return `Winter ${spec.label} must be a list.`;
  if (!entries.every(spec.check)) return `A Winter ${spec.singularLabel} has invalid fields.`;
  return hasUniqueIds(entries as Array<{ id: string }>) ? null : `Winter ${spec.label} IDs must be unique.`;
};

/**
 * Returns the first reason a value is not a Winter forecast, or null when it
 * is one. References between entries are not checked. A timeline entry or a
 * layer may name a window that is not in the forecast, and an area may name a
 * layer or category that is not there. Editors clean those links up. Loading
 * a forecast must not reject one over a stale link.
 */
const getTitleError = (value: WinterRecord): string | null => {
  if (value.title === undefined) return null;
  if (typeof value.title !== 'string') return 'Winter title must be text.';
  return value.title.length > MAX_WINTER_TITLE_LENGTH ? `Winter title exceeds ${MAX_WINTER_TITLE_LENGTH} characters.` : null;
};

/** Returns why the discussion text fails validation, or null when it passes. */
const getDiscussionError = (value: WinterRecord): string | null => {
  if (typeof value.discussion !== 'string') return 'Winter discussion must be text.';
  return value.discussion.length > MAX_WINTER_DISCUSSION_LENGTH
    ? `Winter discussion exceeds ${MAX_WINTER_DISCUSSION_LENGTH} characters.`
    : null;
};

/** Returns the header problem: amount unit, title, or discussion. */
const getHeaderError = (value: WinterRecord): string | null => {
  if (!isEnum(value.amountUnit, AMOUNT_UNITS)) return 'Winter amount unit is unsupported.';
  return getTitleError(value) ?? getDiscussionError(value);
};

export const getWinterValidationError = (value: unknown): string | null => {
  if (!isRecord(value)) return 'Winter forecast must be an object.';
  if (!hasOnlyKeys(value, FORECAST_KEYS)) return 'Winter forecast contains unsupported fields.';
  const headerError = getHeaderError(value);
  if (headerError) return headerError;
  const errors = [
    getCollectionError(value, { key: 'windows', check: isWinterTimeWindow, label: 'windows', singularLabel: 'window' }),
    getCollectionError(value, { key: 'layers', check: isWinterLayer, label: 'layers', singularLabel: 'layer' }),
    getCollectionError(value, { key: 'areas', check: isWinterArea, label: 'areas', singularLabel: 'area' }),
    getCollectionError(value, { key: 'timeline', check: isWinterTimelineEntry, label: 'timeline entries', singularLabel: 'timeline entry' }),
  ];
  return errors.find((error) => error !== null) ?? null;
};
