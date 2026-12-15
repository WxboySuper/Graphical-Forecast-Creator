/**
 * Dual-voice narrative copy for Year in Forecasting 2026 ("SHIFT").
 */
import { MONTHS } from './fixtures';
import type { HazardKind, RecapDerivedMetrics, YearInForecastingData, YearRecapVoice } from './types';

export interface RecapVoiceCopy {
  op: [string, string, string];
  cad: [string, string, string, string, string];
  sea: [string, string, string, string];
  haz: [string, string, string, string];
  hazRes: (c: HazardKind, t: HazardKind, p: number) => string;
  foc: [string, string, string, string, string];
  ver: [string, string, string, string, string, string];
  crd: [string, string, string];
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Builds voice-specific copy arrays from allowed recap fields and metrics. */
export function buildVoiceCopy(voice: YearRecapVoice, d: YearInForecastingData, m: RecapDerivedMetrics): RecapVoiceCopy {
  const disc = voice === 'discussion', v = (a: string, b: string) => (disc ? a : b);
  const pk = MONTHS[m.peakMonthIndex] ?? 'May', mo = (i: number | null, fb: string) => (i !== null ? MONTHS[i] : fb).slice(0, 3);
  const { forecastsMade: fm, forecastDays: fd, longestStreakDays: st, gradedCount: gc } = d;

  return {
    op: [
      v('ANNUAL SYNOPTIC REVIEW // 2026', '2026 RECAP // SHIFT'),
      m.isSmallSample
        ? v(`Short archive: ${fm} forecasts, ${fd} days.`, `Short year: ${fm} forecasts, ${fd} days. Backed scenes only.`)
        : v(`${fm} forecasts across ${fd} forecast days.`, `Two plates, one sky: ${fm} forecasts and ${fd} days.`),
      v('Step through discussion', 'Slide into 2026'),
    ],
    cad: [
      v('02 // CADENCE', '02 // MAP TIME'), `${fd} forecast days logged.`, v(`${fm} forecasts issued`, `${fm} forecasts drawn`),
      m.daysPerForecast !== null ? `${m.daysPerForecast}d/cycle · ${st}d streak.` : `${fm} forecasts. Averages withheld below 5.`,
      v('Peak run', 'Longest streak'),
    ],
    sea: [
      v('03 // CONVECTIVE WINDOW', '03 // SPRING SURGE'), v('Volume split at spring.', 'Winter calm vs spring rush.'),
      v(`${m.convectiveCount} of ${fm} in Mar-Jun`, `${m.convectiveCount} in Mar-Jun`),
      m.isSmallSample ? `All ${m.convectiveCount} in Mar-Jun (${pk}: ${m.peakMonthCount}).` : `${m.convectiveSharePct}% in Mar-Jun (${pk}: ${m.peakMonthCount}).`,
    ],
    haz: [v('04 // HAZARD SHARE', '04 // TOP HAZARD'), v('Identify top annual hazard.', 'Which hazard led 2026?'), v('Pick one to test.', 'Tap to shear guess vs mix.'), v('Reveal mix', 'Skip guess')],
    hazRes: (c, t, p) => c === t ? v(`Verified: ${cap(c)} (${p}%).`, `Nailed it: ${cap(c)} (${p}%).`) : v(`Offset: ${cap(c)}; ${cap(t)} led (${p}%).`, `Plot twist: ${cap(c)} vs ${cap(t)} (${p}%).`),
    foc: [
      v('05 // FOCUS SHIFT', '05 // CHASING FOCUS'), v('Centres migrated through 2026.', 'Crosshair kept moving.'),
      `${m.latSpanDeg?.toFixed(1) ?? '0.0'} deg N-S shift`,
      `${m.latMin?.toFixed(1)}N (${mo(m.southLatMonthIndex, 'Jan')}) to ${m.latMax?.toFixed(1)}N (${mo(m.peakLatMonthIndex, 'Jul')}), ${m.lonSpanDeg?.toFixed(1) ?? '0.0'} deg lon.`,
      v('Scrub month', 'Drag month'),
    ],
    ver: [v('06 // VERIFICATION', '06 // REPORT CARD'), `${fm} forecasts. Graded logs below.`, v(`${gc} graded`, `${gc} verified`), v('Graded cycles', 'Graded'), 'Ungraded', v('Top day', 'Best day')],
    crd: [v('07 // CLASSIFICATION', '07 // FORECASTER TYPE'), v('Criteria', 'How we picked this'), v('Export PNG card', 'Save PNG card')],
  };
}
