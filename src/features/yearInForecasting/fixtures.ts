/**
 * Fixture datasets for Year in Forecasting 2026 prototype comparisons.
 */
import type { YearInForecastingData, YearRecapDatasetKey } from './types';

export const MONTHS = 'January,February,March,April,May,June,July,August,September,October,November,December'.split(',');

const LON = [-90, -92, -91, -95, -97.5, -99, -100, -93, -90, -95, -89, -88];
const LAT = [31, 31.5, 32, 34, 35.5, 40, 45, 44, 41, 36, 33, 32];

export const DENSE_YEAR_FIXTURE: YearInForecastingData = {
  datasetKey: 'dense',
  year: 2026,
  forecastsMade: 48,
  forecastDays: 96,
  longestStreakDays: 6,
  hazardMix: { hail: 42, wind: 31, tornado: 27 },
  gradedCount: 18,
  bestGradedDay: { monthLabel: 'May', day: 19, letterGrade: 'A-', hazard: 'hail' },
  forecastsByMonth: [1, 2, 4, 8, 9, 7, 3, 2, 3, 4, 3, 2],
  monthlyCentres: LAT.map((lat, i) => ({ monthIndex: i, lat, lon: LON[i] })),
};

export const SPARSE_YEAR_FIXTURE: YearInForecastingData = {
  datasetKey: 'sparse',
  year: 2026,
  forecastsMade: 3,
  forecastDays: 5,
  longestStreakDays: 1,
  forecastsByMonth: [0, 0, 1, 0, 2, 0, 0, 0, 0, 0, 0, 0],
  hazardMix: null,
  monthlyCentres: null,
  gradedCount: 0,
  bestGradedDay: null,
};

export const getYearInForecastingFixture = (key: YearRecapDatasetKey): YearInForecastingData =>
  key === 'sparse' ? SPARSE_YEAR_FIXTURE : DENSE_YEAR_FIXTURE;
