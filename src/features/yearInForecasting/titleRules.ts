/**
 * Deterministic metrics, scene filtering, and non-skill-claiming Forecaster Title rules.
 */
import type { ForecasterTitleResult, HazardKind, RecapDerivedMetrics, SceneId, YearInForecastingData } from './types';

const HAZARDS: readonly HazardKind[] = ['hail', 'wind', 'tornado'];

/** Computes factual summary metrics from a year's allowed recap fields. */
export function buildRecapMetrics(d: YearInForecastingData): RecapDerivedMetrics {
  const conv = [2, 3, 4, 5].reduce((s, i) => s + (d.forecastsByMonth[i] ?? 0), 0), fm = d.forecastsMade;
  let peakI = 0, peakN = -1;
  d.forecastsByMonth.forEach((n, i) => { if (n > peakN) { peakN = n; peakI = i; } });

  const small = fm < 5;
  let topHazard: HazardKind | null = null, topHazardPct: number | null = null;
  if (d.hazardMix && !small) {
    for (const h of HAZARDS) if (topHazardPct === null || d.hazardMix[h] > topHazardPct) { topHazard = h; topHazardPct = d.hazardMix[h]; }
  }

  let latMin: number | null = null, latMax: number | null = null, lonMin: number | null = null, lonMax: number | null = null;
  let peakLatMonthIndex: number | null = null, southLatMonthIndex: number | null = null;
  for (const p of d.monthlyCentres ?? []) {
    if (latMin === null || p.lat < latMin) { latMin = p.lat; southLatMonthIndex = p.monthIndex; }
    if (latMax === null || p.lat > latMax) { latMax = p.lat; peakLatMonthIndex = p.monthIndex; }
    if (lonMin === null || p.lon < lonMin) lonMin = p.lon;
    if (lonMax === null || p.lon > lonMax) lonMax = p.lon;
  }

  const r1 = (v: number) => Number(v.toFixed(1));
  return {
    convectiveCount: conv, offSeasonCount: Math.max(0, fm - conv), convectiveSharePct: fm > 0 ? Math.round((conv / fm) * 100) : 0,
    peakMonthIndex: peakI, peakMonthCount: Math.max(0, peakN), daysPerForecast: !small && fm > 0 ? r1(d.forecastDays / fm) : null,
    isSmallSample: small, topHazard, topHazardPct, latMin, latMax,
    latSpanDeg: latMin !== null && latMax !== null ? r1(latMax - latMin) : null,
    lonSpanDeg: lonMin !== null && lonMax !== null ? r1(lonMax - lonMin) : null,
    peakLatMonthIndex, southLatMonthIndex,
    gradedSharePct: !small && fm > 0 && d.gradedCount > 0 ? Math.round((d.gradedCount / fm) * 100) : null,
    ungradedCount: Math.max(0, fm - d.gradedCount),
  };
}

/** Returns only scenes backed by real data for this dataset. */
export function selectVisibleScenes(d: YearInForecastingData): SceneId[] {
  const s: SceneId[] = ['opening', 'cadence'];
  if (d.forecastsMade > 0) s.push('season');
  if (d.hazardMix && d.forecastsMade >= 5) s.push('hazard-guess');
  if (d.monthlyCentres && d.monthlyCentres.length >= 2) s.push('focus-shift');
  if (d.gradedCount > 0 && d.bestGradedDay) s.push('verification');
  s.push('card');
  return s;
}

const HT: Record<HazardKind, string> = { hail: 'Hail-Focused Forecaster', wind: 'Wind-Focused Forecaster', tornado: 'Tornado-Focused Forecaster' };
const res = (title: string, ruleId: string, basisFact: string, rationaleDiscussion: string, rationalePlayful: string): ForecasterTitleResult =>
  ({ title, ruleId, basisFact, rationaleDiscussion, rationalePlayful });

/** Evaluates ordered descriptive rules against allowed metrics (never claims skill). */
export function deriveForecasterTitle(d: YearInForecastingData, pre?: RecapDerivedMetrics): ForecasterTitleResult {
  const m = pre ?? buildRecapMetrics(d), n = d.forecastsMade;
  if (m.isSmallSample) return res('Early-Season Observer', 'small-sample', `${n} forecasts, ${d.forecastDays} days`, 'Sample <5 forecasts.', `${n} logged, zero fake averages.`);
  if (d.longestStreakDays >= 10) return res('Multi-Day Tracker', 'multi-day-tracker', `${d.longestStreakDays}d streak, ${n} forecasts`, 'Streak >=10 days.', `${d.longestStreakDays} straight days active.`);
  if (m.latSpanDeg !== null && m.latSpanDeg >= 10 && n >= 20) return res('Cross-Latitude Forecaster', 'cross-latitude', `${n} forecasts, ${m.latSpanDeg.toFixed(1)} deg N-S (${m.latMin?.toFixed(1)}N-${m.latMax?.toFixed(1)}N)`, 'Span >=10 deg N-S, >=20 forecasts.', `Crosshair shifted ${m.latSpanDeg.toFixed(1)} deg N-S.`);
  if (m.convectiveSharePct >= 55 && n >= 15) return res('Spring-Peak Forecaster', 'spring-peak', `${m.convectiveCount}/${n} (${m.convectiveSharePct}%) Mar-Jun`, 'Mar-Jun >=55%.', `${m.convectiveSharePct}% fell in spring.`);
  if (d.hazardMix && m.topHazard && m.topHazardPct !== null && m.topHazardPct >= 50 && n >= 15) return res(HT[m.topHazard], 'single-hazard', `${m.topHazardPct}% on ${m.topHazard}`, 'Top hazard >=50%.', `${m.topHazard} took ${m.topHazardPct}%.`);
  if (d.hazardMix && n >= 15) {
    const v = HAZARDS.map((h) => d.hazardMix![h]), sp = Math.max(...v) - Math.min(...v);
    if (sp <= 20) return res('Three-Hazard Generalist', 'three-hazard', `Hail ${d.hazardMix.hail}% / Wind ${d.hazardMix.wind}% / Tornado ${d.hazardMix.tornado}%`, 'Spread <=20pt.', `All three within ${sp}pt.`);
  }
  return res('Steady-Cycle Forecaster', 'steady-cycle', `${n} forecasts, ${d.forecastDays} days`, 'Baseline cycle rule.', `${n} forecasts logged steadily.`);
}
