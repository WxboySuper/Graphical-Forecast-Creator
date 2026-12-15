/**
 * Deterministic metrics, scene filtering, and non-skill-claiming Forecaster Title rules.
 */
import type {
  ForecasterTitleResult,
  HazardKind,
  RecapDerivedMetrics,
  SceneId,
  YearInForecastingData,
} from './types';

const HAZ: readonly HazardKind[] = ['hail', 'wind', 'tornado'];

/** Capitalizes the first letter of a word. */
export const capWord = (word: string): string => (word ? word[0].toUpperCase() + word.slice(1) : '');

/** Rounds a value to one decimal place. */
const r1 = (val: number): number => Number(val.toFixed(1));

/** Formats degree spans cleanly without trailing ".0". */
export const formatDegreesPlain = (val: number): string => (Number.isInteger(val) ? `${val}°` : `${val.toFixed(1)}°`);

const findPeakMonth = (mon: readonly number[]): number =>
  mon.reduce((best, cnt, idx) => (cnt > mon[best] ? idx : best), 0);

const findTopHazard = (mix: Record<HazardKind, number> | null, small: boolean): HazardKind | null =>
  mix && !small ? HAZ.reduce((b, k) => (mix[k] > mix[b] ? k : b), HAZ[0]) : null;

interface GeoBounds {
  latMin: number | null;
  latMax: number | null;
  latSpanDeg: number | null;
  lonSpanDeg: number | null;
  peakLatMonthIndex: number | null;
  southLatMonthIndex: number | null;
}

function computeGeoBounds(pts: YearInForecastingData['monthlyCentres']): GeoBounds {
  if (!pts?.length) {
    return { latMin: null, latMax: null, latSpanDeg: null, lonSpanDeg: null, peakLatMonthIndex: null, southLatMonthIndex: null };
  }
  let [la0, la1, lo0, lo1, pL, sL] = [pts[0].lat, pts[0].lat, pts[0].lon, pts[0].lon, pts[0].monthIndex, pts[0].monthIndex];
  for (const pt of pts) {
    if (pt.lat < la0) { la0 = pt.lat; sL = pt.monthIndex; }
    if (pt.lat > la1) { la1 = pt.lat; pL = pt.monthIndex; }
    if (pt.lon < lo0) lo0 = pt.lon;
    if (pt.lon > lo1) lo1 = pt.lon;
  }
  return { latMin: la0, latMax: la1, latSpanDeg: r1(la1 - la0), lonSpanDeg: r1(lo1 - lo0), peakLatMonthIndex: pL, southLatMonthIndex: sL };
}

function computeGradedShare(tot: number, grd: number, small: boolean): number | null {
  if (small) return null;
  if (tot <= 0) return null;
  if (grd <= 0) return null;
  return Math.round((grd / tot) * 100);
}

/** Computes summary recap metrics from allowed year fields. */
export function buildRecapMetrics(data: YearInForecastingData): RecapDerivedMetrics {
  const { forecastsMade: tot, forecastDays: days, forecastsByMonth: mon, hazardMix: mix, monthlyCentres: pts, gradedCount: grd } = data;
  const conv = mon[2] + mon[3] + mon[4] + mon[5];
  const small = tot < 5;
  const peakIdx = findPeakMonth(mon);
  const topHaz = findTopHazard(mix, small);

  return {
    convectiveCount: conv,
    offSeasonCount: Math.max(0, tot - conv),
    convectiveSharePct: tot ? Math.round((conv / tot) * 100) : 0,
    peakMonthIndex: peakIdx,
    peakMonthCount: mon[peakIdx],
    daysPerForecast: small || !tot ? null : r1(days / tot),
    isSmallSample: small,
    topHazard: topHaz,
    topHazardPct: topHaz && mix ? mix[topHaz] : null,
    ...computeGeoBounds(pts),
    gradedSharePct: computeGradedShare(tot, grd, small),
    ungradedCount: Math.max(0, tot - grd),
  };
}

