/** Display formatters shared by scene copy, chips, and the share card. Each takes a value object. */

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

export interface PluralOptions {
  count: number;
  singular: string;
  pluralForm?: string;
}

/** `1 forecast`, `3 forecasts`. */
export const plural = ({ count, singular, pluralForm }: PluralOptions): string =>
  `${count} ${count === 1 ? singular : (pluralForm ?? `${singular}s`)}`;

/** Rounds to the nearest ten and adds thousands separators: 1108 -> `1,110`, 0 -> `0`. */
export const formatMiles = ({ miles }: { miles: number }): string =>
  (Math.round(miles / 10) * 10).toLocaleString('en-US');

/** Trims trailing `.0` so 45 stays `45` and 35.5 stays `35.5`. */
export const trimNumber = ({ value, digits = 1 }: { value: number; digits?: number }): string =>
  String(Number(value.toFixed(digits)));

/** `14°`, `12.5°`. */
export const formatDegrees = ({ value }: { value: number }): string =>
  `${trimNumber({ value })}°`;

/** `31°N`, `35.5°N`. Keeps a single decimal only when the value has one. */
export const formatLat = ({ lat }: { lat: number }): string =>
  `${trimNumber({ value: Math.abs(lat) })}°${lat >= 0 ? 'N' : 'S'}`;

/** `90°W`, `97.5°W`. */
export const formatLon = ({ lon }: { lon: number }): string =>
  `${trimNumber({ value: Math.abs(lon) })}°${lon >= 0 ? 'E' : 'W'}`;

/** Upper-cases the first character of a non-empty string. */
export const capitalize = ({ value }: { value: string }): string =>
  value.length === 0 ? value : `${value[0].toUpperCase()}${value.slice(1)}`;

/** `a, b and c`; `a and b`; `a`. */
export const joinWithAnd = (parts: ReadonlyArray<string>): string => {
  if (parts.length <= 1) return parts[0] ?? '';
  const head = parts.slice(0, -1).join(', ');
  return parts.length === 2 ? `${parts[0]} and ${parts[1]}` : `${head} and ${parts[parts.length - 1]}`;
};

/** Longer ties are counted instead of listing every month. */
export const MAX_NAMED_MONTHS = 3;

/** "March and May", or "5 months" for a long tie. */
export const nameMonths = ({ months }: { months: ReadonlyArray<{ month: number }> }): string =>
  months.length > MAX_NAMED_MONTHS
    ? `${months.length} months`
    : joinWithAnd(months.map((entry) => MONTH_NAMES[entry.month]));
