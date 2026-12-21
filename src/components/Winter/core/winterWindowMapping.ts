/**
 * Maps free-text Winter windows to stored window fields and projects stored
 * windows back using the editor's exact free-text time overrides.
 */
import type { WinterTimeWindow as StoredWindow } from '../../../types/winter';
import { MAX_WINTER_NAME_LENGTH } from '../../../utils/winterValidation';
import {
  formatTimeInstant,
  parseStoredTime,
  parseWinterFreeTextTime,
  sameInstant,
  WINTER_FALLBACK_INSTANT,
  type WinterTimeInstant,
} from './winterFreeTextTime';
import type { WinterWindow } from './winterTypes';

export interface LegacyWindowsRequest {
  windows: WinterWindow[];
  previous: StoredWindow[];
  previousWindows?: WinterWindow[];
  referenceYear?: number;
}

export interface StoredWindowsProjectionRequest {
  windows: StoredWindow[];
  overrides: WinterWindow[];
}

interface WindowContext {
  window: WinterWindow;
  previous?: StoredWindow;
  previousLabel?: WinterWindow;
  referenceYear?: number;
}

interface WindowEndContext extends WindowContext {
  start: WinterTimeInstant;
}

interface WindowNameRequest {
  name: string;
}

interface WindowTextContext {
  window: WinterWindow;
  previous?: StoredWindow;
}

interface SameInstantRequest {
  first: WinterTimeInstant;
  second: WinterTimeInstant;
}

interface PreviousEndRequest {
  previous?: StoredWindow;
  start: WinterTimeInstant;
}

interface PreviousEndMatch {
  instant: WinterTimeInstant;
  text: string;
}

interface WindowTimeResolution {
  instant: WinterTimeInstant;
  text: string | null;
}

const windowName = ({ name }: WindowNameRequest): string =>
  (name.trim() ? name.slice(0, MAX_WINTER_NAME_LENGTH) : 'Untitled window');

const previousStartText = ({ parsed, previous }: { parsed: WinterTimeInstant; previous?: StoredWindow }): string | null => {
  if (!previous) return null;
  const stored = parseStoredTime({ value: previous.startsAt });
  if (!stored) return null;
  return sameInstant({ first: parsed, second: stored }) ? previous.startsAt : null;
};

const unchangedStartResolution = ({ window, previous, previousLabel }: WindowContext): WindowTimeResolution | null => {
  if (!previous) return null;
  if (!previousLabel) return null;
  if (window.starts !== previousLabel.starts) return null;
  const stored = parseStoredTime({ value: previous.startsAt });
  if (!stored) return null;
  return { instant: stored, text: previous.startsAt };
};

const resolveStart = ({ window, previous, previousLabel, referenceYear }: WindowContext): WindowTimeResolution => {
  const unchanged = unchangedStartResolution({ window, previous, previousLabel });
  if (unchanged) return unchanged;
  const parsed = parseWinterFreeTextTime({ value: window.starts, referenceYear });
  if (parsed) {
    return { instant: parsed, text: previousStartText({ parsed, previous }) };
  }
  if (previous) {
    const stored = parseStoredTime({ value: previous.startsAt });
    if (stored) return { instant: stored, text: previous.startsAt };
  }
  return { instant: WINTER_FALLBACK_INSTANT, text: null };
};

const isEventWithoutEnd = ({ window }: WindowTextContext): boolean => {
  if (window.type !== 'event') return false;
  return window.ends.trim() === '';
};

const usablePreviousEnd = ({ previous, start }: PreviousEndRequest): PreviousEndMatch | null => {
  if (!previous) return null;
  const stored = parseStoredTime({ value: previous.endsAt });
  if (!stored) return null;
  if (stored.ms < start.ms) return null;
  return { instant: stored, text: previous.endsAt };
};

