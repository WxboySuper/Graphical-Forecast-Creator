import {
  landmaskSliverFeatureIdMatches,
  LANDMASK_SLIVER_FEATURE_ID,
  LANDMASK_SLIVER_PROBABILITY,
} from '../fixtures/landmaskSliverOutlook';
import {
  declaresWorkspaceEnvelope,
  getForecastDataFromWorkspacePayload,
  isRecord,
  isForecastSaveDataShape,
  isWorkspaceSaveEnvelope,
  type ForecastWorkspacePayload,
} from '../../src/utils/forecastWorkspaceEnvelope';
import { coerceOutlookProbabilityMap } from '../../src/utils/outlookMapCoercion';
import type { OutlookGeometry, TornadoAutosaveSnapshot } from './landmaskSliverAutosaveTypes';
import { isValidPersistedOutlookGeometry } from './landmaskSliverGeometryValidation';

export class LandmaskSliverAutosaveParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LandmaskSliverAutosaveParseError';
  }
}

type TornadoFeature = { geometry?: unknown; id?: unknown };

const LANDMASK_SLIVER_DAY = 1 as const;

const isOutlookGeometry = isValidPersistedOutlookGeometry;

const persistedAutosaveObject = (parsed: unknown): Record<string, unknown> => {
  if (!isRecord(parsed)) {
    throw new LandmaskSliverAutosaveParseError('Persisted autosave is not an object');
  }
  return parsed;
};

const parseRecord = (raw: string): Record<string, unknown> => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new LandmaskSliverAutosaveParseError('Persisted autosave is not valid JSON');
  }
  return persistedAutosaveObject(parsed);
};

const unsupportedSingleDayPayload = (value: { type: string }): boolean => value.type === 'single-day';

const validateWorkspacePayload = (parsed: Record<string, unknown>): ForecastWorkspacePayload => {
  if (!isWorkspaceSaveEnvelope(parsed)) {
    throw new LandmaskSliverAutosaveParseError('Persisted workspace envelope is invalid');
  }
  if (unsupportedSingleDayPayload(parsed.forecast)) {
    throw new LandmaskSliverAutosaveParseError('Persisted single-day payload is unsupported for tornado day 1');
  }
  return parsed;
};

const validateLegacyPayload = (parsed: Record<string, unknown>): ForecastWorkspacePayload => {
  if (!isForecastSaveDataShape(parsed)) {
    throw new LandmaskSliverAutosaveParseError('Persisted forecast payload is invalid');
  }
  if (unsupportedSingleDayPayload(parsed)) {
    throw new LandmaskSliverAutosaveParseError('Persisted single-day payload is unsupported for tornado day 1');
  }
  return parsed;
};

const asForecastWorkspacePayload = (parsed: Record<string, unknown>): ForecastWorkspacePayload =>
  declaresWorkspaceEnvelope(parsed)
    ? validateWorkspacePayload(parsed)
    : validateLegacyPayload(parsed);

const loadWrappedForecast = (parsed: Record<string, unknown>) => {
  try {
    return getForecastDataFromWorkspacePayload(asForecastWorkspacePayload(parsed));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new LandmaskSliverAutosaveParseError(
      `Persisted autosave envelope or forecast shape is invalid: ${detail}`,
    );
  }
};

const loadDayOne = (
  forecast: ReturnType<typeof getForecastDataFromWorkspacePayload>,
) => {
  // GFC `forecastCycle.days` is keyed by day number (1..N), not a zero-based array index.
  const day = forecast.forecastCycle?.days?.[LANDMASK_SLIVER_DAY];
  if (!day) {
    throw new LandmaskSliverAutosaveParseError(`Persisted forecast is missing day ${LANDMASK_SLIVER_DAY}`);
  }
  return day;
};

const tornadoMapFromDay = (day: ReturnType<typeof loadDayOne>) => {
  const rawBuckets = day.data?.tornado;
  const map = coerceOutlookProbabilityMap(rawBuckets);
  if (!map || map.size === 0) {
    const availableBuckets = isRecord(rawBuckets) ? Object.keys(rawBuckets).join(', ') : 'none';
    throw new LandmaskSliverAutosaveParseError(
      `Persisted day 1 is missing tornado probability buckets (available: ${availableBuckets || 'none'})`,
    );
  }
  return map;
};

const featuresFromTornadoMap = (map: ReturnType<typeof tornadoMapFromDay>): TornadoFeature[] => {
  const features = map.get(LANDMASK_SLIVER_PROBABILITY);
  if (!Array.isArray(features)) {
    throw new LandmaskSliverAutosaveParseError(`Persisted tornado data is missing ${LANDMASK_SLIVER_PROBABILITY} bucket`);
  }
  if (!features.every(isRecord)) {
    throw new LandmaskSliverAutosaveParseError('Persisted tornado bucket contains a malformed feature');
  }
  return features;
};

const tornadoFeaturesFromDay = (day: ReturnType<typeof loadDayOne>): TornadoFeature[] =>
  featuresFromTornadoMap(tornadoMapFromDay(day));

const tornadoFeaturesFromRecord = (parsed: Record<string, unknown>): TornadoFeature[] =>
  tornadoFeaturesFromDay(loadDayOne(loadWrappedForecast(parsed)));

const geometriesFromFeatures = (features: TornadoFeature[]): OutlookGeometry[] =>
  features.map((feature, index) => {
    const geometry = feature?.geometry;
    if (!isOutlookGeometry(geometry)) {
      throw new LandmaskSliverAutosaveParseError(
        `Persisted tornado feature ${index} has invalid or missing geometry`,
      );
    }
    return geometry;
  });

const primaryGeometryFromFeatures = (features: TornadoFeature[]): OutlookGeometry => {
  const primary = features.find((feature) => landmaskSliverFeatureIdMatches(feature?.id))?.geometry;
  if (!isOutlookGeometry(primary)) {
    const featureIds = features.map((feature) => String(feature?.id ?? 'unknown')).join(', ');
    throw new LandmaskSliverAutosaveParseError(
      `Persisted forecast is missing feature ${LANDMASK_SLIVER_FEATURE_ID} (available: ${featureIds || 'none'})`,
    );
  }
  return primary;
};

export const tornadoSnapshotFromPersistedRaw = (raw: string): TornadoAutosaveSnapshot => {
  const features = tornadoFeaturesFromRecord(parseRecord(raw));
  if (features.length === 0) {
    throw new LandmaskSliverAutosaveParseError('Persisted tornado bucket has no features');
  }
  return {
    geometries: geometriesFromFeatures(features),
    primary: primaryGeometryFromFeatures(features),
  };
};
