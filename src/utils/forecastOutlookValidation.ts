/**
 * Forecast-outlook import validation. It checks outlook payload structure and
 * feature geometry limits before data enters forecast state.
 */
import { MAX_ARRAY_ITEMS, fail, type ImportValidationResult } from './forecastValidationTypes';
import { validateFeature } from './forecastGeometryValidation';

/** Maximum features per outlook probability map. */
export const MAX_FEATURES_PER_MAP = 5_000;

const OUTLOOK_MAP_FIELDS = new Set(['tornado', 'wind', 'hail', 'totalSevere', 'day4-8', 'categorical']);
const OUTLOOK_TYPES = new Set(['tornado', 'wind', 'hail', 'totalSevere', 'day4-8', 'categorical']);
const METADATA_DATE_FIELDS = ['issueDate', 'validDate', 'createdAt', 'lastModified'] as const;

/** Probability and hatching keys each outlook map may contain. */
const ALLOWED_PROBABILITY_KEYS: Record<string, ReadonlySet<string>> = {
  tornado: new Set(['2%', '5%', '10%', '15%', '30%', '45%', '60%', 'CIG1', 'CIG2', 'CIG3']),
  wind: new Set(['5%', '15%', '30%', '45%', '60%', '75%', '90%', 'CIG1', 'CIG2', 'CIG3']),
  hail: new Set(['5%', '15%', '30%', '45%', '60%', 'CIG1', 'CIG2']),
  totalSevere: new Set(['5%', '15%', '30%', '45%', '60%', 'CIG1', 'CIG2']),
  categorical: new Set(['TSTM', 'MRGL', 'SLGT', 'ENH', 'MDT', 'HIGH']),
  'day4-8': new Set(['15%', '30%']),
};

/** Returns true when the probability key belongs to the outlook field named by the path. */
const isValidProbabilityKey = (field: string, probability: string): boolean => {
  const allowed = ALLOWED_PROBABILITY_KEYS[field];
  if (allowed === undefined) return true;
  if (allowed.has(probability)) return true;
  if (!probability.endsWith('#')) return false;
  const base = probability.slice(0, -1);
  if (base.endsWith('%')) return allowed.has(base);
  return allowed.has(`${base}%`);
};

/**
 * Normalizes a serialized outlook map into `[probability, features][]` entries,
 * returning null when the value is neither the canonical array form nor a
 * legacy plain object.
 */
// @codescene(disable:"Complex Conditional")
const outlookMapEntries = (value: unknown): Array<[string, unknown]> | null => {
  if (Array.isArray(value)) {
    const entries: Array<[string, unknown]> = [];
    for (const entry of value) {
      if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string') {
        return null;
      }
      entries.push([entry[0], entry[1]]);
    }
    return entries;
  }

  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>);
  }

  return null;
};

/** Validates one probability entry and its features, returning a failure or null. */
// @codescene(disable:"Complex Conditional")
const validateProbabilityEntry = (
  probability: string,
  features: unknown,
  path: string,
): ImportValidationResult | null => {
  const dotIndex = path.lastIndexOf('.');
  const field = dotIndex === -1 ? '' : path.slice(dotIndex + 1);
  if (!isValidProbabilityKey(field, probability)) {
    return fail(`${path} has invalid probability key "${probability}".`);
  }
  if (!Array.isArray(features)) {
    return fail(`${path} entry "${probability}" is missing its feature list.`);
  }
  if (features.length > MAX_FEATURES_PER_MAP) {
    return fail(`${path} entry "${probability}" contains too many features.`);
  }
  for (const feature of features) {
    const featureResult = validateFeature(feature);
    if (featureResult) return featureResult;
  }
  return null;
};

/**
 * Validates one serialized outlook map (probability -> feature array) with a
 * per-map feature bound. Supports the canonical `[probability, features][]`
 * serialization plus legacy plain-object maps.
 */
