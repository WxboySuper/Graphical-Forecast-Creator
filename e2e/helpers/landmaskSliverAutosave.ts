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

const LANDMASK_SLIVER_DAY = '1';

const requireTornadoFeatures = (parsed: Record<string, unknown>): TornadoFeature[] => {
  let forecast;
  try {
    forecast = getForecastDataFromWorkspacePayload(parsed as unknown as ForecastWorkspacePayload);
  } catch {
    throw new LandmaskSliverAutosaveParseError('Persisted autosave envelope or forecast shape is invalid');
  }
  const day = forecast.forecastCycle?.days?.[LANDMASK_SLIVER_DAY];
  if (!day) {
    throw new LandmaskSliverAutosaveParseError(`Persisted forecast is missing day ${LANDMASK_SLIVER_DAY}`);
  }
  const buckets = day.data?.tornado;
  if (!Array.isArray(buckets)) {
    throw new LandmaskSliverAutosaveParseError('Persisted day 1 is missing tornado probability buckets');
  }
  const bucket = buckets.find(([probability]) => probability === LANDMASK_SLIVER_PROBABILITY);
  if (!bucket) {
    throw new LandmaskSliverAutosaveParseError(`Persisted tornado data is missing ${LANDMASK_SLIVER_PROBABILITY} bucket`);
  }
  const features = bucket[1];
  if (!Array.isArray(features)) {
    throw new LandmaskSliverAutosaveParseError('Persisted tornado bucket features are not an array');
  }
  return features;
};

const snapshotFromFeatures = (features: TornadoFeature[]): TornadoAutosaveSnapshot => {
  if (features.length === 0) {
    throw new LandmaskSliverAutosaveParseError('Persisted tornado bucket has no features');
  }
  const geometries = features.map((feature) => feature?.geometry).filter(isOutlookGeometry);
  const primary = features.find((feature) => feature?.id === LANDMASK_SLIVER_FEATURE_ID)?.geometry;
  if (!isOutlookGeometry(primary)) {
    throw new LandmaskSliverAutosaveParseError(`Persisted forecast is missing feature ${LANDMASK_SLIVER_FEATURE_ID}`);
  }
  return { geometries, primary };
};

export const parsePersistedTornadoAutosave = (raw: string | null): TornadoAutosaveSnapshot => {
  if (!raw) return emptySnapshot();
  return snapshotFromFeatures(requireTornadoFeatures(parseRecord(raw)));
};

export const geometryIsValidOutlook = (geometry: OutlookGeometry): boolean => {
  if (!geometry.type || !geometry.coordinates) return false;
  if (geometry.type === 'Polygon') return isValidGeometry(geometry as Polygon);
  if (geometry.type === 'MultiPolygon') return isValidGeometry(geometry as MultiPolygon);
  return false;
};