import type { MultiPolygon, Polygon } from 'geojson';
import {
  LANDMASK_SLIVER_FEATURE_ID,
  LANDMASK_SLIVER_PROBABILITY,
} from '../fixtures/landmaskSliverOutlook';
import { geometryHasOnlyValidRings } from '../../src/utils/outlookPolygonMasking/dropDegenerateClipRings';

type OutlookGeometry = { type?: string; coordinates?: unknown };

export type TornadoAutosaveSnapshot = {
  geometries: OutlookGeometry[];
  primary: OutlookGeometry | null;
};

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
  return Boolean(geometry.type && geometry.coordinates);
};

const parseRecord = (raw: string): Record<string, unknown> | null => {
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
};

type TornadoFeature = { geometry?: OutlookGeometry; id?: string };

const getTornadoFeatures = (parsed: Record<string, unknown>): TornadoFeature[] => {
  const nested = parsed.forecast as Record<string, unknown> | undefined;
  const forecastCycle = (nested?.forecastCycle ?? parsed.forecastCycle) as {
    days?: Record<string, { data?: { tornado?: [string, { geometry?: OutlookGeometry; id?: string }[]][] } }>;
  } | undefined;
  const buckets = forecastCycle?.days?.['1']?.data?.tornado;
<<<<<<< HEAD
  if (!Array.isArray(buckets)) {
    return emptySnapshot();
  }
=======
  if (!Array.isArray(buckets)) return [];
>>>>>>> 62c7a474c (test(e2e): address land-mask review findings)
  return buckets.find(([probability]) => probability === LANDMASK_SLIVER_PROBABILITY)?.[1] ?? [];
};

const snapshotFromFeatures = (features: TornadoFeature[]): TornadoAutosaveSnapshot => {
  if (features.length === 0) return emptySnapshot();
  const geometries = features.map((feature) => feature?.geometry).filter(isOutlookGeometry);
  const primary = features.find((feature) => feature?.id === LANDMASK_SLIVER_FEATURE_ID)?.geometry;
  return { geometries, primary: isOutlookGeometry(primary) ? primary : null };
};

export const parsePersistedTornadoAutosave = (raw: string | null): TornadoAutosaveSnapshot => {
  if (!raw) return emptySnapshot();
  const parsed = parseRecord(raw);
  return parsed ? snapshotFromFeatures(getTornadoFeatures(parsed)) : emptySnapshot();
};

export const geometryIsValidOutlook = (geometry: OutlookGeometry): boolean => {
  if (!geometry.type || !geometry.coordinates) return false;
  if (geometry.type === 'Polygon') return isValidGeometry(geometry as Polygon);
  if (geometry.type === 'MultiPolygon') return isValidGeometry(geometry as MultiPolygon);
  return false;
};

