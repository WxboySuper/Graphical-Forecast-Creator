/**
 * Spatial contingency verification calculations.
 *
 * This module computes neighborhood-based forecast and observation agreement for verification. Grade orchestration supplies inputs and owns scoring decisions.
 */
import type { StormReport } from '../../types/stormReports';
import { notEvaluatedComponent, scoredComponent, type ComponentScore } from './gradeContract';
import { roundTo } from './gridEvaluation';
import {
  areaKm2,
  intersectionAreaKm2,
  observedFootprint,
  unionAll,
  type AreaPolygon,
  type ProductContour,
} from './neighborhood';

const tiersFrom = (contours: ProductContour[]): number[] =>
  Array.from(new Set(contours.map((contour) => contour.probability).filter((p) => p > 0))).sort(
    (a, b) => a - b
  );

const computeAreaCsi = (
  forecast: AreaPolygon | null,
  observed: AreaPolygon | null,
  observedArea: number
): { csi: number; area: number; hit: number; falseAlarm: number; miss: number } => {
  const hit = intersectionAreaKm2(forecast, observed);
  const forecastArea = areaKm2(forecast);
  const falseAlarm = Math.max(0, forecastArea - hit);
  const miss = Math.max(0, observedArea - hit);
  const denom = hit + falseAlarm + miss;
  return {
    csi: denom > 0 ? hit / denom : 0,
    area: forecastArea,
    hit,
    falseAlarm,
    miss,
  };
};

/** Armchair-style area CSI averaged across probability tiers. */
export const scoreSpatialContingency = (
  contours: ProductContour[],
  reports: StormReport[],
  precomputedObserved?: AreaPolygon | null
): ComponentScore => {
  const paintableContours = contours.filter((contour) => contour.probability > 0);
  const forecastUnion = unionAll(paintableContours.map((contour) => contour.polygon));
  const observed =
    precomputedObserved === undefined ? observedFootprint(reports) : precomputedObserved;

  if (!forecastUnion && !observed) {
    return notEvaluatedComponent('spatialContingency', 'No forecast area and no observed footprint.');
  }

  const observedArea = areaKm2(observed);
  const tiers = tiersFrom(contours);
  const unionStats = computeAreaCsi(forecastUnion, observed, observedArea);

  const perTierCsi = tiers.map((tier, index) => {
    if (index === 0) {
      return unionStats.csi;
    }
    const tierUnion = unionAll(
      contours.filter((contour) => contour.probability >= tier).map((contour) => contour.polygon)
    );
    return computeAreaCsi(tierUnion, observed, observedArea).csi;
  });

  const score = perTierCsi.length > 0
    ? perTierCsi.reduce((sum, value) => sum + value, 0) / perTierCsi.length
    : unionStats.csi;

  return scoredComponent(
    'spatialContingency',
    score,
    `CSI ${roundTo(unionStats.csi)} over ${roundTo(unionStats.area)} km² forecast vs ${roundTo(
      observedArea
    )} km² observed across ${tiers.length || 1} tier(s).`,
    {
      csi: roundTo(unionStats.csi),
      hitAreaKm2: roundTo(unionStats.hit),
      falseAlarmAreaKm2: roundTo(unionStats.falseAlarm),
      missAreaKm2: roundTo(unionStats.miss),
      tiers: tiers.length,
    }
  );
};
