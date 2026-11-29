import {
  LANDMASK_SLIVER_FEATURE_ID,
  LANDMASK_SLIVER_PROBABILITY,
} from '../fixtures/landmaskSliverOutlook';
import {
  getForecastDataFromWorkspacePayload,
  type ForecastWorkspacePayload,
} from '../../src/utils/forecastWorkspaceEnvelope';
import type { OutlookGeometry, TornadoAutosaveSnapshot } from './landmaskSliverAutosaveTypes';

export class LandmaskSliverAutosaveParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LandmaskSliverAutosaveParseError';
  }
}

type TornadoFeature = { geometry?: OutlookGeometry; id?: string | number };

const LANDMASK_SLIVER_DAY = 1 as const;

const isOutlookGeometry = (value: unknown): value is OutlookGeometry => {
  if (!value || typeof value !== 'object') return false;
  const geometry = value as OutlookGeometry;
  return (
    (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon')
    && Array.isArray(geometry.coordinates)
  );
};

const parseRecord = (raw: string): Record<string, unknown> => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new LandmaskSliverAutosaveParseError('Persisted autosave is not valid JSON');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new LandmaskSliverAutosaveParseError('Persisted autosave is not an object');
  }
  return parsed as Record<string, unknown>;
};

const loadWrappedForecast = (parsed: Record<string, unknown>) => {
  try {
    return getForecastDataFromWorkspacePayload(parsed as unknown as ForecastWorkspacePayload);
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

const isTornadoProbabilityBucket = (entry: unknown): entry is [unknown, unknown] =>
  Array.isArray(entry) && entry.length >= 2 && entry[0] === LANDMASK_SLIVER_PROBABILITY;

const tornadoBucketsFromDay = (day: ReturnType<typeof loadDayOne>) => {
  const buckets = day.data?.tornado;
  if (!Array.isArray(buckets)) {
    throw new LandmaskSliverAutosaveParseError('Persisted day 1 is missing tornado probability buckets');
  }
  return buckets;
};

const tornadoFeaturesFromBuckets = (buckets: unknown[]): TornadoFeature[] => {
  const bucket = buckets.find(isTornadoProbabilityBucket);
  if (!bucket) {
    throw new LandmaskSliverAutosaveParseError(`Persisted tornado data is missing ${LANDMASK_SLIVER_PROBABILITY} bucket`);
  }
  const features = bucket[1];
  if (!Array.isArray(features)) {
    throw new LandmaskSliverAutosaveParseError('Persisted tornado bucket features are not an array');
  }
  return features as TornadoFeature[];
};

const loadTornadoBucket = (day: ReturnType<typeof loadDayOne>): TornadoFeature[] =>
  tornadoFeaturesFromBuckets(tornadoBucketsFromDay(day));

const tornadoFeaturesFromRecord = (parsed: Record<string, unknown>): TornadoFeature[] =>
  loadTornadoBucket(loadDayOne(loadWrappedForecast(parsed)));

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
  const primary = features.find(
    (feature) => String(feature?.id) === String(LANDMASK_SLIVER_FEATURE_ID),
  )?.geometry;
  if (!isOutlookGeometry(primary)) {
    throw new LandmaskSliverAutosaveParseError(`Persisted forecast is missing feature ${LANDMASK_SLIVER_FEATURE_ID}`);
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