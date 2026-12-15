/**
 * Deterministic metrics, scene filtering, and non-skill-claiming Forecaster Title rules.
 */
import type {
  ForecasterTitleResult,
  HazardKind,
  MonthlyFocusPoint,
  RecapDerivedMetrics,
  SceneId,
  YearInForecastingData,
} from './types';

const HAZARDS: readonly HazardKind[] = ['hail', 'wind', 'tornado'];

const HAZARD_TITLES: Record<HazardKind, string> = {
  hail: 'Hail-Focused Forecaster',
  wind: 'Wind-Focused Forecaster',
  tornado: 'Tornado-Focused Forecaster',
};

/** Rounds a floating-point number to one decimal place. */
const roundOneDecimal = (value: number): number => Number(value.toFixed(1));

/** Formats degree spans cleanly without trailing ".0" noise. */
export const formatDegreesPlain = (value: number): string =>
  Number.isInteger(value) ? `${value}°` : `${value.toFixed(1)}°`;

/** Finds the highest-count month index and value from monthly totals. */
function findPeakMonth(forecastsByMonth: readonly number[]): [number, number] {
  let peakMonthIndex = 0;
  let peakMonthCount = 0;
  forecastsByMonth.forEach((count, monthIndex) => {
    if (count > peakMonthCount) {
      peakMonthCount = count;
      peakMonthIndex = monthIndex;
    }
  });
  return [peakMonthIndex, peakMonthCount];
}

/** Finds the dominant hazard and share when the sample has at least 5 forecasts. */
function findTopHazard(
  hazardMix: Record<HazardKind, number> | null,
  isSmallSample: boolean,
): [HazardKind | null, number | null] {
  if (!hazardMix || isSmallSample) return [null, null];
  let topHazard: HazardKind | null = null;
  let topHazardPct: number | null = null;
  for (const hazard of HAZARDS) {
    const share = hazardMix[hazard];
    if (topHazardPct === null || share > topHazardPct) {
      topHazard = hazard;
      topHazardPct = share;
    }
  }
  return [topHazard, topHazardPct];
}

/** Computes latitude/longitude bounds across coarse monthly forecast centres. */
function summarizeCentreBounds(monthlyCentres: readonly MonthlyFocusPoint[] | null): [number | null, number | null, number | null, number | null, number | null, number | null] {
  if (!monthlyCentres || monthlyCentres.length === 0) return [null, null, null, null, null, null];

  let latMin = monthlyCentres[0].lat;
  let latMax = monthlyCentres[0].lat;
  let lonMin = monthlyCentres[0].lon;
  let lonMax = monthlyCentres[0].lon;
  let southIdx = monthlyCentres[0].monthIndex;
  let peakIdx = monthlyCentres[0].monthIndex;

  for (const point of monthlyCentres) {
    if (point.lat < latMin) { latMin = point.lat; southIdx = point.monthIndex; }
    if (point.lat > latMax) { latMax = point.lat; peakIdx = point.monthIndex; }
    if (point.lon < lonMin) lonMin = point.lon;
    if (point.lon > lonMax) lonMax = point.lon;
  }

  return [latMin, latMax, roundOneDecimal(latMax - latMin), roundOneDecimal(lonMax - lonMin), peakIdx, southIdx];
}

/** Computes factual summary metrics from a year's allowed recap fields. */
export function buildRecapMetrics(data: YearInForecastingData): RecapDerivedMetrics {
  const convectiveCount = [2, 3, 4, 5].reduce(
    (sum, monthIndex) => sum + (data.forecastsByMonth[monthIndex] ?? 0),
    0,
  );
  const forecastsMade = data.forecastsMade;
  const isSmallSample = forecastsMade < 5;
  const [peakMonthIndex, peakMonthCount] = findPeakMonth(data.forecastsByMonth);
  const [topHazard, topHazardPct] = findTopHazard(data.hazardMix, isSmallSample);
  const [latMin, latMax, latSpanDeg, lonSpanDeg, peakLatMonthIndex, southLatMonthIndex] = summarizeCentreBounds(data.monthlyCentres);

  return {
    convectiveCount,
    offSeasonCount: Math.max(0, forecastsMade - convectiveCount),
    convectiveSharePct: forecastsMade > 0 ? Math.round((convectiveCount / forecastsMade) * 100) : 0,
    peakMonthIndex,
    peakMonthCount,
    daysPerForecast: !isSmallSample && forecastsMade > 0 ? roundOneDecimal(data.forecastDays / forecastsMade) : null,
    isSmallSample,
    topHazard,
    topHazardPct,
    latMin,
    latMax,
    latSpanDeg,
    lonSpanDeg,
    peakLatMonthIndex,
    southLatMonthIndex,
    gradedSharePct:
      !isSmallSample && forecastsMade > 0 && data.gradedCount > 0
        ? Math.round((data.gradedCount / forecastsMade) * 100)
        : null,
    ungradedCount: Math.max(0, forecastsMade - data.gradedCount),
  };
}

