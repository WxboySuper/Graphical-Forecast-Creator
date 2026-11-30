import {
  LandmaskSliverAutosaveParseError,
  tornadoSnapshotFromPersistedRaw,
} from './landmaskSliverAutosaveParse';
import type { TornadoAutosaveSnapshot } from './landmaskSliverAutosaveTypes';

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

// These guards narrow JSON nesting only. isValidPersistedOutlookGeometry in the
// validation module applies production rules for size, finite coordinates, closure, and vertices.
