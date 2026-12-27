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

type SceneRule = [SceneId, (data: YearInForecastingData) => unknown];

const hasForecasts = (data: YearInForecastingData): boolean => data.forecastCount > 0;
const hasForecastDates = (data: YearInForecastingData): boolean => hasForecasts(data) && Boolean(data.forecastDates?.length);
const hasMultipleForecastMonths = (data: YearInForecastingData): boolean =>
  hasForecasts(data) && data.months.filter((month) => month.forecasts > 0).length >= 2;
const hasStreakScene = (data: YearInForecastingData): boolean => data.longestStreakDays >= 2 && hasForecastDates(data);
const hasJourney = (data: YearInForecastingData): boolean => getFocusStops(data).length >= 2;
const hasGradeTrend = (data: YearInForecastingData): boolean => new Set(data.grades?.map((grade) => grade.date)).size >= 2;
const hasBestGrade = (data: YearInForecastingData): boolean => data.gradedForecasts > 0 && data.bestGradedDay !== null;
const hasConvectiveScene = (data: YearInForecastingData): boolean =>
  data.months.some((month) => month.month >= 3 && month.month <= 6 && month.forecasts > 0);

/** Story order. A scene is shown only when its rule finds the input it needs. */
const SCENE_RULES: SceneRule[] = [
  ['cover', () => true],
  ['tease', hasForecasts],
  ['volume', hasForecasts],
  ['calendar', hasForecastDates],
  ['rhythm', hasForecasts],
  ['peak', hasMultipleForecastMonths],
  ['days', (data) => hasForecasts(data) && data.forecastDays > 0],
  ['streak', hasStreakScene],
  ['hazards', (data) => getHazardSlices(data) !== null],
  ['footprint', (data) => data.hazardCentres?.length],
  ['journey', hasJourney],
  ['split', hasJourney],
  ['gradeSpread', (data) => data.grades?.length],
  ['gradeTrend', hasGradeTrend],
  ['graded', hasBestGrade],
  ['title', hasForecasts],
  ['account', (data) => data.accountTotals?.length],
  ['convective', hasConvectiveScene],
  ['card', () => true],
];

/** Ordered scenes for a data set, with scenes that lack their input removed. */
export const getScenes = (data: YearInForecastingData): SceneId[] =>
  SCENE_RULES.filter(([, applies]) => applies(data)).map(([scene]) => scene);
