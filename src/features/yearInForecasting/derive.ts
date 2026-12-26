/**
 * Pure derivations over the Year in Forecasting fixture.
 *
 * Only sums, maxima, and distances between recorded values live here. There are no averages,
 * hit rates, or skill scores, because the allowed data cannot support them. Scenes drop
 * themselves when the input they need is missing rather than filling gaps with zero.
 */
import type { HazardKey, LonLat, MonthlyFocus, YearInForecastingData } from './fixtures';

export interface FocusStop {
  month: number;
  count: number;
  lat: number;
  lon: number;
}

export interface FocusSpan {
  latSpan: number;
  lonSpan: number;
  north: FocusStop;
  south: FocusStop;
  west: FocusStop;
  east: FocusStop;
}

export interface ShiftSummary {
  from: FocusStop;
  to: FocusStop;
  miles: number;
  km: number;
  dLat: number;
  dLon: number;
  closingMiles: number;
  closingTo: FocusStop;
}

export interface HazardSlice {
  key: HazardKey;
  share: number;
}

export interface MonthCount {
  month: number;
  count: number;
}

export interface ConvectiveWindow {
  months: MonthCount[];
  total: number;
  sharePercent: number;
  peak: MonthCount | null;
}

export interface PeakMonthSummary {
  peak: MonthCount;
  /** Every month tied for the highest count, in calendar order. */
  leaders: MonthCount[];
  runnerUp: MonthCount | null;
  quietMonths: number;
  activeMonths: number;
}

/** The convective season: April through July. */
export const CONVECTIVE_WINDOW_MONTHS = [3, 4, 5, 6] as const;

export const HAZARD_ORDER: readonly HazardKey[] = ['hail', 'wind', 'tornado'];

const EARTH_RADIUS_MILES = 3958.7613;
const KM_PER_MILE = 1.609344;

/** Rounds to one decimal place. */
const round1 = (value: number): number => Number(value.toFixed(1));

/** Great-circle distance in statute miles between two coarse centres. */
export const distanceMiles = (from: LonLat, to: LonLat): number => {
  /** Converts degrees to radians. */
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(to.lat - from.lat);
  const dLon = toRad(to.lon - from.lon);
  const fromLat = toRad(from.lat);
  const toLat = toRad(to.lat);
  const haversine =
    Math.sin(dLat / 2) ** 2 + Math.cos(fromLat) * Math.cos(toLat) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.min(1, Math.sqrt(haversine)));
};

/** Months that actually recorded a coarse focus centre, in calendar order. */
export const getFocusStops = (data: YearInForecastingData): FocusStop[] =>
  data.months
    .filter((month): month is MonthlyFocus & { focusCentre: LonLat } => month.focusCentre !== null)
    .map((month) => ({
      month: month.month,
      count: month.forecasts,
      lat: month.focusCentre.lat,
      lon: month.focusCentre.lon,
    }));

/** Latitude and longitude range covered by the monthly focus centres. Null below two stops. */
export const getFocusSpan = (stops: ReadonlyArray<FocusStop>): FocusSpan | null => {
  if (stops.length < 2) return null;
  const byLat = [...stops].sort((a, b) => a.lat - b.lat);
  const byLon = [...stops].sort((a, b) => a.lon - b.lon);
  const south = byLat[0];
  const north = byLat[byLat.length - 1];
  const west = byLon[0];
  const east = byLon[byLon.length - 1];
  return {
    latSpan: round1(north.lat - south.lat),
    lonSpan: round1(east.lon - west.lon),
    north,
    south,
    west,
    east,
  };
};

/** Moves shorter than this are noise between coarse centres, not a shift worth narrating. */
const STEADY_FOCUS_MILES = 25;

/** True when no monthly centre ever got meaningfully far from where the year began. */
export const isSteadyFocus = (shift: ShiftSummary | null): boolean =>
  shift !== null && shift.miles < STEADY_FOCUS_MILES;

/** True when the last centre landed meaningfully closer to the start than the farthest one did. */
export const cameBack = (shift: ShiftSummary): boolean => shift.miles - shift.closingMiles >= STEADY_FOCUS_MILES;

/**
 * The year's biggest move between monthly focus centres: the first stop with a centre, and
 * whichever later stop sits farthest from it. Also measures how close the last centre landed
 * to where the year began.
 */
export const getShiftSummary = (stops: ReadonlyArray<FocusStop>): ShiftSummary | null => {
  if (stops.length < 2) return null;
  const from = stops[0];
  let to = stops[1];
  let farthest = distanceMiles(from, to);
  for (const stop of stops.slice(2)) {
    const candidate = distanceMiles(from, stop);
    if (candidate > farthest) {
      farthest = candidate;
      to = stop;
    }
  }
  const closingTo = stops[stops.length - 1];
  return {
    from,
    to,
    miles: Math.round(farthest),
    km: Math.round(farthest * KM_PER_MILE),
    dLat: round1(to.lat - from.lat),
    dLon: round1(to.lon - from.lon),
    closingMiles: Math.round(distanceMiles(from, closingTo)),
    closingTo,
  };
};

/** Hazard mix sorted from largest share to smallest. Null when no hazard mix was recorded. */
export const getHazardSlices = (data: YearInForecastingData): HazardSlice[] | null => {
  if (!data.hazardMix) return null;
  return HAZARD_ORDER.map((key) => ({ key, share: data.hazardMix?.[key] ?? 0 })).sort(
    (a, b) => b.share - a.share,
  );
};

/** Busiest month, the runner-up, and how many months stayed empty. Null when the year has no forecasts. */
export const getPeakMonth = (data: YearInForecastingData): PeakMonthSummary | null => {
  const counts = data.months.map((month) => ({ month: month.month, count: month.forecasts }));
  if (counts.every((entry) => entry.count === 0)) return null;
  const sorted = [...counts].sort((a, b) => b.count - a.count || a.month - b.month);
  const peak = sorted[0];
  const runnerUp = sorted.find((entry) => entry.month !== peak.month && entry.count > 0) ?? null;
  return {
    peak,
    leaders: sorted.filter((entry) => entry.count === peak.count),
    runnerUp,
    quietMonths: counts.filter((entry) => entry.count === 0).length,
    activeMonths: counts.filter((entry) => entry.count > 0).length,
  };
};

/** Forecast counts for the April to July window, plus their share of the year. */
export const getConvectiveWindow = (data: YearInForecastingData): ConvectiveWindow => {
  const months = CONVECTIVE_WINDOW_MONTHS.map((month) => ({
    month,
    count: data.months.find((entry) => entry.month === month)?.forecasts ?? 0,
  }));
  const total = months.reduce((sum, entry) => sum + entry.count, 0);
  const peak = months.reduce<MonthCount | null>(
    (best, entry) => (entry.count > 0 && (!best || entry.count > best.count) ? entry : best),
    null,
  );
  return {
    months,
    total,
    sharePercent: data.forecastCount > 0 ? Math.round((total / data.forecastCount) * 100) : 0,
    peak,
  };
};

/** Number of months with at least one forecast. */
export const getActiveMonthCount = (data: YearInForecastingData): number =>
  data.months.filter((month) => month.forecasts > 0).length;
