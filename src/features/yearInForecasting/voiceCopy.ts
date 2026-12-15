/**
 * Dual-voice narrative copy for Year in Forecasting 2026 ("SHIFT").
 */
import { MONTHS } from './fixtures';
import { capWord, formatDegreesPlain } from './titleRules';
import type { HazardKind, RecapDerivedMetrics, YearInForecastingData, YearRecapVoice } from './types';

export type RecapVoiceCopy = readonly string[];

const mon = (i: number | null, fb: string): string => (i !== null ? MONTHS[i] ?? fb : fb).slice(0, 3);

const D = 'ANNUAL SYNOPTIC REVIEW // 2026|Open review|02 // CADENCE|Issued|Peak run|03 // SPRING|Spring split.|04 // HAZARDS|Top hazard.|Pick one.|Show mix|05 // FOCUS SHIFT|Focus moved north.|Month|06 // VERIFICATION|Top day|Criteria|Export PNG|07 // TYPE|Verified|Offset'.split('|');
const P = '2026 // OFFSET PLATES|Step into 2026|02 // DESK TIME|Drawn|Streak|03 // SPRING SURGE|Winter calm vs. spring rush.|04 // TOP HAZARD|Which hazard led?|Lock your guess.|Skip|05 // MOVING TARGET|Your focus moved north.|Slide months|06 // REPORT CARD|Best day|How picked|Save PNG card|07 // FORECASTER TYPE|Nailed it|Plot twist'.split('|');

/** Builds dual-voice copy table cleanly from allowed 2026 recap metrics. */
export function buildVoiceCopy(voice: YearRecapVoice, data: YearInForecastingData, met: RecapDerivedMetrics): RecapVoiceCopy {
  const b = voice === 'discussion' ? D : P;
  const { forecastsMade: tot, longestStreakDays: stk } = data;
  const { peakMonthIndex: pmi, peakMonthCount: pmc, convectiveCount: cc, convectiveSharePct: cs, daysPerForecast: dpf, isSmallSample: iss, latSpanDeg: laD, lonSpanDeg: loD, latMin: la0, latMax: la1, southLatMonthIndex: sL, peakLatMonthIndex: nL } = met;
  const laS = laD !== null ? formatDegreesPlain(laD) : '0°';
  const loS = loD !== null ? formatDegreesPlain(loD) : '0°';

  return [
    ...b,
    dpf !== null ? `${dpf}d/run · ${stk}d streak.` : `${tot} logged.`,
    `${iss ? `All ${cc}` : `${cs}%`} (${MONTHS[pmi] ?? 'May'}: ${pmc}).`,
    `Moved ${laS} north`,
    `${la0?.toFixed(1) ?? '31.0'}°N (${mon(sL, 'Jan')}) to ${la1?.toFixed(1) ?? '45.0'}°N (${mon(nL, 'Jul')}), ${loS} E-W.`,
  ];
}

export const formatHazardOutcome = (copy: RecapVoiceCopy, ch: HazardKind, top: HazardKind, pct: number): string =>
  `${copy[ch === top ? 19 : 20]}: ${capWord(top)} (${pct}%).`;
