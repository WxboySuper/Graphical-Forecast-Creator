/**
 * Forecaster type ("title") picker.
 *
 * The type describes forecasting habits that the recorded data can show: how many forecasts
 * exist, how far the monthly focus centres moved, which months were active, and how bursty
 * the year was. No rule reads a grade, a hit count, or any other skill signal, so no title
 * can claim skill the data does not have. Rules are checked in order and the first match wins.
 */
import { getActiveMonthCount, getFocusSpan, getFocusStops, getPeakMonth } from './derive';
import type { YearInForecastingData } from './fixtures';
import { MONTH_NAMES, formatDegrees, plural } from './format';

export type ForecasterTypeId =
  | 'fresh-on-the-map'
  | 'seasonal-drifter'
  | 'year-round-regular'
  | 'sprint-forecaster'
  | 'rhythm-forecaster';

export interface ForecasterTypeFacts {
  forecastCount: number;
  activeMonths: number;
  focusStops: number;
  latSpan: number;
  lonSpan: number;
  peakMonth: { month: number; count: number; sharePercent: number } | null;
}

export interface ForecasterTypeRule {
  id: ForecasterTypeId;
  title: string;
  /** Static rule text shown in the review list and the title scene. */
  rule: string;
  matches: (facts: ForecasterTypeFacts) => boolean;
  /** Why the rule fired for the current data, built from recorded facts only. */
  basis: (facts: ForecasterTypeFacts) => string;
}

export interface ForecasterTypeResult {
  id: ForecasterTypeId;
  title: string;
  ruleId: ForecasterTypeId;
  rule: string;
  basis: string;
  /** Index into FORECASTER_TYPE_RULES, for highlighting the matched rule. */
  matchedIndex: number;
}

export const MIN_TYPED_FORECASTS = 8;
export const DRIFT_DEGREES = 8;
export const REGULAR_MONTHS = 10;
export const SPRINT_SHARE_PERCENT = 35;

export const FORECASTER_TYPE_RULES: readonly ForecasterTypeRule[] = [
  {
    id: 'fresh-on-the-map',
    title: 'Fresh on the Map',
    rule: `Fewer than ${MIN_TYPED_FORECASTS} forecasts in the year.`,
    matches: (facts) => facts.forecastCount < MIN_TYPED_FORECASTS,
    basis: (facts) =>
      `Fewer than ${MIN_TYPED_FORECASTS} forecasts on record (${plural({ count: facts.forecastCount, singular: 'forecast' })} across ${plural({ count: facts.activeMonths, singular: 'month' })}).`,
  },
  {
    id: 'seasonal-drifter',
    title: 'The Seasonal Drifter',
    rule: `Monthly focus centres span ${DRIFT_DEGREES}° or more of latitude or longitude.`,
    matches: (facts) =>
      facts.focusStops >= 2 &&
      (facts.latSpan >= DRIFT_DEGREES || facts.lonSpan >= DRIFT_DEGREES),
    basis: (facts) =>
      `Monthly focus centres spanned ${formatDegrees({ value: facts.latSpan })} of latitude and ${formatDegrees({ value: facts.lonSpan })} of longitude.`,
  },
  {
    id: 'year-round-regular',
    title: 'The Year-Round Regular',
    rule: `Forecasts in at least ${REGULAR_MONTHS} of the 12 months.`,
    matches: (facts) => facts.activeMonths >= REGULAR_MONTHS,
    basis: (facts) => `Forecasts in ${facts.activeMonths} of 12 months.`,
  },
  {
    id: 'sprint-forecaster',
    title: 'The Sprint Forecaster',
    rule: `The busiest month holds at least ${SPRINT_SHARE_PERCENT}% of the year's forecasts.`,
    matches: (facts) =>
      facts.peakMonth !== null && facts.peakMonth.sharePercent >= SPRINT_SHARE_PERCENT,
    basis: (facts) => {
      if (!facts.peakMonth) return 'No busiest month on record.';
      return `${MONTH_NAMES[facts.peakMonth.month]} held ${facts.peakMonth.sharePercent}% of the year's forecasts (${facts.peakMonth.count} of ${facts.forecastCount}).`;
    },
  },
  {
    id: 'rhythm-forecaster',
    title: 'The Rhythm Forecaster',
    rule: `Every other year with ${MIN_TYPED_FORECASTS} or more forecasts.`,
    matches: () => true,
    basis: (facts) =>
      `${facts.activeMonths} active months, with no single month above ${SPRINT_SHARE_PERCENT}% of your forecasts.`,
  },
];

/** Reduces the fixture to the only facts the title rules are allowed to read. */
export const getForecasterTypeFacts = (data: YearInForecastingData): ForecasterTypeFacts => {
  const stops = getFocusStops(data);
  const span = getFocusSpan(stops);
  const peak = getPeakMonth(data);
  return {
    forecastCount: data.forecastCount,
    activeMonths: getActiveMonthCount(data),
    focusStops: stops.length,
    latSpan: span?.latSpan ?? 0,
    lonSpan: span?.lonSpan ?? 0,
    peakMonth:
      peak === null
        ? null
        : {
            month: peak.peak.month,
            count: peak.peak.count,
            sharePercent:
              data.forecastCount > 0
                ? Math.round((peak.peak.count / data.forecastCount) * 100)
                : 0,
          },
  };
};

/** Evaluates the ordered rules and returns the first match. */
export const pickForecasterType = (facts: ForecasterTypeFacts): ForecasterTypeResult => {
  const matchedIndex = FORECASTER_TYPE_RULES.findIndex((rule) => rule.matches(facts));
  const safeIndex = matchedIndex === -1 ? FORECASTER_TYPE_RULES.length - 1 : matchedIndex;
  const rule = FORECASTER_TYPE_RULES[safeIndex];
  return {
    id: rule.id,
    title: rule.title,
    ruleId: rule.id,
    rule: rule.rule,
    basis: rule.basis(facts),
    matchedIndex: safeIndex,
  };
};

/** Derives the facts and picks the forecaster type for one data set. */
export const getForecasterType = (data: YearInForecastingData): ForecasterTypeResult =>
  pickForecasterType(getForecasterTypeFacts(data));
