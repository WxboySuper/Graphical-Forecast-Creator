/**
 * Domain types for Year in Forecasting 2026 ("SHIFT").
 */
export type YearRecapDatasetKey = 'dense' | 'sparse';
export type YearRecapVoice = 'discussion' | 'playful';
export type HazardKind = 'hail' | 'wind' | 'tornado';
export type ShareCardFormat = 'story' | 'post';
export type SceneId = 'opening' | 'cadence' | 'season' | 'hazard-guess' | 'focus-shift' | 'verification' | 'card';

export interface MonthlyFocusPoint {
  monthIndex: number;
  lat: number;
  lon: number;
}

export interface BestGradedDay {
  monthLabel: string;
  day: number;
  letterGrade: string;
  hazard: HazardKind;
}

export interface YearInForecastingData {
  datasetKey: YearRecapDatasetKey;
  year: number;
  forecastsMade: number;
  forecastDays: number;
  longestStreakDays: number;
  forecastsByMonth: readonly [number, number, number, number, number, number, number, number, number, number, number, number];
  hazardMix: Record<HazardKind, number> | null;
  monthlyCentres: readonly MonthlyFocusPoint[] | null;
  gradedCount: number;
  bestGradedDay: BestGradedDay | null;
}

export interface ForecasterTitleResult {
  title: string;
  ruleId: string;
  basisFact: string;
  rationaleDiscussion: string;
  rationalePlayful: string;
}

export interface RecapDerivedMetrics {
  convectiveCount: number;
  offSeasonCount: number;
  convectiveSharePct: number;
  peakMonthIndex: number;
  peakMonthCount: number;
  daysPerForecast: number | null;
  isSmallSample: boolean;
  topHazard: HazardKind | null;
  topHazardPct: number | null;
  latMin: number | null;
  latMax: number | null;
  latSpanDeg: number | null;
  lonSpanDeg: number | null;
  peakLatMonthIndex: number | null;
  southLatMonthIndex: number | null;
  gradedSharePct: number | null;
  ungradedCount: number;
}
