import type { MultiPolygon, Polygon } from 'geojson';
import {
  geometryHasOnlyValidRings,
  MIN_RING_POSITIONS,
} from '../../src/utils/outlookPolygonMasking/dropDegenerateClipRings';
import {
  LandmaskSliverAutosaveParseError,
  tornadoSnapshotFromPersistedRaw,
} from './landmaskSliverAutosaveParse';
import type { OutlookGeometry, TornadoAutosaveSnapshot } from './landmaskSliverAutosaveTypes';

export { LandmaskSliverAutosaveParseError } from './landmaskSliverAutosaveParse';
export type { OutlookGeometry, TornadoAutosaveSnapshot } from './landmaskSliverAutosaveTypes';

const emptySnapshot = (): TornadoAutosaveSnapshot => ({ geometries: [], primary: null });

const isValidGeometry = (geometry: Polygon | MultiPolygon): boolean => {
  try {
    if (!Array.isArray(geometry.coordinates)) return false;
    return geometryHasOnlyValidRings(geometry);
  } catch {
    return false;
  }
};

export const parsePersistedTornadoAutosave = (raw: string | null): TornadoAutosaveSnapshot => {
  if (raw === null) return emptySnapshot();
  if (raw === '') {
    throw new LandmaskSliverAutosaveParseError('Persisted autosave is empty');
  }
  return tornadoSnapshotFromPersistedRaw(raw);
};

const isPosition = (value: unknown): value is number[] =>
  Array.isArray(value)
  && value.length >= 2
  && typeof value[0] === 'number'
  && typeof value[1] === 'number'
  && Number.isFinite(value[0])
  && Number.isFinite(value[1]);

const isRing = (value: unknown): value is number[][] =>
  Array.isArray(value) && value.length >= MIN_RING_POSITIONS && value.every(isPosition);

const isPolygonCoordinates = (coordinates: unknown): coordinates is Polygon['coordinates'] =>
  Array.isArray(coordinates) && coordinates.length >= 1 && coordinates.every(isRing);

const isMultiPolygonCoordinates = (coordinates: unknown): coordinates is MultiPolygon['coordinates'] =>
  Array.isArray(coordinates)
  && coordinates.length >= 1
  && coordinates.every((polygon) => Array.isArray(polygon) && polygon.length >= 1 && polygon.every(isRing));

const outlookGeometryAsGeoJson = (geometry: OutlookGeometry): Polygon | MultiPolygon | null => {
  switch (geometry.type) {
    case 'Polygon': {
      if (!isPolygonCoordinates(geometry.coordinates)) return null;
      return { type: 'Polygon', coordinates: geometry.coordinates };
    }
    case 'MultiPolygon': {
      if (!isMultiPolygonCoordinates(geometry.coordinates)) return null;
      return { type: 'MultiPolygon', coordinates: geometry.coordinates };
    }
    default:
      return null;
  }
};

export const geometryIsValidOutlook = (geometry: OutlookGeometry | null | undefined): boolean => {
  if (!geometry?.type) return false;
  if (!Array.isArray(geometry.coordinates)) return false;
  try {
    const geoJson = outlookGeometryAsGeoJson(geometry);
    return geoJson !== null && isValidGeometry(geoJson);
  } catch {
    return false;
  }
};
