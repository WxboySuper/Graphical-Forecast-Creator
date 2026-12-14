/**
 * Year in Forecasting data contract and fixtures.
 *
 * Only the fields GFC records are here: forecast counts, hazard mix, forecasts by month,
 * one coarse centre per month, graded count and the best graded day. Hit counts, report
 * capture, revisions, and region or event names are not recorded, so they are not modelled.
 * Prototype data comes from the fixtures below; real history storage is owned elsewhere.
 */

export type HazardKey = 'hail' | 'wind' | 'tornado';

export type Coordinate = { lat: number; lon: number };

export type BestGradedDay = {
  /** ISO calendar date (YYYY-MM-DD). */
  date: string;
  grade: string;
  hazard: HazardKey;
};

export type YearData = {
  year: number;
  forecasts: number;
  forecastDays: number;
  longestStreakDays: number;
  /** Whole percentages that sum to 100, or null when hazard data is not available. */
  hazardMix: Record<HazardKey, number> | null;
  /** Index 0 is January. */
  forecastsByMonth: number[];
  /** Index 0 is January. Null for a month without forecasts. Coarse centre, never a polygon. */
  focusByMonth: Array<Coordinate | null>;
  gradedCount: number;
  bestGradedDay: BestGradedDay | null;
};

const MONTH_FOCUS_DENSE: Coordinate[] = [
  { lat: 31, lon: -90 },
  { lat: 31.5, lon: -92 },
  { lat: 32, lon: -91 },
  { lat: 34, lon: -95 },
  { lat: 35.5, lon: -97.5 },
  { lat: 40, lon: -99 },
  { lat: 45, lon: -100 },
  { lat: 44, lon: -93 },
  { lat: 41, lon: -90 },
  { lat: 36, lon: -95 },
  { lat: 33, lon: -89 },
  { lat: 32, lon: -88 },
];

/** Dense sample year: the brief's sample numbers, used exactly so prototypes compare fairly. */
export const DENSE_YEAR: YearData = {
  year: 2026,
  forecasts: 48,
  forecastDays: 96,
  longestStreakDays: 6,
  hazardMix: { hail: 42, wind: 31, tornado: 27 },
  forecastsByMonth: [1, 2, 4, 8, 9, 7, 3, 2, 3, 4, 3, 2],
  focusByMonth: MONTH_FOCUS_DENSE,
  gradedCount: 18,
  bestGradedDay: { date: '2026-05-19', grade: 'A-', hazard: 'hail' },
};

/** Sparse sample year (`?data=sparse`): 3 forecasts, no grades, no hazard mix. */
export const SPARSE_YEAR: YearData = {
  year: 2026,
  forecasts: 3,
  forecastDays: 5,
  longestStreakDays: 1,
  hazardMix: null,
  forecastsByMonth: [0, 0, 1, 0, 2, 0, 0, 0, 0, 0, 0, 0],
  focusByMonth: [null, null, MONTH_FOCUS_DENSE[2], null, MONTH_FOCUS_DENSE[4], null, null, null, null, null, null, null],
  gradedCount: 0,
  bestGradedDay: null,
};

export const SAMPLE_YEARS = { dense: DENSE_YEAR, sparse: SPARSE_YEAR } as const;
export type SampleYearKey = keyof typeof SAMPLE_YEARS;