/** Returns only scenes backed by real data for this dataset. */
export function selectVisibleScenes(data: YearInForecastingData): SceneId[] {
  const list: SceneId[] = ['opening', 'cadence'];
  if (data.forecastsMade > 0) list.push('season');
  if (data.hazardMix && data.forecastsMade >= 5) list.push('hazard-guess');
  if ((data.monthlyCentres?.length ?? 0) >= 2) list.push('focus-shift');
  if (data.gradedCount > 0 && data.bestGradedDay) list.push('verification');
  list.push('card');
  return list;
}

function hazardSpread(mix: Record<HazardKind, number> | null): number {
  if (!mix) return 99;
  return Math.max(mix.hail, mix.wind, mix.tornado) - Math.min(mix.hail, mix.wind, mix.tornado);
}

type RuleMatcher = (data: YearInForecastingData, m: RecapDerivedMetrics) => ForecasterTitleResult | null;

const F = 'Forecaster';

const TITLE_MATCHERS: readonly RuleMatcher[] = [
  (d, m) => (m.isSmallSample ? { title: 'Early-Season Observer', ruleId: 'small-sample', basisFact: `${d.forecastsMade} forecasts, ${d.forecastDays}d`, rationaleDiscussion: 'Under 5 runs.', rationalePlayful: `${d.forecastsMade} logged.` } : null),
  (d) => (d.longestStreakDays >= 10 ? { title: 'Multi-Day Tracker', ruleId: 'multi-day-tracker', basisFact: `${d.longestStreakDays}d streak, ${d.forecastsMade} runs`, rationaleDiscussion: '10+ day streak.', rationalePlayful: `${d.longestStreakDays}d straight.` } : null),
  (d, m) => {
    if (d.forecastsMade < 20 || (m.latSpanDeg ?? 0) < 10) return null;
    const span = formatDegreesPlain(m.latSpanDeg ?? 0);
    return { title: `Cross-Latitude ${F}`, ruleId: 'cross-latitude', basisFact: `${d.forecastsMade} runs, ${span} (${m.latMin?.toFixed(1)}-${m.latMax?.toFixed(1)}°N)`, rationaleDiscussion: `Moved ${span} north.`, rationalePlayful: `Marched ${span} north.` };
  },
  (d, m) => (d.forecastsMade >= 15 && m.convectiveSharePct >= 55 ? { title: `Spring-Peak ${F}`, ruleId: 'spring-peak', basisFact: `${m.convectiveCount}/${d.forecastsMade} (${m.convectiveSharePct}%) Mar-Jun`, rationaleDiscussion: '55%+ in spring.', rationalePlayful: `${m.convectiveSharePct}% in spring.` } : null),
  (d, m) => {
    if (d.forecastsMade < 15 || !m.topHazard || (m.topHazardPct ?? 0) < 50) return null;
    const thC = capWord(m.topHazard);
    return { title: `${thC}-Focused ${F}`, ruleId: 'single-hazard', basisFact: `${m.topHazardPct}% ${m.topHazard}`, rationaleDiscussion: `${m.topHazard} >= 50%.`, rationalePlayful: `${thC} led at ${m.topHazardPct}%.` };
  },
  (d) => {
    const mix = d.hazardMix;
    const diff = hazardSpread(mix);
    if (d.forecastsMade < 15 || !mix || diff > 20) return null;
    return { title: 'Three-Hazard Generalist', ruleId: 'three-hazard', basisFact: `Hail ${mix.hail}% · Wind ${mix.wind}% · Tornado ${mix.tornado}%`, rationaleDiscussion: `Spread <= ${diff} pts.`, rationalePlayful: `Within ${diff} pts.` };
  },
];

/** Evaluates ordered descriptive title rules against allowed metrics (never claims skill). */
export function deriveForecasterTitle(data: YearInForecastingData, pre?: RecapDerivedMetrics): ForecasterTitleResult {
  const m = pre ?? buildRecapMetrics(data);
  for (const matcher of TITLE_MATCHERS) {
    const match = matcher(data, m);
    if (match) return match;
  }
  return { title: `Steady-Cycle ${F}`, ruleId: 'steady-cycle', basisFact: `${data.forecastsMade} forecasts, ${data.forecastDays}d`, rationaleDiscussion: 'Steady mix.', rationalePlayful: `${data.forecastsMade} logged.` };
}
