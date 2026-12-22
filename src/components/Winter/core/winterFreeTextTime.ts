/**
 * Parses free-text Winter times into UTC instants. Common month-day, numeric
 * date, weekday, clock, and full date spellings map to deterministic reference
 * UTC times; unparseable text returns null so callers can keep a previous time
 * or fall back without rejecting what the forecaster typed.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const SECOND_MS = 1000;
const REFERENCE_YEAR = 2026;
const REFERENCE_SUNDAY_MS = Date.UTC(REFERENCE_YEAR, 11, 13);
const WEEKDAYS: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};
const MONTH_DAY = /^(?:(?:sun|mon|tue|wed|thu|fri|sat)[a-z]*\.?,?\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?(?:,?\s*(.*))?$/i;
const NUMERIC_DATE = /^(?:at\s+)?(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}))?(?:,?\s*(.*))?$/i;
const WEEKDAY_TIME = /^(sun|mon|tue|wed|thu|fri|sat)[a-z]*\.?,?\s*(.*)$/i;
const CLOCK_ONLY = /^(?:at\s+)?\d{1,2}(?::\d{2})?(?:\s*(?:am|pm))?\s*$/i;
const CLOCK_PATTERN = /(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?\s*(am|pm)?/i;
const HAS_DIGIT = /\d/;

export interface WinterTimeInstant {
  ms: number;
}

export interface WinterFreeTextTimeRequest {
  value: string;
  referenceYear?: number;
}

export interface WinterStoredTimeRequest {
  value?: string;
}

interface TextInput {
  text: string;
}

interface ClockFields {
  hours: number;
  minutes: number;
  seconds: number;
}

interface HourConversion {
  hour: number;
  meridiem?: string;
}

interface CalendarFields {
  year: number;
  month: number;
  day: number;
  clock: ClockFields;
}

interface CalendarFieldSpec {
  pattern: RegExp;
  month: number;
  day: number;
  year: number;
  clock: number;
  monthOffset: number;
  monthKind: 'name' | 'number';
}

interface DayOffset {
  days: number;
  clock: ClockFields;
}

interface InstantPair {
  first: WinterTimeInstant;
  second: WinterTimeInstant;
}

const EMPTY_CLOCK: ClockFields = { hours: 0, minutes: 0, seconds: 0 };
const MONTH_DAY_SPEC: CalendarFieldSpec = { pattern: MONTH_DAY, month: 1, day: 2, year: 3, clock: 4, monthOffset: 0, monthKind: 'name' };
const NUMERIC_DATE_SPEC: CalendarFieldSpec = { pattern: NUMERIC_DATE, month: 1, day: 2, year: 3, clock: 4, monthOffset: -1, monthKind: 'number' };

export const WINTER_FALLBACK_INSTANT: WinterTimeInstant = { ms: REFERENCE_SUNDAY_MS };

const clockFromMatch = (match: RegExpMatchArray): ClockFields => ({
  hours: Number(match[1]),
  minutes: Number(match[2] ?? 0),
  seconds: Number(match[3] ?? 0),
});

const to24Hour = ({ hour, meridiem }: HourConversion): number | null => {
  if (!meridiem) return hour <= 23 ? hour : null;
  if (hour < 1) return null;
  if (hour > 12) return null;
  if (meridiem === 'am') return hour === 12 ? 0 : hour;
  return hour === 12 ? 12 : hour + 12;
};

const isValidClock = (clock: ClockFields): boolean => {
  if (clock.hours > 23) return false;
  if (clock.minutes > 59) return false;
  return clock.seconds <= 59;
};

const parseClock = ({ text }: TextInput): ClockFields | null => {
  const match = text.match(CLOCK_PATTERN);
  if (!match) return HAS_DIGIT.test(text) ? null : EMPTY_CLOCK;
  const fields = clockFromMatch(match);
  const hour = to24Hour({ hour: fields.hours, meridiem: match[4]?.toLowerCase() });
  if (hour === null) return null;
  const clock: ClockFields = { hours: hour, minutes: fields.minutes, seconds: fields.seconds };
  return isValidClock(clock) ? clock : null;
};

const instantFromOffset = ({ days, clock }: DayOffset): WinterTimeInstant => ({
  ms: REFERENCE_SUNDAY_MS + days * DAY_MS + clock.hours * HOUR_MS + clock.minutes * MINUTE_MS + clock.seconds * SECOND_MS,
});

const buildCalendarInstant = (fields: CalendarFields): WinterTimeInstant | null => {
  if (fields.day < 1) return null;
  if (fields.day > 31) return null;
  const ms = Date.UTC(fields.year, fields.month, fields.day, fields.clock.hours, fields.clock.minutes, fields.clock.seconds);
  const parsed = new Date(ms);
  if (parsed.getUTCMonth() !== fields.month) return null;
  if (parsed.getUTCDate() !== fields.day) return null;
  return { ms };
};

const referenceYearOf = ({ referenceYear }: WinterFreeTextTimeRequest): number => referenceYear ?? REFERENCE_YEAR;

const parseCalendarDate = (
  request: WinterFreeTextTimeRequest,
  spec: CalendarFieldSpec,
): WinterTimeInstant | null => {
  const match = request.value.match(spec.pattern);
  if (!match) return null;
  const clock = parseClock({ text: match[spec.clock] ?? '' });
  if (!clock) return null;
  const month = spec.monthKind === 'name'
    ? MONTHS[match[spec.month].slice(0, 3).toLowerCase()]
    : Number(match[spec.month]) + spec.monthOffset;
  const fields: CalendarFields = {
    year: Number(match[spec.year] ?? referenceYearOf(request)),
    month,
    day: Number(match[spec.day]),
    clock,
  };
  return buildCalendarInstant(fields);
};

const parseWeekday = ({ value }: WinterFreeTextTimeRequest): WinterTimeInstant | null => {
  const match = value.match(WEEKDAY_TIME);
  if (!match) return null;
  const clock = parseClock({ text: match[2] });
  if (!clock) return null;
  return instantFromOffset({ days: WEEKDAYS[match[1].toLowerCase()], clock });
};

const parseClockOnly = ({ value }: WinterFreeTextTimeRequest): WinterTimeInstant | null => {
  if (!CLOCK_ONLY.test(value)) return null;
  const clock = parseClock({ text: value });
  if (!clock) return null;
  return instantFromOffset({ days: 0, clock });
};

/** Parses a free-text Winter time into a UTC instant, or null when it has no usable date or time. */
export const parseWinterFreeTextTime = (request: WinterFreeTextTimeRequest): WinterTimeInstant | null => {
  const value = request.value.trim();
  if (!value) return null;
  const trimmed = { ...request, value };
  const structured = parseCalendarDate(trimmed, MONTH_DAY_SPEC)
    ?? parseCalendarDate(trimmed, NUMERIC_DATE_SPEC)
    ?? parseWeekday({ value })
    ?? parseClockOnly({ value });
  if (structured) return structured;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? { ms } : null;
};

