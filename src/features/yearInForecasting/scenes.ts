/**
 * Scene order and data gating.
 *
 * A scene only appears when the data it needs exists. Sparse data drops the focus journey,
 * the shift separation, the hazard guess, and the graded-day scene instead of showing empty
 * or zero-filled versions of them.
 */
import { getFocusStops, getHazardSlices } from './derive';
import type { YearInForecastingData } from './fixtures';

export type SceneId =
  | 'tease' | 'calendar' | 'peak' | 'days' | 'streak' | 'footprint' | 'gradeSpread' | 'gradeTrend' | 'account'
  | 'cover'
  | 'volume'
  | 'rhythm'
  | 'journey'
  | 'split'
  | 'hazards'
  | 'graded'
  | 'convective'
  | 'title'
  | 'card';

/** Short neutral names used for scene navigation labels and progress controls. */
export const SCENE_LABELS: Record<SceneId, string> = {
  tease: 'Your saved year', calendar: 'Your forecast calendar', peak: 'Your busiest month',
  days: 'Outlook days covered', streak: 'Your longest streak', footprint: 'Every recorded centre',
  gradeSpread: 'Your grade distribution', gradeTrend: 'Your grades over time', account: 'All-time GFC activity',
  cover: 'Cover',
  volume: 'The year in numbers',
  rhythm: 'Forecasts by month',
  journey: 'Where focus moved',
  split: 'The shift',
  hazards: 'Hazard mix',
  graded: 'Graded forecasts',
  convective: 'Convective season',
  title: 'Your forecaster type',
  card: 'Share card',
};

/** Ordered scenes for a data set, with scenes that lack their input removed. */
export const getScenes = (data: YearInForecastingData): SceneId[] => {
  const scenes: SceneId[] = ['cover'];
  if (data.forecastCount > 0) {
    scenes.push('tease', 'volume');
    if (data.forecastDates?.length) scenes.push('calendar');
    scenes.push('rhythm');
    if (data.months.filter((month) => month.forecasts > 0).length >= 2) scenes.push('peak');
    if (data.forecastDays > 0) scenes.push('days');
    if (data.longestStreakDays >= 2 && data.forecastDates?.length) scenes.push('streak');
  }
  if (getHazardSlices(data) !== null) scenes.push('hazards');
  if (data.hazardCentres?.length) scenes.push('footprint');
  if (getFocusStops(data).length >= 2) scenes.push('journey', 'split');
  if (data.grades?.length) scenes.push('gradeSpread');
  if (new Set(data.grades?.map((grade) => grade.date)).size >= 2) scenes.push('gradeTrend');
  if (data.gradedForecasts > 0 && data.bestGradedDay !== null) scenes.push('graded');
  if (data.forecastCount > 0) scenes.push('title');
  if (data.accountTotals?.length) scenes.push('account');
  if (data.months.some((month) => month.month >= 3 && month.month <= 6 && month.forecasts > 0)) scenes.push('convective');
  scenes.push('card');
  return scenes;
};
