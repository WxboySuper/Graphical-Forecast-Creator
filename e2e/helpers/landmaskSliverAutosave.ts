import {
  LandmaskSliverAutosaveParseError,
  tornadoSnapshotFromPersistedRaw,
} from './landmaskSliverAutosaveParse';
import type { OutlookGeometry, TornadoAutosaveSnapshot } from './landmaskSliverAutosaveTypes';
import { isValidPersistedOutlookGeometry } from './landmaskSliverGeometryValidation';

export { LandmaskSliverAutosaveParseError } from './landmaskSliverAutosaveParse';
export type { OutlookGeometry, TornadoAutosaveSnapshot } from './landmaskSliverAutosaveTypes';

export const parsePersistedTornadoAutosave = (raw: string | null): TornadoAutosaveSnapshot => {
  if (raw === null) {
    throw new LandmaskSliverAutosaveParseError('Persisted autosave is missing');
  }
  if (raw === '') {
    throw new LandmaskSliverAutosaveParseError('Persisted autosave is empty');
  }
  return tornadoSnapshotFromPersistedRaw(raw);
};

// These guards narrow JSON nesting only. geometryHasOnlyValidRings below owns
// the semantic rules for minimum size, finite coordinates, closure, and vertices.
export const geometryIsValidOutlook = (geometry: OutlookGeometry | null | undefined): boolean => {
  return isValidPersistedOutlookGeometry(geometry);
};
