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

export const parsePersistedTornadoAutosave = (raw: string | null): TornadoAutosaveSnapshot => {
  if (!raw) return emptySnapshot();

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return emptySnapshot();
  }

  const nested = parsed.forecast as Record<string, unknown> | undefined;
  const forecastCycle = (nested?.forecastCycle ?? parsed.forecastCycle) as {
    days?: Record<string, { data?: { tornado?: [string, { geometry?: OutlookGeometry; id?: string }[]][] } }>;
  } | undefined;
  const buckets = forecastCycle?.days?.['1']?.data?.tornado;
  if (!Array.isArray(buckets)) {
    throw new Error('Unexpected autosave shape: missing days[1].data.tornado');
  }

  const bucket = buckets.find(([probability]) => probability === LANDMASK_SLIVER_PROBABILITY);
  const features = bucket?.[1];
  if (!Array.isArray(features) || features.length === 0) return emptySnapshot();

  const geometries = features.map((feature) => feature?.geometry).filter(isOutlookGeometry);
  const primary = features.find((feature) => feature?.id === LANDMASK_SLIVER_FEATURE_ID)?.geometry;
  return { geometries, primary: isOutlookGeometry(primary) ? primary : null };
};

export const geometryIsValidOutlook = (geometry: OutlookGeometry): boolean => {
  if (!geometry.type || !geometry.coordinates) return false;
  if (geometry.type === 'Polygon') return isValidGeometry(geometry as Polygon);
  if (geometry.type === 'MultiPolygon') return isValidGeometry(geometry as MultiPolygon);
  return false;
};