export const validateOutlookMap = (value: unknown, path: string): ImportValidationResult | null => {
  const entries = outlookMapEntries(value);
  if (entries === null) {
    return fail(`${path} must be an array of probability entries or a map object.`);
  }

  if (entries.length > MAX_ARRAY_ITEMS) {
    return fail(`${path} contains too many probability entries.`);
  }

  let featureCount = 0;
  for (const [probability, features] of entries) {
    const entryResult = validateProbabilityEntry(probability, features, path);
    if (entryResult) return entryResult;
    featureCount += Array.isArray(features) ? features.length : 0;
    if (featureCount > MAX_FEATURES_PER_MAP) {
      return fail(`${path} contains too many total features.`);
    }
  }

  return null;
};

/** Validates the legacy single-day outlooks section. */
// @codescene(disable:"Complex Conditional")
export const validateLegacyOutlooks = (outlooks: unknown): ImportValidationResult => {
  if (typeof outlooks !== 'object' || outlooks === null || Array.isArray(outlooks)) {
    return fail('Forecast outlooks are not a valid object.');
  }
  for (const field of OUTLOOK_MAP_FIELDS) {
    const map = (outlooks as Record<string, unknown>)[field];
    if (map === undefined) continue;
    const result = validateOutlookMap(map, `outlooks.${field}`);
    if (result) return result;
  }
  return { ok: true };
};

/** Returns a failure when a day key is not an integer in the 1-8 range. */
// @codescene(disable:"Complex Conditional")
const invalidDayKey = (dayKey: string): ImportValidationResult | null => {
  const dayNumber = Number(dayKey);
  if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 8) {
    return fail(`forecastCycle contains an invalid day "${dayKey}".`);
  }
  return null;
};

/**
 * Returns a failure when the saved current day is present but outside the
 * 1-8 contract. A missing value stays accepted so older single-day exports,
 * which only carried `outlooks`, still load.
 */
// @codescene(disable:"Complex Conditional")
const invalidCurrentDay = (currentDay: unknown): ImportValidationResult | null => {
  if (currentDay === undefined) return null;
  if (typeof currentDay !== 'number' || !Number.isInteger(currentDay) || currentDay < 1 || currentDay > 8) {
    return fail('forecastCycle.currentDay must be a forecast day between 1 and 8.');
  }
  return null;
};

/** Validates every outlook map on one saved day. */
const validateDayOutlookMaps = (dayKey: string, dayData: unknown): ImportValidationResult | null => {
  for (const field of OUTLOOK_MAP_FIELDS) {
    const map = (dayData as Record<string, unknown>)[field];
    if (map === undefined) continue;
    const result = validateOutlookMap(map, `forecastCycle.days.${dayKey}.data.${field}`);
    if (result) return result;
  }
  return null;
};

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const THIRTY_DAY_MONTHS = new Set([4, 6, 9, 11]);

/** Returns true for a non-null, non-array object. */
const isNonArrayObject = (value: unknown): value is Record<string, unknown> => {
  if (!value) return false;
  if (typeof value !== 'object') return false;
  return !Array.isArray(value);
};

/** Returns true when a date string carries no value. */
const isBlankDateString = (value: string): boolean => value.trim().length === 0;

const isLeapYear = (year: number): boolean => {
  if (year % 400 === 0) return true;
  if (year % 100 === 0) return false;
  return year % 4 === 0;
};

const daysInMonth = (year: number, month: number): number => {
  if (month === 2) {
    if (isLeapYear(year)) return 29;
    return 28;
  }
  if (THIRTY_DAY_MONTHS.has(month)) return 30;
  return 31;
};

const isValidCalendarDate = (year: number, month: number, day: number): boolean => {
  if (month < 1) return false;
  if (month > 12) return false;
  if (day < 1) return false;
  return day <= daysInMonth(year, month);
};

const isWithinTimeBound = (value: string | undefined, bound: number): boolean => {
  if (value === undefined) return true;
  return Number(value) <= bound;
};

/** Returns true when a non-blank value is a real ISO date or timestamp without calendar rollover. */
const isValidIsoDateString = (value: string): boolean => {
  const match = ISO_DATE_PATTERN.exec(value);
  if (!match) return false;
  const [, year, month, day, hour, minute, second] = match;
  if (!isValidCalendarDate(Number(year), Number(month), Number(day))) return false;
  if (!isWithinTimeBound(hour, 23)) return false;
  if (!isWithinTimeBound(minute, 59)) return false;
  return isWithinTimeBound(second, 59);
};

