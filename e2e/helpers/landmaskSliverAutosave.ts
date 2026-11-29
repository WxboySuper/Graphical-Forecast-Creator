import type { MultiPolygon, Polygon } from 'geojson';
import {
  LANDMASK_SLIVER_FEATURE_ID,
  LANDMASK_SLIVER_PROBABILITY,
} from '../fixtures/landmaskSliverOutlook';
import { geometryHasOnlyValidRings } from '../../src/utils/outlookPolygonMasking/dropDegenerateClipRings';
import {
  getForecastDataFromWorkspacePayload,
  type ForecastWorkspacePayload,
} from '../../src/utils/forecastWorkspaceEnvelope';

// @codescene(disable:"Overall Code Complexity")
type OutlookGeometry = { type?: string; coordinates?: unknown };

export type TornadoAutosaveSnapshot = {
  geometries: OutlookGeometry[];
  primary: OutlookGeometry | null;
};

export class LandmaskSliverAutosaveParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LandmaskSliverAutosaveParseError';
  }
}

const emptySnapshot = (): TornadoAutosaveSnapshot => ({ geometries: [], primary: null });

const isValidGeometry = (geometry: Polygon | MultiPolygon): boolean => {
  try {
    if (!Array.isArray(geometry.coordinates)) return false;
    return geometryHasOnlyValidRings(geometry);
  } catch {
    return false;
  }
};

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

type TornadoFeature = { geometry?: OutlookGeometry; id?: string | number };

const LANDMASK_SLIVER_DAY = 1 as const;

const requireWrappedForecast = (parsed: Record<string, unknown>) => {
  try {
    return getForecastDataFromWorkspacePayload(parsed as unknown as ForecastWorkspacePayload);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new LandmaskSliverAutosaveParseError(
      `Persisted autosave envelope or forecast shape is invalid: ${detail}`,
    );
  }
};

const requireDayOne = (forecast: ReturnType<typeof getForecastDataFromWorkspacePayload>) => {
  const day = forecast.forecastCycle?.days?.[LANDMASK_SLIVER_DAY];
  if (!day) {
    throw new LandmaskSliverAutosaveParseError(`Persisted forecast is missing day ${LANDMASK_SLIVER_DAY}`);
  }
  return day;
};

const requireTornadoBuckets = (day: ReturnType<typeof requireDayOne>) => {
  const buckets = day.data?.tornado;
  if (!Array.isArray(buckets)) {
    throw new LandmaskSliverAutosaveParseError('Persisted day 1 is missing tornado probability buckets');
  }
  return buckets;
};

const requireTornadoFeatures = (parsed: Record<string, unknown>): TornadoFeature[] => {
  const buckets = requireTornadoBuckets(requireDayOne(requireWrappedForecast(parsed)));
  const bucket = buckets.find(
    (entry) => Array.isArray(entry) && entry.length >= 2 && entry[0] === LANDMASK_SLIVER_PROBABILITY,
  );
  if (!bucket) {
    throw new LandmaskSliverAutosaveParseError(`Persisted tornado data is missing ${LANDMASK_SLIVER_PROBABILITY} bucket`);
  }
  const features = bucket[1];
  if (!Array.isArray(features)) {
    throw new LandmaskSliverAutosaveParseError('Persisted tornado bucket features are not an array');
  }
  return features;
};

const requireOutlookGeometry = (geometry: unknown, index: number): OutlookGeometry => {
  if (!isOutlookGeometry(geometry)) {
    throw new LandmaskSliverAutosaveParseError(
      `Persisted tornado feature ${index} has invalid or missing geometry`,
    );
  }
  return geometry;
};

const snapshotFromFeatures = (features: TornadoFeature[]): TornadoAutosaveSnapshot => {
  if (features.length === 0) {
    throw new LandmaskSliverAutosaveParseError('Persisted tornado bucket has no features');
  }
  const geometries = features.map((feature, index) => requireOutlookGeometry(feature?.geometry, index));
  const primary = features.find((feature) => feature?.id === LANDMASK_SLIVER_FEATURE_ID)?.geometry;
  if (!isOutlookGeometry(primary)) {
    throw new LandmaskSliverAutosaveParseError(`Persisted forecast is missing feature ${LANDMASK_SLIVER_FEATURE_ID}`);
  }
  return { geometries, primary };
};

export const parsePersistedTornadoAutosave = (raw: string | null): TornadoAutosaveSnapshot => {
  if (raw === null) return emptySnapshot();
  if (raw === '') {
    throw new LandmaskSliverAutosaveParseError('Persisted autosave is empty');
  }
  return snapshotFromFeatures(requireTornadoFeatures(parseRecord(raw)));
};

export const geometryIsValidOutlook = (geometry: OutlookGeometry): boolean => {
  if (!geometry.type || !Array.isArray(geometry.coordinates)) return false;
  try {
    if (geometry.type === 'Polygon') return isValidGeometry(geometry as Polygon);
    if (geometry.type === 'MultiPolygon') return isValidGeometry(geometry as MultiPolygon);
  } catch {
    return false;
  }
  return false;
};