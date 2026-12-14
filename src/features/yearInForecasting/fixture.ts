/**
 * Sample data for the Year in Forecasting prototype (issue #1858).
 * These numbers are fixtures only. Real history storage is owned by another
 * thread, so nothing here reads a user's saved forecasts.
 */

export type Hazard = 'hail' | 'wind' | 'tornado';

export interface HazardShare {
  hazard: Hazard;
  /** Share of forecasts, 0 to 1. */
  share: number;
}

export interface FocusCentre {
  monthIndex: number;
  monthLabel: string;
  lat: number;
  lon: number;
}

export interface BestGradedDay {
  dateLabel: string;
  grade: string;
  hazard: Hazard;
}

export interface YearInForecastingData {
  forecasts: number;
  forecastDays: number;
  longestStreakDays: number;
  hazardMix: HazardShare[] | null;
  gradedCount: number;
  bestGradedDay: BestGradedDay | null;
  /** Forecasts per month, January first. Always 12 entries. */
  forecastsByMonth: number[];
  /** Coarse centre of each month's forecast areas. Null when no centres exist. */
  focusCentres: FocusCentre[] | null;
}

export const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** Temporary placeholder window for the convective season breakdown. March to June, inclusive. */
export const CONVECTIVE_WINDOW = { startMonthIndex: 2, endMonthIndex: 5, label: 'Mar to Jun' } as const;

const DENSE_FOCUS_CENTRES: FocusCentre[] = [
  { monthIndex: 0, monthLabel: 'Jan', lat: 31, lon: -90 },
  { monthIndex: 1, monthLabel: 'Feb', lat: 31.5, lon: -92 },
  { monthIndex: 2, monthLabel: 'Mar', lat: 32, lon: -91 },
  { monthIndex: 3, monthLabel: 'Apr', lat: 34, lon: -95 },
  { monthIndex: 4, monthLabel: 'May', lat: 35.5, lon: -97.5 },
  { monthIndex: 5, monthLabel: 'Jun', lat: 40, lon: -99 },
  { monthIndex: 6, monthLabel: 'Jul', lat: 45, lon: -100 },
  { monthIndex: 7, monthLabel: 'Aug', lat: 44, lon: -93 },
  { monthIndex: 8, monthLabel: 'Sep', lat: 41, lon: -90 },
  { monthIndex: 9, monthLabel: 'Oct', lat: 36, lon: -95 },
  { monthIndex: 10, monthLabel: 'Nov', lat: 33, lon: -89 },
  { monthIndex: 11, monthLabel: 'Dec', lat: 32, lon: -88 },
];

/** Dense sample from the prototype brief. Used by default. */
export const DENSE_YEAR_DATA: YearInForecastingData = {
  forecasts: 48,
  forecastDays: 96,
  longestStreakDays: 6,
  hazardMix: [
    { hazard: 'hail', share: 0.42 },
    { hazard: 'wind', share: 0.31 },
    { hazard: 'tornado', share: 0.27 },
  ],
  gradedCount: 18,
  bestGradedDay: { dateLabel: 'May 19', grade: 'A-', hazard: 'hail' },
  forecastsByMonth: [1, 2, 4, 8, 9, 7, 3, 2, 3, 4, 3, 2],
  focusCentres: DENSE_FOCUS_CENTRES,
};

/** Sparse sample from the brief. Select with ?data=sparse. */
export const SPARSE_YEAR_DATA: YearInForecastingData = {
  forecasts: 3,
  forecastDays: 5,
  longestStreakDays: 1,
  hazardMix: null,
  gradedCount: 0,
  bestGradedDay: null,
  forecastsByMonth: [0, 0, 1, 0, 2, 0, 0, 0, 0, 0, 0, 0],
  focusCentres: null,
};
