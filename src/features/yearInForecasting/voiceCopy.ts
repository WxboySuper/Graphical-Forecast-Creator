/**
 * Dual-voice narrative copy for Year in Forecasting 2026 ("SHIFT").
 */
import { MONTHS } from './fixtures';
import { formatDegreesPlain } from './titleRules';
import type { HazardKind, RecapDerivedMetrics, YearInForecastingData, YearRecapVoice } from './types';

export interface RecapVoiceCopy {
  opening: [string, string, string];
  cadence: [string, string, string, string, string];
  season: [string, string, string, string];
  hazard: [string, string, string, string];
  hazardResult: (chosen: HazardKind, top: HazardKind, topPct: number) => string;
  focus: [string, string, string, string, string];
  verification: [string, string, string, string, string, string];
  card: [string, string, string];
}

/** Capitalizes the first letter of a hazard label. */
const capitalizeWord = (word: string): string => (word ? word[0].toUpperCase() + word.slice(1) : '');

/** Formats a 3-letter month abbreviation safely. */
const shortMonth = (monthIndex: number | null, fallback: string): string =>
  (monthIndex !== null ? MONTHS[monthIndex] ?? fallback : fallback).slice(0, 3);

/** Builds plain-spoken voice copy from allowed recap fields and metrics. */
export function buildVoiceCopy(
  voice: YearRecapVoice,
  data: YearInForecastingData,
  metrics: RecapDerivedMetrics,
): RecapVoiceCopy {
  const isDiscussion = voice === 'discussion';
  /** Selects between discussion and playful strings. */
  const pickVoice = (discussionText: string, playfulText: string): string =>
    (isDiscussion ? discussionText : playfulText);

  const peakMonth = MONTHS[metrics.peakMonthIndex] ?? 'May';
  const southMonth = shortMonth(metrics.southLatMonthIndex, 'Jan');
  const northMonth = shortMonth(metrics.peakLatMonthIndex, 'Jul');
  const { forecastsMade, forecastDays, longestStreakDays, gradedCount } = data;
  const latSpan = metrics.latSpanDeg !== null ? formatDegreesPlain(metrics.latSpanDeg) : '0°';
  const lonSpan = metrics.lonSpanDeg !== null ? formatDegreesPlain(metrics.lonSpanDeg) : '0°';

  return {
    opening: [
      pickVoice('ANNUAL SYNOPTIC REVIEW // 2026', '2026 RECAP // OFFSET PLATES'),
      metrics.isSmallSample
        ? pickVoice(`Short archive: ${forecastsMade} forecasts, ${forecastDays} days.`, `Short year: ${forecastsMade} forecasts, ${forecastDays} days.`)
        : pickVoice(`${forecastsMade} forecasts, ${forecastDays} forecast days.`, `Two plates, one sky: ${forecastsMade} forecasts, ${forecastDays} days.`),
      pickVoice('Open review', 'Step into 2026'),
    ],
    cadence: [
      pickVoice('02 // CADENCE', '02 // DESK TIME'),
      `${forecastDays} forecast days logged.`,
      pickVoice('Forecasts issued', 'Forecasts drawn'),
      metrics.daysPerForecast !== null
        ? `${metrics.daysPerForecast}d/cycle · ${longestStreakDays}-day streak.`
        : `${forecastsMade} logged. Averages withheld below 5.`,
      pickVoice('Peak run', 'Longest streak'),
    ],
    season: [
      pickVoice('03 // CONVECTIVE WINDOW', '03 // SPRING SURGE'),
      pickVoice('Activity split at spring.', 'Winter calm vs. spring rush.'),
      pickVoice(`${metrics.convectiveCount} of ${forecastsMade} in Mar-Jun`, `${metrics.convectiveCount} in Mar-Jun`),
      metrics.isSmallSample
        ? `All ${metrics.convectiveCount} in Mar-Jun (${peakMonth}: ${metrics.peakMonthCount}).`
        : `${metrics.convectiveSharePct}% in Mar-Jun (${peakMonth}: ${metrics.peakMonthCount}).`,
    ],
    hazard: [
      pickVoice('04 // HAZARD SHARE', '04 // TOP HAZARD'),
      pickVoice('Identify top hazard.', 'Which hazard led 2026?'),
      pickVoice('Pick one to test.', 'Lock your guess before plates slide.'),
      pickVoice('Show mix', 'Skip guess'),
    ],
    hazardResult: (chosen, top, topPct) =>
      chosen === top
        ? pickVoice(`Verified: ${capitalizeWord(chosen)} (${topPct}%).`, `Nailed it: ${capitalizeWord(chosen)} (${topPct}%).`)
        : pickVoice(`Offset: ${capitalizeWord(chosen)}; ${capitalizeWord(top)} led (${topPct}%).`, `Plot twist: ${capitalizeWord(chosen)} vs. ${capitalizeWord(top)} (${topPct}%).`),
    focus: [
      pickVoice('05 // FOCUS SHIFT', '05 // MOVING TARGET'),
      pickVoice('Focus migrated north.', 'Your focus kept moving north.'),
      `Moved ${latSpan} north by summer`,
      `Near ${metrics.latMin?.toFixed(1) ?? '31.0'}°N in ${southMonth}, up to ${metrics.latMax?.toFixed(1) ?? '45.0'}°N in ${northMonth} (${lonSpan} E-W).`,
      pickVoice('Inspect month', 'Slide months'),
    ],
    verification: [
      pickVoice('06 // VERIFICATION', '06 // REPORT CARD'),
      `${forecastsMade} forecasts logged.`,
      pickVoice(`${gradedCount} graded cycles`, `${gradedCount} graded`),
      pickVoice('Graded cycles', 'Graded'),
      'Ungraded',
      pickVoice('Top graded day', 'Best day'),
    ],
    card: [
      pickVoice('07 // CLASSIFICATION', '07 // FORECASTER TYPE'),
      pickVoice('Selection criteria', 'How this was picked'),
      pickVoice('Export PNG card', 'Save PNG card'),
    ],
  };
}
