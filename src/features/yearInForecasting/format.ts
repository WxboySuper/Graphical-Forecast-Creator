/** Small display formatters shared by scene copy, chips, and the share card. */

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export const monthName = (month: number): string => MONTH_NAMES[((month % 12) + 12) % 12];
export const monthShort = (month: number): string => MONTH_SHORT[((month % 12) + 12) % 12];

/** `1 forecast`, `3 forecasts`. */
export const plural = (count: number, singular: string, pluralForm = `${singular}s`): string =>
  `${count} ${count === 1 ? singular : pluralForm}`;

/** `1 day`, `6 days`. */
export const daysLabel = (count: number): string => plural(count, 'day');

/** Rounds to the nearest ten and adds thousands separators: 1108 -> `1,110`. */
export const formatMiles = (miles: number): string =>
  Math.max(10, Math.round(miles / 10) * 10).toLocaleString('en-US');

/** `31°N`, `97.5°N`. Keeps a single decimal only when the fixture has one. */
export const formatLat = (lat: number): string => `${trimNumber(Math.abs(lat))}°${lat >= 0 ? 'N' : 'S'}`;

/** `90°W`, `97.5°W`. */
export const formatLon = (lon: number): string => `${trimNumber(Math.abs(lon))}°${lon >= 0 ? 'E' : 'W'}`;

/** Trims trailing `.0` so 45 stays `45` and 35.5 stays `35.5`. */
export const trimNumber = (value: number, digits = 1): string => {
  const rounded = Number(value.toFixed(digits));
  return String(rounded);
};

/** `14°`, `12.5°`. */
export const formatDegrees = (value: number): string => `${trimNumber(value)}°`;

export const capitalize = (value: string): string =>
  value.length === 0 ? value : `${value[0].toUpperCase()}${value.slice(1)}`;

/** `a, b and c`; `a and b`; `a`. */
export const joinWithAnd = (parts: ReadonlyArray<string>): string => {
  if (parts.length <= 1) return parts[0] ?? '';
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
};

/** `a, b, c and d` with an Oxford comma, for the longer discussion sentences. */
export const joinWithOxfordAnd = (parts: ReadonlyArray<string>): string => {
  if (parts.length <= 2) return joinWithAnd(parts);
  return `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`;
};