/** Blank legacy values are treated as absent; other strings must be real ISO dates. */
const isValidMetadataDateValue = (value: unknown): boolean => {
  if (typeof value !== 'string') return false;
  if (isBlankDateString(value)) return true;
  return isValidIsoDateString(value.trim());
};

const validateMetadataDates = (
  dayKey: string,
  record: Record<string, unknown>,
): ImportValidationResult | null => {
  for (const field of METADATA_DATE_FIELDS) {
    const value = record[field];
    if (value === undefined) continue;
    if (!isValidMetadataDateValue(value)) {
      return fail(`forecastCycle day "${dayKey}" metadata.${field} must be a valid date.`);
    }
  }
  return null;
};

const isKnownOutlookType = (value: unknown): boolean => {
  if (typeof value !== 'string') return false;
  return OUTLOOK_TYPES.has(value);
};

const validateLowProbabilityOutlooks = (
  dayKey: string,
  value: unknown,
): ImportValidationResult | null => {
  if (value === undefined) return null;
  if (!Array.isArray(value)) {
    return fail(`forecastCycle day "${dayKey}" metadata.lowProbabilityOutlooks must be an array.`);
  }
  for (const outlookType of value) {
    if (!isKnownOutlookType(outlookType)) {
      return fail(
        `forecastCycle day "${dayKey}" metadata.lowProbabilityOutlooks contains an invalid outlook type "${String(outlookType)}".`,
      );
    }
  }
  return null;
};

/** Validates the metadata block on one saved forecast day. */
const validateDayMetadata = (dayKey: string, metadata: unknown): ImportValidationResult | null => {
  if (metadata === undefined) return null;
  if (!isNonArrayObject(metadata)) {
    return fail(`forecastCycle day "${dayKey}" metadata is not a valid object.`);
  }
  const dateResult = validateMetadataDates(dayKey, metadata);
  if (dateResult) return dateResult;
  return validateLowProbabilityOutlooks(dayKey, metadata.lowProbabilityOutlooks);
};

/** Validates one saved forecast day and its outlook maps. */
const validateForecastDay = (dayKey: string, day: unknown): ImportValidationResult | null => {
  const invalidDay = invalidDayKey(dayKey);
  if (invalidDay) return invalidDay;

  if (!isNonArrayObject(day)) {
    return fail(`forecastCycle day "${dayKey}" is not a valid object.`);
  }

  const metadataResult = validateDayMetadata(dayKey, day.metadata);
  if (metadataResult) return metadataResult;

  if (!isNonArrayObject(day.data)) {
    return fail(`forecastCycle day "${dayKey}" is missing valid outlook data.`);
  }

  return validateDayOutlookMaps(dayKey, day.data);
};

/** Validates the multi-day forecastCycle section of a saved document. */
// @codescene(disable:"Complex Method", disable:"Overall Code Complexity", disable:"Complex Conditional")
export const validateForecastCycle = (value: unknown): ImportValidationResult => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return fail('forecastCycle is not a valid object.');
  }

  const cycle = value as { days?: unknown };
  if (cycle.days === undefined) {
    return fail('forecastCycle is missing its days map.');
  }

  if (typeof cycle.days !== 'object' || cycle.days === null || Array.isArray(cycle.days)) {
    return fail('forecastCycle.days is not a valid object.');
  }

  const days = cycle.days as Record<string, unknown>;
  const dayKeys = Object.keys(days);
  if (dayKeys.length > 8) {
    return fail('forecastCycle contains more than the supported forecast days.');
  }

  const currentDayError = invalidCurrentDay((value as { currentDay?: unknown }).currentDay);
  if (currentDayError) return currentDayError;

  for (const dayKey of dayKeys) {
    const dayResult = validateForecastDay(dayKey, days[dayKey]);
    if (dayResult) return dayResult;
  }

  return { ok: true };
};
