/**
 * Pure derivations for the Year in Forecasting recap: sample-size rules, convective-season
 * share, forecaster title, scene availability and focus movement. No React, no I/O.
 */
import type { Coordinate, HazardKey, YearData } from './yearData';

/** Below this many forecasts, no percentage, average or score is shown; counts only. */
export const SMALL_SAMPLE_MIN = 10;
/** The placeholder convective window, March through June (0-based month indexes). */
export const CONVECTIVE_MONTH_INDEXES = [2, 3, 4, 5] as const;
/** A hazard must lead the mix by at least this share to name the title. */
export const TITLE_HAZARD_MIN_SHARE = 40;
/** Most forecasts must fall in the convective window to earn the convective-season tag. */
export const TITLE_SEASON_MIN_SHARE = 50;

export const HAZARD_LABEL: Record<HazardKey, string> = {
  hail: 'Hail',
  wind: 'Wind',
  tornado: 'Tornado',
};

const HAZARD_ORDER: HazardKey[] = ['hail', 'wind', 'tornado'];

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

export const MONTH_SHORT = MONTH_NAMES.map((name) => name.slice(0, 3));

export const isSmallSample = (data: YearData): boolean => data.forecasts < SMALL_SAMPLE_MIN;

/** Rounds a share to a whole percent; null when the sample is too small to show a percentage. */
export const shareOf = (part: number, whole: number, data: YearData): number | null => {
  if (isSmallSample(data) || whole <= 0) return null;
  return Math.round((part / whole) * 100);
};

export const convectiveForecastCount = (data: YearData): number =>
  CONVECTIVE_MONTH_INDEXES.reduce((sum, index) => sum + (data.forecastsByMonth[index] ?? 0), 0);

/** Returns the leading hazard and its share, or null when hazard data is missing. */
export const topHazard = (data: YearData): { key: HazardKey; share: number } | null => {
  if (!data.hazardMix) return null;
  const mix = data.hazardMix;
  const key = [...HAZARD_ORDER].sort((a, b) => mix[b] - mix[a])[0];
  return { key, share: mix[key] };
};

export type ForecasterTitle = {
  /** The title itself. Never claims skill, accuracy or a grade. */
  name: string;
  /** Short descriptor under the title. */
  tag: string;
  /** The rules that picked this title, shown to the user in the scene. */
  rules: string[];
};

const HAZARD_TITLE: Record<HazardKey, string> = {
  hail: 'Hail Watcher',
  wind: 'Wind Reader',
  tornado: 'Tornado Tracker',
};

/**
 * Forecaster title rules, in order:
 * 1. Fewer than 10 forecasts: "Early Sketcher". Nothing else is judged.
 * 2. Hazard: the leading hazard at 40% or more names the title. Otherwise "All-Hazards Forecaster".
 * 3. Timing: half or more of forecasts in March to June gives the convective-season tag.
 * Grades are never used, so a title cannot claim forecast skill.
 */
export const deriveForecasterTitle = (data: YearData): ForecasterTitle => {
  if (isSmallSample(data)) {
    return {
      name: 'Early Sketcher',
      tag: 'Still building your first year',
      rules: [`Fewer than ${SMALL_SAMPLE_MIN} forecasts, so only the sketcher title applies.`],
    };
  }

  const top = topHazard(data);
  const hazardRule =
    top && top.share >= TITLE_HAZARD_MIN_SHARE
      ? `${HAZARD_LABEL[top.key]} led your mix at ${top.share}%, which is ${TITLE_HAZARD_MIN_SHARE}% or more.`
      : `No hazard reached ${TITLE_HAZARD_MIN_SHARE}% of your mix, so the title is not hazard-specific.`;
  const name = top && top.share >= TITLE_HAZARD_MIN_SHARE ? HAZARD_TITLE[top.key] : 'All-Hazards Forecaster';

  const convectiveShare = (convectiveForecastCount(data) / data.forecasts) * 100;
  const seasonal = convectiveShare >= TITLE_SEASON_MIN_SHARE;
  const timingRule = seasonal
    ? `${Math.round(convectiveShare)}% of forecasts fell in March to June, which is ${TITLE_SEASON_MIN_SHARE}% or more.`
    : `Only ${Math.round(convectiveShare)}% of forecasts fell in March to June, under ${TITLE_SEASON_MIN_SHARE}%.`;

  return {
    name,
    tag: seasonal ? 'Convective-season forecaster' : 'Year-round forecaster',
    rules: [hazardRule, timingRule],
  };
};

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/** Great-circle distance in kilometres between two coarse centres. */
export const distanceKm = (a: Coordinate, b: Coordinate): number => {
  const earthRadiusKm = 6371;
  const dLat = toRadians(b.lat - a.lat);
  const dLon = toRadians(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * earthRadiusKm * Math.asin(Math.min(1, Math.sqrt(h)));
};

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;

/** Eight-point compass direction from a to b, or null when they are the same point. */
export const compassFrom = (a: Coordinate, b: Coordinate): string | null => {
  const dLat = b.lat - a.lat;
  const dLonScaled = (b.lon - a.lon) * Math.cos(toRadians((a.lat + b.lat) / 2));
  if (Math.abs(dLat) < 1e-6 && Math.abs(dLonScaled) < 1e-6) return null;
  const bearing = (Math.atan2(dLonScaled, dLat) * 180) / Math.PI;
  const index = Math.round((((bearing % 360) + 360) % 360) / 45) % 8;
  return COMPASS[index];
};

/** Rounds a distance to the nearest 10 km for display, so it never implies precision it lacks. */
export const roundKm = (km: number): number => Math.round(km / 10) * 10;

export type SceneId = 'cover' | 'volume' | 'months' | 'shift' | 'season' | 'hazard' | 'graded' | 'title' | 'share';

/** Which scenes this data supports. A scene without data is dropped, not shown empty. */
export const sceneAvailability = (data: YearData): Record<SceneId, boolean> => {
  const centres = data.focusByMonth.filter((point): point is Coordinate => point !== null).length;
  return {
    cover: true,
    volume: data.forecasts > 0,
    months: data.forecasts > 0,
    shift: centres >= 2,
    season: data.forecasts > 0,
    hazard: data.hazardMix !== null,
    graded: data.gradedCount > 0,
    title: true,
    share: true,
  };
};

/** Distance and direction between the first and the given month's focus centre, if both exist. */
export const focusMovement = (
  data: YearData,
  monthIndex: number
): { km: number; direction: string | null } | null => {
  const start = data.focusByMonth.find((point): point is Coordinate => point !== null);
  const current = data.focusByMonth
    .slice(0, monthIndex + 1)
    .reverse()
    .find((point): point is Coordinate => point !== null);
  if (!start || !current) return null;
  return { km: distanceKm(start, current), direction: compassFrom(start, current) };
};

/** The month whose focus centre sits farthest from the first centre of the year, or null if fewer than two centres exist. */
export const furthestFocus = (data: YearData): { monthIndex: number; km: number; direction: string } | null => {
  const start = data.focusByMonth.find((point): point is Coordinate => point !== null);
  if (!start) return null;
  let best: { monthIndex: number; km: number; direction: string } | null = null;
  data.focusByMonth.forEach((point, monthIndex) => {
    if (!point) return;
    const km = distanceKm(start, point);
    const direction = compassFrom(start, point);
    if (direction && (!best || km > best.km)) best = { monthIndex, km: roundKm(km), direction };
  });
  return best;
};
