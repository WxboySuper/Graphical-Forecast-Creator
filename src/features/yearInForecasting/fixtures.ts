/**
 * Fixture data for the Year in Forecasting recap.
 *
 * These are the shared sample values from issue #1858 so every review pass compares fairly.
 * Real history storage lands behind our data-source seam; this module is the only data source
 * for now.
 * Everything in the fixture is a recorded fact GFC can actually know: counts, coarse monthly
 * focus centres, hazard shares, the graded count, and the one best graded day.
 */

export type HazardKey = 'hail' | 'wind' | 'tornado';

export type DataSetId = 'dense' | 'sparse';

export interface LonLat {
  lat: number;
  lon: number;
}

export interface MonthlyFocus {
  /** Zero-based month index: 0 = January, 11 = December. */
  month: number;
  forecasts: number;
  /** Coarse centre of that month's forecast areas. Absent when the month has no forecasts. */
  focusCentre: LonLat | null;
}

export interface BestGradedDay {
  /** Zero-based month index: 4 = May. */
  month: number;
  day: number;
  grade: string;
  hazard: HazardKey;
}

export interface YearInForecastingData {
  year: number;
  forecastCount: number;
  forecastDays: number;
  longestStreakDays: number;
  /** Share of the year's hazard work per hazard, as whole percentages. Null until recorded. */
  hazardMix: Record<HazardKey, number> | null;
  gradedForecasts: number;
  bestGradedDay: BestGradedDay | null;
  months: MonthlyFocus[];
}

const MONTHLY_FORECASTS_DENSE = [1, 2, 4, 8, 9, 7, 3, 2, 3, 4, 3, 2];

// Monthly focus centre (lat, lon) for Jan..Dec, exactly as supplied in the brief.
const MONTHLY_FOCUS_DENSE: ReadonlyArray<LonLat> = [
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

/** Builds monthly focus entries from counts and optional centres. */
const buildMonths = (
  counts: ReadonlyArray<number>,
  centres: ReadonlyArray<LonLat | null> | null,
): MonthlyFocus[] =>
  counts.map((forecasts, month) => ({
    month,
    forecasts,
    focusCentre: centres && forecasts > 0 ? centres[month] : null,
  }));

const DENSE: YearInForecastingData = {
  year: 2026,
  forecastCount: 48,
  forecastDays: 96,
  longestStreakDays: 6,
  hazardMix: { hail: 42, wind: 31, tornado: 27 },
  gradedForecasts: 18,
  bestGradedDay: { month: 4, day: 19, grade: 'A-', hazard: 'hail' },
  months: buildMonths(MONTHLY_FORECASTS_DENSE, MONTHLY_FOCUS_DENSE),
};

// Sparse: 3 forecasts (1 in March, 2 in May), 5 forecast days, streak 1, 0 graded.
// No hazard mix, no focus centres, and no best graded day are recorded, so those stay empty.
const SPARSE: YearInForecastingData = {
  year: 2026,
  forecastCount: 3,
  forecastDays: 5,
  longestStreakDays: 1,
  hazardMix: null,
  gradedForecasts: 0,
  bestGradedDay: null,
  months: buildMonths([0, 0, 1, 0, 2, 0, 0, 0, 0, 0, 0, 0], null),
};

export const YEAR_IN_FORECASTING_FIXTURES: Record<DataSetId, YearInForecastingData> = {
  dense: DENSE,
  sparse: SPARSE,
};

/** Reads `?data=sparse`; anything else falls back to the dense sample. */
export const resolveDataSetId = (value: string | null | undefined): DataSetId =>
  value === 'sparse' ? 'sparse' : 'dense';
