import type { MultiPolygon, Polygon } from 'geojson';
import { geometryHasOnlyValidRings } from '../../src/utils/outlookPolygonMasking/dropDegenerateClipRings';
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
  Array.isArray(value) && value.every(isPosition);

const isPolygonCoordinates = (coordinates: unknown): coordinates is Polygon['coordinates'] =>
  Array.isArray(coordinates) && coordinates.every(isRing);

const isMultiPolygonCoordinates = (coordinates: unknown): coordinates is MultiPolygon['coordinates'] =>
  Array.isArray(coordinates) && coordinates.every((polygon) => Array.isArray(polygon) && polygon.every(isRing));

export const geometryIsValidOutlook = (geometry: OutlookGeometry): boolean => {
  if (!geometry || !geometry.type || !Array.isArray(geometry.coordinates)) return false;
  try {
    if (geometry.type === 'Polygon' && isPolygonCoordinates(geometry.coordinates)) {
      return isValidGeometry({ type: 'Polygon', coordinates: geometry.coordinates });
    }
    if (geometry.type === 'MultiPolygon' && isMultiPolygonCoordinates(geometry.coordinates)) {
      return isValidGeometry({ type: 'MultiPolygon', coordinates: geometry.coordinates });
    }
  } catch {
    return false;
  }
  return false;
};