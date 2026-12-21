/**
 * Maps free-text Winter window and timeline times to the stored ISO fields.
 * The editor keeps the exact text as a local override, so anything the
 * forecaster types still displays unchanged. Common date and time spellings
 * map to recent/reference UTC times; unparseable text uses a fixed reference
 * time and never blocks saving or adds validation.
 */
import type {
  WinterTimeWindow as StoredWindow,
  WinterTimelineEntry as StoredTimelineEntry,
} from '../../../types/winter';
import type { WinterTimelineEntry, WinterWindow } from './winterTypes';

const DAY_MS = 24 * 60 * 60 * 1000;
const REFERENCE_SUNDAY_MS = Date.UTC(2026, 11, 13);
const FALLBACK_TIME_MS = REFERENCE_SUNDAY_MS;
const WEEKDAYS: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};
const MONTH_DAY = /^(?:(?:sun|mon|tue|wed|thu|fri|sat)[a-z]*\.?,?\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?(?:,?\s*(.*))?$/i;
const WEEKDAY_TIME = /^(sun|mon|tue|wed|thu|fri|sat)[a-z]*\.?,?\s*(.*)$/i;
const CLOCK_ONLY = /^(?:at\s+)?\d{1,2}(?::\d{2})?(?:\s*(?:am|pm))?\s*$/i;

interface Clock {
  hours: number;
  minutes: number;
  seconds: number;
}

const parseClock = (text: string): Clock | null => {
  const match = text.match(/(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?\s*(am|pm)?/i);
  if (!match) return /\d/.test(text) ? null : { hours: 0, minutes: 0, seconds: 0 };
  let hours = Number(match[1]);
  const minutes = match[2] ? Number(match[2]) : 0;
  const seconds = match[3] ? Number(match[3]) : 0;
  const meridiem = match[4]?.toLowerCase();
  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    if (meridiem === 'pm' && hours !== 12) hours += 12;
    if (meridiem === 'am' && hours === 12) hours = 0;
  }
  return hours <= 23 && minutes <= 59 && seconds <= 59 ? { hours, minutes, seconds } : null;
};

const parseMonthDay = (value: string, referenceYear: number): number | null => {
  const match = value.match(MONTH_DAY);
  if (!match) return null;
  const month = MONTHS[match[2].slice(0, 3).toLowerCase()];
  const day = Number(match[3]);
  const year = match[4] ? Number(match[4]) : referenceYear;
  const clock = parseClock(match[5] ?? '');
  if (day < 1 || day > 31 || !clock) return null;
  const time = Date.UTC(year, month, day, clock.hours, clock.minutes, clock.seconds);
  const parsed = new Date(time);
  return parsed.getUTCMonth() === month && parsed.getUTCDate() === day ? time : null;
};

const parseWeekday = (value: string): number | null => {
  const match = value.match(WEEKDAY_TIME);
  if (!match) return null;
  const clock = parseClock(match[2]);
  if (!clock) return null;
  return REFERENCE_SUNDAY_MS + WEEKDAYS[match[1].toLowerCase()] * DAY_MS
    + clock.hours * 3600000 + clock.minutes * 60000 + clock.seconds * 1000;
};

const parseClockOnly = (value: string): number | null => {
  if (!CLOCK_ONLY.test(value)) return null;
  const clock = parseClock(value);
  if (!clock) return null;
  return REFERENCE_SUNDAY_MS + clock.hours * 3600000 + clock.minutes * 60000 + clock.seconds * 1000;
};

/** Parses a free-text Winter time into UTC milliseconds, or null when it has no date or time. */
export const parseWinterFreeTextTime = (raw: string, referenceYear = new Date().getFullYear()): number | null => {
  const value = raw.trim();
  if (!value) return null;
  const structured = parseMonthDay(value, referenceYear) ?? parseWeekday(value) ?? parseClockOnly(value);
  if (structured !== null) return structured;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const isoFromMs = (time: number): string => new Date(time).toISOString();

const validPreviousTime = (value: string | undefined): number | null => {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const resolveStartMs = (window: WinterWindow, previous: StoredWindow | undefined, referenceYear: number): number => {
  if (previous && window.starts === previous.startsAt) return validPreviousTime(previous.startsAt) ?? FALLBACK_TIME_MS;
  const parsed = parseWinterFreeTextTime(window.starts, referenceYear);
  if (parsed !== null) return parsed;
  return validPreviousTime(previous?.startsAt) ?? FALLBACK_TIME_MS;
};

const resolveEndMs = (
  window: WinterWindow,
  previous: StoredWindow | undefined,
  startMs: number,
  referenceYear: number,
): number => {
  if (window.type === 'event' && window.ends.trim() === '') {
    return Math.max(startMs, validPreviousTime(previous?.kind === 'event' ? previous.endsAt : undefined) ?? startMs);
  }
  if (previous && window.ends === previous.endsAt && previous.kind === window.type) {
    return Math.max(startMs, validPreviousTime(previous.endsAt) ?? startMs);
  }
  const parsed = parseWinterFreeTextTime(window.ends, referenceYear);
  const fallback = validPreviousTime(previous?.endsAt) ?? startMs;
  return Math.max(startMs, parsed ?? fallback);
};

const windowName = (name: string): string => (name.trim() ? name.slice(0, 200) : 'Untitled window');

/** Maps legacy free-text windows to stored windows, keeping previous stored times when text is unchanged. */
export const legacyWindowsToStored = (
  windows: WinterWindow[],
  previous: StoredWindow[],
  referenceYear = new Date().getFullYear(),
): StoredWindow[] => {
  const previousById = new Map(previous.map((window) => [window.id, window]));
  return windows.map((window) => {
    const storedPrevious = previousById.get(window.id);
    const startMs = resolveStartMs(window, storedPrevious, referenceYear);
    const endMs = resolveEndMs(window, storedPrevious, startMs, referenceYear);
    const sameStart = storedPrevious !== undefined && window.starts === storedPrevious.startsAt
      && validPreviousTime(storedPrevious.startsAt) !== null;
    const previousEndUsable = storedPrevious !== undefined && validPreviousTime(storedPrevious.endsAt) !== null
      && Date.parse(storedPrevious.endsAt) >= startMs;
    const sameEndText = previousEndUsable && window.ends === storedPrevious.endsAt && storedPrevious.kind === window.type;
    const sameEventEnd = previousEndUsable && window.type === 'event' && window.ends.trim() === ''
      && storedPrevious.kind === 'event';
    return {
      id: window.id,
      name: windowName(window.name),
      kind: window.type,
      startsAt: sameStart ? storedPrevious.startsAt : isoFromMs(startMs),
      endsAt: sameEndText || sameEventEnd ? storedPrevious.endsAt : isoFromMs(endMs),
    };
  });
};

/** Projects stored windows into the legacy editor shape using the local free-text time overrides. */
export const storedWindowsToLegacy = (windows: StoredWindow[], overrides: WinterWindow[]): WinterWindow[] => {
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

const resolveTimelineAt = (entry: WinterTimelineEntry, previous: StoredTimelineEntry | undefined): string => {
  if (previous && entry.time === previous.at) return previous.at;
  const parsed = parseWinterFreeTextTime(entry.time);
  if (parsed !== null) return isoFromMs(parsed);
  return validPreviousTime(previous?.at) !== null ? previous!.at : isoFromMs(FALLBACK_TIME_MS);
};

const timelineWindowId = (value: string | null): string | null => {
  if (!value || !value.trim()) return null;
  return value.slice(0, 128);
};

const timelineTitle = (title: string): string => (title.trim() ? title.slice(0, 200) : 'Untitled entry');

/** Maps legacy timeline entries to stored entries, preserving previous stored times when text is unchanged. */
export const legacyTimelineToStored = (
  entries: WinterTimelineEntry[],
  previous: StoredTimelineEntry[],
): StoredTimelineEntry[] => {
  const previousById = new Map(previous.map((entry) => [entry.id, entry]));
  return entries.map((entry) => {
    const storedPrevious = previousById.get(entry.id);
    const detail = entry.note.slice(0, 1000);
    return {
      id: entry.id,
      windowId: timelineWindowId(entry.windowId),
      at: resolveTimelineAt(entry, storedPrevious),
      title: timelineTitle(entry.title),
      ...(detail ? { detail } : {}),
    };
  });
};

/** Projects stored timeline entries into the legacy editor shape using local free-text time overrides. */
export const storedTimelineToLegacy = (
  entries: StoredTimelineEntry[],
  overrides: WinterTimelineEntry[],
): WinterTimelineEntry[] => {
  const overridesById = new Map(overrides.map((entry) => [entry.id, entry]));
  return entries.map((entry) => ({
    id: entry.id,
    time: overridesById.get(entry.id)?.time ?? entry.at,
    title: entry.title,
    note: entry.detail ?? '',
    windowId: entry.windowId,
  }));
};