/** A clock written with digits: 7 PM, 7:00 AM, or 19:00. Word times such as noon carry none. */
const NUMERIC_CLOCK = /\b\d{1,2}(:\d{2})?\s*(am|pm)\b|\b\d{1,2}:\d{2}\b/i;
/** True when a text carries a numeric clock, so its time is not a word time such as noon. */
const isJudgeableText = (text: string): boolean => HAS_DIGIT.test(text) && NUMERIC_CLOCK.test(text);
const WEEKDAY = /\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/i;
const isCalendarDated = (text: string): boolean =>
  parseCalendarDate({ value: text }, MONTH_DAY_SPEC) !== null
  || parseCalendarDate({ value: text }, NUMERIC_DATE_SPEC) !== null;

/** Weekday of a text such as "Fri 7 PM", as its first three lowercase letters, or null. */
const weekdayOf = (text: string): string | null => {
  const match = text.match(WEEKDAY);
  return match ? match[1].toLowerCase() : null;
};

/** Time of day in milliseconds, for instants built on the midnight UTC reference day. */
const clockMsOf = (ms: number): number => ((ms % DAY_MS) + DAY_MS) % DAY_MS;

/** A dated end is reversed only when it falls at most this far before its start. */
const MAX_DATED_REVERSAL_MS = 60 * DAY_MS;
const isDatedReversed = (start: WinterTimeInstant, end: WinterTimeInstant): boolean => {
  const delta = end.ms - start.ms;
  return delta < 0 && delta >= -MAX_DATED_REVERSAL_MS;
};

const isSameWeekdayReversed = (startText: string, endText: string, start: WinterTimeInstant, end: WinterTimeInstant): boolean => {
  const startDay = weekdayOf(startText);
  if (startDay === null || startDay !== weekdayOf(endText)) return false;
  return clockMsOf(end.ms) < clockMsOf(start.ms);
};

/**
 * Conservative check for a window whose end is unambiguously before its start. Only two cases are
 * judged, and everything else is allowed:
 * - both texts carry a calendar date: the end is at most sixty days before the start (signed
 *   difference between -60 days and 0). Any other dated pair, including a year wrap such as 12/30 to
 *   1/2 or a window months long such as Oct 15 to Apr 20, is allowed;
 * - neither text carries a date, both name the same weekday, and the end clock is earlier than the
 *   start clock on that day.
 * Different weekdays, a dated text paired with a weekday text, clock-only times, and word times such
 * as "evening" are never judged. Leading and trailing spaces are ignored.
 */
export const isReversedWinterRange = ({ starts, ends }: { starts: string; ends: string }): boolean => {
  const startText = starts.trim();
  const endText = ends.trim();
  if (!isJudgeableText(startText) || !isJudgeableText(endText)) return false;
  const startDated = isCalendarDated(startText);
  if (startDated !== isCalendarDated(endText)) return false;
  const start = parseWinterFreeTextTime({ value: startText });
  const end = parseWinterFreeTextTime({ value: endText });
  if (start === null || end === null) return false;
  return startDated ? isDatedReversed(start, end) : isSameWeekdayReversed(startText, endText, start, end);
};

/** Parses a stored ISO time string into a UTC instant, or null when it is missing or invalid. */
export const parseStoredTime = ({ value }: WinterStoredTimeRequest): WinterTimeInstant | null => {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? { ms } : null;
};

/** True when both instants point at the same UTC millisecond. */
export const sameInstant = ({ first, second }: InstantPair): boolean => first.ms === second.ms;

/** Formats a UTC instant as an ISO date-time string. */
export const formatTimeInstant = (instant: WinterTimeInstant): string => new Date(instant.ms).toISOString();
