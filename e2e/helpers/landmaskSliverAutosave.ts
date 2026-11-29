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