const eventEndResolution = ({ previous, start }: PreviousEndRequest): WindowTimeResolution => {
  if (!previous) return { instant: start, text: null };
  if (previous.kind !== 'event') return { instant: start, text: null };
  const previousStart = parseStoredTime({ value: previous.startsAt });
  if (!previousStart) return { instant: start, text: null };
  if (!sameInstant({ first: start, second: previousStart })) return { instant: start, text: null };
  const previousEnd = usablePreviousEnd({ previous, start });
  if (!previousEnd) return { instant: start, text: null };
  return { instant: previousEnd.instant, text: previousEnd.text };
};

const previousEndText = ({
  parsed,
  previousEnd,
}: {
  parsed: WinterTimeInstant;
  previousEnd: PreviousEndMatch | null;
}): string | null => {
  if (!previousEnd) return null;
  return sameInstant({ first: parsed, second: previousEnd.instant }) ? previousEnd.text : null;
};

const laterInstant = ({ first, second }: SameInstantRequest): WinterTimeInstant =>
  (second.ms >= first.ms ? second : first);

const unchangedEndResolution = ({ window, previous, previousLabel, start }: WindowEndContext): WindowTimeResolution | null => {
  if (!previous) return null;
  if (!previousLabel) return null;
  if (window.type === 'event') return null;
  if (window.ends !== previousLabel.ends) return null;
  if (window.type !== previous.kind) return null;
  const previousEnd = usablePreviousEnd({ previous, start });
  if (!previousEnd) return null;
  return { instant: previousEnd.instant, text: previousEnd.text };
};

const resolveEnd = ({ window, previous, previousLabel, referenceYear, start }: WindowEndContext): WindowTimeResolution => {
  const unchanged = unchangedEndResolution({ window, previous, previousLabel, start });
  if (unchanged) return unchanged;
  if (isEventWithoutEnd({ window })) return eventEndResolution({ previous, start });
  const previousEnd = usablePreviousEnd({ previous, start });
  const parsed = parseWinterFreeTextTime({ value: window.ends, referenceYear });
  if (parsed) {
    return {
      instant: laterInstant({ first: start, second: parsed }),
      text: previousEndText({ parsed, previousEnd }),
    };
  }
  if (previousEnd) return { instant: previousEnd.instant, text: previousEnd.text };
  return { instant: start, text: null };
};

const toStoredWindow = ({ window, previous, previousLabel, referenceYear }: WindowContext): StoredWindow => {
  const start = resolveStart({ window, previous, previousLabel, referenceYear });
  const end = resolveEnd({ window, previous, previousLabel, referenceYear, start: start.instant });
  return {
    id: window.id,
    name: windowName({ name: window.name }),
    kind: window.type,
    startsAt: start.text ?? formatTimeInstant(start.instant),
    endsAt: end.text ?? formatTimeInstant(end.instant),
  };
};

/** Maps legacy free-text windows to stored windows, keeping previous stored times when text is unchanged. */
export const legacyWindowsToStored = ({
  windows,
  previous,
  previousWindows = [],
  referenceYear,
}: LegacyWindowsRequest): StoredWindow[] => {
  const previousById = new Map(previous.map((window) => [window.id, window]));
  const labelsById = new Map(previousWindows.map((window) => [window.id, window]));
  return windows.map((window) => toStoredWindow({
    window,
    previous: previousById.get(window.id),
    previousLabel: labelsById.get(window.id),
    referenceYear,
  }));
};

/** Projects stored windows into the legacy editor shape using the local free-text time overrides. */
export const storedWindowsToLegacy = ({ windows, overrides }: StoredWindowsProjectionRequest): WinterWindow[] => {
  const overridesById = new Map(overrides.map((window) => [window.id, window]));
  return windows.map((window) => {
    const override = overridesById.get(window.id);
    return {
      id: window.id,
      name: window.name,
      type: window.kind,
      starts: override?.starts ?? window.startsAt,
      ends: window.kind === 'event' ? '' : (override?.ends ?? window.endsAt),
    };
  });
};
