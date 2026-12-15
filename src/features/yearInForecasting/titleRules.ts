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

/** Computes summary recap metrics from allowed year fields. */
export function buildRecapMetrics(data: YearInForecastingData): RecapDerivedMetrics {
  const { forecastsMade: tot, forecastDays: days, forecastsByMonth: mon, hazardMix: mix, monthlyCentres: pts, gradedCount: grd } = data;
  const conv = mon[2] + mon[3] + mon[4] + mon[5];
  const small = tot < 5;
  let peakIdx = 0;
  mon.forEach((cnt, idx) => { if (cnt > mon[peakIdx]) peakIdx = idx; });

  const topHaz = mix && !small ? HAZ.reduce((b, k) => (mix[k] > mix[b] ? k : b), HAZ[0]) : null;
  const p0 = pts?.[0];
  let [la0, la1, lo0, lo1, pL, sL] = p0 ? [p0.lat, p0.lat, p0.lon, p0.lon, p0.monthIndex, p0.monthIndex] : [null, null, null, null, null, null];
  if (pts) {
    for (const pt of pts) {
      if (pt.lat < la0!) { la0 = pt.lat; sL = pt.monthIndex; }
      if (pt.lat > la1!) { la1 = pt.lat; pL = pt.monthIndex; }
      if (pt.lon < lo0!) lo0 = pt.lon;
      if (pt.lon > lo1!) lo1 = pt.lon;
    }
  }

  return {
    convectiveCount: conv,
    offSeasonCount: Math.max(0, tot - conv),
    convectiveSharePct: tot ? Math.round((conv / tot) * 100) : 0,
    peakMonthIndex: peakIdx,
    peakMonthCount: mon[peakIdx],
    daysPerForecast: !small && tot ? r1(days / tot) : null,
    isSmallSample: small,
    topHazard: topHaz,
    topHazardPct: topHaz && mix ? mix[topHaz] : null,
    latMin: la0,
    latMax: la1,
    latSpanDeg: la0 !== null && la1 !== null ? r1(la1 - la0) : null,
    lonSpanDeg: lo0 !== null && lo1 !== null ? r1(lo1 - lo0) : null,
    peakLatMonthIndex: pL,
    southLatMonthIndex: sL,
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

/** Evaluates ordered descriptive title rules against allowed metrics (never claims skill). */
export function deriveForecasterTitle(data: YearInForecastingData, pre?: RecapDerivedMetrics): ForecasterTitleResult {
  const { isSmallSample: iss, latSpanDeg: laD, latMin: la0, latMax: la1, convectiveCount: cc, convectiveSharePct: cs, topHazard: th, topHazardPct: thp } = pre ?? buildRecapMetrics(data);
  const { forecastsMade: cnt, forecastDays: days, longestStreakDays: stk, hazardMix: mix } = data;
  const span = laD !== null ? formatDegreesPlain(laD) : '';
  const diff = mix ? Math.max(mix.hail, mix.wind, mix.tornado) - Math.min(mix.hail, mix.wind, mix.tornado) : 99;
  const thC = th ? capWord(th) : '';
  const F = 'Forecaster';
  const r = (title: string, ruleId: string, basisFact: string, rationaleDiscussion: string, rationalePlayful: string): ForecasterTitleResult =>
    ({ title, ruleId, basisFact, rationaleDiscussion, rationalePlayful });

  if (iss) return r('Early-Season Observer', 'small-sample', `${cnt} forecasts, ${days}d`, 'Under 5 runs.', `${cnt} logged.`);
  if (stk >= 10) return r('Multi-Day Tracker', 'multi-day-tracker', `${stk}d streak, ${cnt} runs`, '10+ day streak.', `${stk}d straight.`);
  if (laD !== null && laD >= 10 && cnt >= 20) return r(`Cross-Latitude ${F}`, 'cross-latitude', `${cnt} runs, ${span} (${la0?.toFixed(1)}-${la1?.toFixed(1)}°N)`, `Moved ${span} north.`, `Marched ${span} north.`);
  if (cs >= 55 && cnt >= 15) return r(`Spring-Peak ${F}`, 'spring-peak', `${cc}/${cnt} (${cs}%) Mar-Jun`, '55%+ in spring.', `${cs}% in spring.`);
  if (th && thp !== null && thp >= 50 && cnt >= 15) return r(`${thC}-Focused ${F}`, 'single-hazard', `${thp}% ${th}`, `${th} >= 50%.`, `${thC} led at ${thp}%.`);
  if (mix && cnt >= 15 && diff <= 20) return r('Three-Hazard Generalist', 'three-hazard', `Hail ${mix.hail}% · Wind ${mix.wind}% · Tornado ${mix.tornado}%`, `Spread <= ${diff} pts.`, `Within ${diff} pts.`);
  return r(`Steady-Cycle ${F}`, 'steady-cycle', `${cnt} forecasts, ${days}d`, 'Steady mix.', `${cnt} logged.`);
}
