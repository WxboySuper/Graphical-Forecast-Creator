/**
 * Maps free-text Winter timeline entries to stored entries and projects
 * stored entries back using the editor's exact free-text time overrides.
 */
import type { WinterTimelineEntry as StoredTimelineEntry } from '../../../types/winter';
import {
  formatTimeInstant,
  parseStoredTime,
  parseWinterFreeTextTime,
  sameInstant,
  WINTER_FALLBACK_INSTANT,
} from './winterFreeTextTime';
import type { WinterTimelineEntry } from './winterTypes';

export interface LegacyTimelineRequest {
  entries: WinterTimelineEntry[];
  previous: StoredTimelineEntry[];
  referenceYear?: number;
}

export interface StoredTimelineProjectionRequest {
  entries: StoredTimelineEntry[];
  overrides: WinterTimelineEntry[];
}

interface TimelineContext {
  entry: WinterTimelineEntry;
  previous?: StoredTimelineEntry;
  referenceYear?: number;
}

interface TimelineWindowRequest {
  value: string | null;
}

interface TimelineTitleRequest {
  title: string;
}

interface TimelineTimeResolution {
  text: string;
}

const previousTimelineText = ({
  parsed,
  previous,
}: {
  parsed: ReturnType<typeof parseWinterFreeTextTime>;
  previous?: StoredTimelineEntry;
}): string | null => {
  if (!parsed) return null;
  if (!previous) return null;
  const stored = parseStoredTime({ value: previous.at });
  if (!stored) return null;
  return sameInstant({ first: parsed, second: stored }) ? previous.at : null;
};

const resolveTimelineAt = ({ entry, previous, referenceYear }: TimelineContext): TimelineTimeResolution => {
  const parsed = parseWinterFreeTextTime({ value: entry.time, referenceYear });
  if (parsed) {
    const preserved = previousTimelineText({ parsed, previous });
    return { text: preserved ?? formatTimeInstant(parsed) };
  }
  if (previous) {
    const stored = parseStoredTime({ value: previous.at });
    if (stored) return { text: previous.at };
  }
  return { text: formatTimeInstant(WINTER_FALLBACK_INSTANT) };
};

const timelineWindowId = ({ value }: TimelineWindowRequest): string | null => {
  if (!value) return null;
  if (!value.trim()) return null;
  return value.slice(0, 128);
};

const timelineTitle = ({ title }: TimelineTitleRequest): string => (title.trim() ? title.slice(0, 200) : 'Untitled entry');

const toStoredTimelineEntry = ({ entry, previous, referenceYear }: TimelineContext): StoredTimelineEntry => {
  const detail = entry.note.slice(0, 1000);
  return {
    id: entry.id,
    windowId: timelineWindowId({ value: entry.windowId }),
    at: resolveTimelineAt({ entry, previous, referenceYear }).text,
    title: timelineTitle({ title: entry.title }),
    ...(detail ? { detail } : {}),
  };
};

/** Maps legacy timeline entries to stored entries, preserving previous stored times when text is unchanged. */
export const legacyTimelineToStored = ({
  entries,
  previous,
  referenceYear,
}: LegacyTimelineRequest): StoredTimelineEntry[] => {
  const previousById = new Map(previous.map((entry) => [entry.id, entry]));
  return entries.map((entry) => toStoredTimelineEntry({ entry, previous: previousById.get(entry.id), referenceYear }));
};

/** Projects stored timeline entries into the legacy editor shape using local free-text time overrides. */
export const storedTimelineToLegacy = ({
  entries,
  overrides,
}: StoredTimelineProjectionRequest): WinterTimelineEntry[] => {
  const overridesById = new Map(overrides.map((entry) => [entry.id, entry]));
  return entries.map((entry) => ({
    id: entry.id,
    time: overridesById.get(entry.id)?.time ?? entry.at,
    title: entry.title,
    note: entry.detail ?? '',
    windowId: entry.windowId,
  }));
};
