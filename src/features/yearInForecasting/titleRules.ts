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

/** Computes summary recap metrics from allowed year fields. */
export function buildRecapMetrics(data: YearInForecastingData): RecapDerivedMetrics {
  const { forecastsMade: tot, forecastDays: days, forecastsByMonth: mon, hazardMix: mix, monthlyCentres: pts, gradedCount: grd } = data;
  const conv = mon[2] + mon[3] + mon[4] + mon[5];
  const small = tot < 5;
  const peakIdx = findPeakMonth(mon);
  const topHaz = findTopHazard(mix, small);
  const geo = computeGeoBounds(pts);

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
    ...geo,
    gradedSharePct: !small && tot && grd > 0 ? Math.round((grd / tot) * 100) : null,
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

const mkResult = (title: string, ruleId: string, basisFact: string, rationaleDiscussion: string, rationalePlayful: string): ForecasterTitleResult =>
  ({ title, ruleId, basisFact, rationaleDiscussion, rationalePlayful });

function hazardSpread(mix: Record<HazardKind, number> | null): number {
  if (!mix) return 99;
  return Math.max(mix.hail, mix.wind, mix.tornado) - Math.min(mix.hail, mix.wind, mix.tornado);
}

/** Evaluates ordered descriptive title rules against allowed metrics (never claims skill). */
export function deriveForecasterTitle(data: YearInForecastingData, pre?: RecapDerivedMetrics): ForecasterTitleResult {
  const m = pre ?? buildRecapMetrics(data);
  const { forecastsMade: cnt, forecastDays: days, longestStreakDays: stk, hazardMix: mix } = data;
  const F = 'Forecaster';
  const fallback = () => mkResult(`Steady-Cycle ${F}`, 'steady-cycle', `${cnt} forecasts, ${days}d`, 'Steady mix.', `${cnt} logged.`);

  if (m.isSmallSample) return mkResult('Early-Season Observer', 'small-sample', `${cnt} forecasts, ${days}d`, 'Under 5 runs.', `${cnt} logged.`);
  if (stk >= 10) return mkResult('Multi-Day Tracker', 'multi-day-tracker', `${stk}d streak, ${cnt} runs`, '10+ day streak.', `${stk}d straight.`);
  if (cnt < 15) return fallback();

  const span = m.latSpanDeg !== null ? formatDegreesPlain(m.latSpanDeg) : '';
  if (cnt >= 20 && (m.latSpanDeg ?? 0) >= 10) {
    return mkResult(`Cross-Latitude ${F}`, 'cross-latitude', `${cnt} runs, ${span} (${m.latMin?.toFixed(1)}-${m.latMax?.toFixed(1)}°N)`, `Moved ${span} north.`, `Marched ${span} north.`);
  }
  if (m.convectiveSharePct >= 55) {
    return mkResult(`Spring-Peak ${F}`, 'spring-peak', `${m.convectiveCount}/${cnt} (${m.convectiveSharePct}%) Mar-Jun`, '55%+ in spring.', `${m.convectiveSharePct}% in spring.`);
  }
  if (m.topHazard && (m.topHazardPct ?? 0) >= 50) {
    const thC = capWord(m.topHazard);
    return mkResult(`${thC}-Focused ${F}`, 'single-hazard', `${m.topHazardPct}% ${m.topHazard}`, `${m.topHazard} >= 50%.`, `${thC} led at ${m.topHazardPct}%.`);
  }
  const diff = hazardSpread(mix);
  if (mix && diff <= 20) {
    return mkResult('Three-Hazard Generalist', 'three-hazard', `Hail ${mix.hail}% · Wind ${mix.wind}% · Tornado ${mix.tornado}%`, `Spread <= ${diff} pts.`, `Within ${diff} pts.`);
  }
  return fallback();
}
