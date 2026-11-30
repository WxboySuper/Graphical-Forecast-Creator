import {
  landmaskSliverFeatureIdMatches,
  LANDMASK_SLIVER_FEATURE_ID,
  LANDMASK_SLIVER_PROBABILITY,
} from '../fixtures/landmaskSliverOutlook';
import {
  getForecastDataFromWorkspacePayload,
  type ForecastWorkspacePayload,
} from '../../src/utils/forecastWorkspaceEnvelope';
import { geometryHasOnlyValidRings } from '../../src/utils/outlookPolygonMasking/dropDegenerateClipRings';
import type { Polygon } from 'geojson';
import { coerceOutlookProbabilityMap } from '../../src/utils/outlookMapCoercion';
import type { OutlookGeometry, TornadoAutosaveSnapshot } from './landmaskSliverAutosaveTypes';

export class LandmaskSliverAutosaveParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LandmaskSliverAutosaveParseError';
  }
}

type TornadoFeature = { geometry?: OutlookGeometry; id?: string | number };

const LANDMASK_SLIVER_DAY = 1 as const;

const isRingShape = (value: unknown): boolean =>
  Array.isArray(value) && value.length > 0 && value.every(Array.isArray);

const isPolygonCoordinates = (coordinates: unknown): coordinates is Polygon['coordinates'] =>
  Array.isArray(coordinates)
  && coordinates.length > 0
  && coordinates.every(isRingShape);

const isValidPolygonCoordinates = (coordinates: unknown): boolean => {
  if (!isPolygonCoordinates(coordinates)) return false;
  try {
    return geometryHasOnlyValidRings({ type: 'Polygon', coordinates });
  } catch {
    return false;
  }
};

const isValidMultiPolygonCoordinates = (coordinates: unknown): boolean =>
  Array.isArray(coordinates)
  && coordinates.length > 0
  && coordinates.every(isValidPolygonCoordinates);

const isOutlookGeometry = (value: unknown): value is OutlookGeometry => {
  if (!value || typeof value !== 'object') return false;
  const geometry = value as OutlookGeometry;
  if (geometry.type === 'Polygon') return isValidPolygonCoordinates(geometry.coordinates);
  return geometry.type === 'MultiPolygon' && isValidMultiPolygonCoordinates(geometry.coordinates);
};

const persistedAutosaveObject = (parsed: unknown): Record<string, unknown> => {
  if (parsed === null || parsed === undefined) {
    throw new LandmaskSliverAutosaveParseError('Persisted autosave is not an object');
  }
  if (typeof parsed !== 'object') {
    throw new LandmaskSliverAutosaveParseError('Persisted autosave is not an object');
  }
  if (Array.isArray(parsed)) {
    throw new LandmaskSliverAutosaveParseError('Persisted autosave is not an object');
  }
  return parsed as Record<string, unknown>;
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

const tornadoFeaturesFromDay = (day: ReturnType<typeof loadDayOne>): TornadoFeature[] => {
  const map = coerceOutlookProbabilityMap(day.data?.tornado);
  if (!map || map.size === 0) {
    throw new LandmaskSliverAutosaveParseError('Persisted day 1 is missing tornado probability buckets');
  }
  const features = map.get(LANDMASK_SLIVER_PROBABILITY);
  if (!Array.isArray(features)) {
    throw new LandmaskSliverAutosaveParseError(`Persisted tornado data is missing ${LANDMASK_SLIVER_PROBABILITY} bucket`);
  }
  return features as TornadoFeature[];
};

const loadTornadoBucket = (day: ReturnType<typeof loadDayOne>): TornadoFeature[] =>
  tornadoFeaturesFromDay(day);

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
  const primary = features.find((feature) => landmaskSliverFeatureIdMatches(feature?.id))?.geometry;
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