/** Returns only scenes backed by real data for this dataset. */
export function selectVisibleScenes(data: YearInForecastingData): SceneId[] {
  const scenes: SceneId[] = ['opening', 'cadence'];
  if (data.forecastsMade > 0) scenes.push('season');
  if (data.hazardMix && data.forecastsMade >= 5) scenes.push('hazard-guess');
  if (data.monthlyCentres && data.monthlyCentres.length >= 2) scenes.push('focus-shift');
  if (data.gradedCount > 0 && data.bestGradedDay) scenes.push('verification');
  scenes.push('card');
  return scenes;
}

/** Builds a ForecasterTitleResult from compact positional tuples. */
const makeTitle = (
  title: string,
  ruleId: string,
  basisFact: string,
  rationales: [string, string],
): ForecasterTitleResult => ({
  title,
  ruleId,
  basisFact,
  rationaleDiscussion: rationales[0],
  rationalePlayful: rationales[1],
});

/** Checks if all three hazards sit within 20 percentage points of each other. */
function getGeneralistSpread(hazardMix: Record<HazardKind, number> | null, forecastsMade: number): number | null {
  if (!hazardMix || forecastsMade < 15) return null;
  const values = HAZARDS.map((hazard) => hazardMix[hazard]);
  const spread = Math.max(...values) - Math.min(...values);
  return spread <= 20 ? spread : null;
}

/** Evaluates ordered descriptive rules against allowed metrics (never claims skill). */
export function deriveForecasterTitle(
  data: YearInForecastingData,
  precomputed?: RecapDerivedMetrics,
): ForecasterTitleResult {
  const metrics = precomputed ?? buildRecapMetrics(data);
  const count = data.forecastsMade;

  if (metrics.isSmallSample) {
    return makeTitle('Early-Season Observer', 'small-sample', `${count} forecasts, ${data.forecastDays} days`, [
      'Under 5 forecasts; averages withheld.',
      `${count} logged, zero fake averages.`,
    ]);
  }
  if (data.longestStreakDays >= 10) {
    return makeTitle('Multi-Day Tracker', 'multi-day-tracker', `${data.longestStreakDays}-day streak, ${count} forecasts`, [
      'Streak reached 10+ days.',
      `${data.longestStreakDays} straight days active.`,
    ]);
  }
  if (metrics.latSpanDeg !== null && metrics.latSpanDeg >= 10 && count >= 20) {
    const spanText = formatDegreesPlain(metrics.latSpanDeg);
    const northText = metrics.latMax !== null ? `${metrics.latMax.toFixed(1)}°N` : '';
    const southText = metrics.latMin !== null ? `${metrics.latMin.toFixed(1)}°N` : '';
    return makeTitle('Cross-Latitude Forecaster', 'cross-latitude', `${count} forecasts, ${spanText} S to N (${southText}-${northText})`, [
      `Focus shifted ${spanText} N-S across ${count} forecasts.`,
      `Your focus marched ${spanText} north this year.`,
    ]);
  }
  if (metrics.convectiveSharePct >= 55 && count >= 15) {
    return makeTitle('Spring-Peak Forecaster', 'spring-peak', `${metrics.convectiveCount}/${count} (${metrics.convectiveSharePct}%) Mar-Jun`, [
      '55%+ fell in March-June.',
      `${metrics.convectiveSharePct}% happened in spring.`,
    ]);
  }
  if (data.hazardMix && metrics.topHazard && metrics.topHazardPct !== null && metrics.topHazardPct >= 50 && count >= 15) {
    return makeTitle(HAZARD_TITLES[metrics.topHazard], 'single-hazard', `${metrics.topHazardPct}% on ${metrics.topHazard}`, [
      `${metrics.topHazard} led >= 50% of cycles.`,
      `${metrics.topHazard[0].toUpperCase() + metrics.topHazard.slice(1)} took ${metrics.topHazardPct}%.`,
    ]);
  }
  const hazardSpread = getGeneralistSpread(data.hazardMix, count);
  if (data.hazardMix && hazardSpread !== null) {
    return makeTitle('Three-Hazard Generalist', 'three-hazard', `Hail ${data.hazardMix.hail}% · Wind ${data.hazardMix.wind}% · Tornado ${data.hazardMix.tornado}%`, [
      `Hazards within ${hazardSpread} points.`,
      `Balanced within ${hazardSpread} points.`,
    ]);
  }
  return makeTitle('Steady-Cycle Forecaster', 'steady-cycle', `${count} forecasts, ${data.forecastDays} days`, [
    'Steady cadence without one dominant bias.',
    `${count} forecasts logged steadily.`,
  ]);
}
