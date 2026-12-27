/**
 * Fixture data for the Year in Forecasting recap.
 *
 * Invented review data only. Production reads account history through useYearRecapData.
 * Everything in the fixture is a recorded fact GFC can actually know: counts, coarse monthly
 * focus centres, hazard shares, the graded count, and the one best graded day.
 */

export type { HazardKey, LonLat, MonthlyFocus, BestGradedDay, YearInForecastingData } from './data/buildYearData';
import type { LonLat, MonthlyFocus, YearInForecastingData } from './data/buildYearData';
export type DataSetId = 'dense' | 'sparse';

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

// Entirely invented review records. Dates, monthly counts and streak agree.
const DENSE_DATES = MONTHLY_FORECASTS_DENSE.flatMap((count, month) => Array.from({ length: count }, (_, index) => ({
  date: `2026-${String(month + 1).padStart(2, '0')}-${String(month === 4 && index < 6 ? index + 1 : index * 3 + 1).padStart(2, '0')}`,
  count: 1,
})));

const DENSE: YearInForecastingData = {
  year: 2026,
  forecastDates: DENSE_DATES,
  hazardCentres: DENSE_DATES.flatMap(({ date }) => ['hail', 'wind'].map((hazard, offset) => ({
    date, hazard, lat: MONTHLY_FOCUS_DENSE[Number(date.slice(5, 7)) - 1].lat + (offset - .5) * .2,
    lon: MONTHLY_FOCUS_DENSE[Number(date.slice(5, 7)) - 1].lon + (offset - .5) * .2,
  }))),
  grades: Array.from({ length: 18 }, (_, index) => ({
    date: index === 5 ? '2026-05-19' : `2026-${String(4 + Math.floor(index / 3)).padStart(2, '0')}-${String(10 + index % 3 * 5).padStart(2, '0')}`,
    letter: ['B', 'C+', 'A-'][index % 3], score: index === 5 ? 92 : [83, 78, 90][index % 3],
  })),
  accountTotals: [{ label: 'Active days', value: 230 }, { label: 'Forecast saves / exports', value: 186 },
    { label: 'Cloud saves', value: 97 }, { label: 'Discussion saves', value: 42 }, { label: 'Verification runs', value: 36 }],
  forecastCount: 48,
  forecastDays: 96,
  coveredOutlookDays: [1, 2, 3],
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
  forecastDates: [{ date: '2026-03-02', count: 1 }, { date: '2026-05-08', count: 1 }, { date: '2026-05-20', count: 1 }],
  accountTotals: [{ label: 'Active days', value: 7 }],
  forecastCount: 3,
  forecastDays: 5,
  coveredOutlookDays: [1, 2],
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
