import { DENSE_YEAR, SPARSE_YEAR, type YearData } from './yearData';
import {
  compassFrom,
  convectiveForecastCount,
  deriveForecasterTitle,
  distanceKm,
  focusMovement,
  furthestFocus,
  roundKm,
  sceneAvailability,
  shareOf,
  topHazard,
} from './yearStats';

describe('yearStats sample rules', () => {
  it('shows no percentage for a small sample', () => {
    expect(shareOf(1, 3, SPARSE_YEAR)).toBeNull();
    expect(shareOf(28, 48, DENSE_YEAR)).toBe(58);
  });

  it('counts the placeholder convective window March to June', () => {
    expect(convectiveForecastCount(DENSE_YEAR)).toBe(28);
    expect(convectiveForecastCount(SPARSE_YEAR)).toBe(3);
  });

  it('finds the leading hazard only when hazard data exists', () => {
    expect(topHazard(DENSE_YEAR)).toEqual({ key: 'hail', share: 42 });
    expect(topHazard(SPARSE_YEAR)).toBeNull();
  });
});

describe('deriveForecasterTitle', () => {
  it('gives the sketcher title to any sample under 10 forecasts', () => {
    const title = deriveForecasterTitle(SPARSE_YEAR);
    expect(title.name).toBe('Early Sketcher');
    expect(title.rules).toHaveLength(1);
  });

  it('names the dense sample from its leading hazard and convective timing', () => {
    const title = deriveForecasterTitle(DENSE_YEAR);
    expect(title.name).toBe('Hail Watcher');
    expect(title.tag).toBe('Convective-season forecaster');
    expect(title.rules).toHaveLength(2);
  });

  it('falls back to all-hazards when no hazard reaches 40%', () => {
    const even: YearData = { ...DENSE_YEAR, hazardMix: { hail: 34, wind: 33, tornado: 33 } };
    expect(deriveForecasterTitle(even).name).toBe('All-Hazards Forecaster');
  });

  it('uses year-round timing when under half of forecasts are in March to June', () => {
    const autumn: YearData = { ...DENSE_YEAR, forecastsByMonth: [1, 1, 1, 1, 1, 1, 1, 1, 10, 10, 10, 10] };
    expect(deriveForecasterTitle(autumn).tag).toBe('Year-round forecaster');
  });

  it('never reads grades, so no title claims skill', () => {
    const graded = deriveForecasterTitle({ ...DENSE_YEAR, gradedCount: 0, bestGradedDay: null });
    expect(graded.name).toBe(deriveForecasterTitle(DENSE_YEAR).name);
  });
});

describe('sceneAvailability', () => {
  it('drops hazard and graded scenes for the sparse sample', () => {
    const scenes = sceneAvailability(SPARSE_YEAR);
    expect(scenes.hazard).toBe(false);
    expect(scenes.graded).toBe(false);
    expect(scenes.shift).toBe(true);
  });

  it('keeps every scene for the dense sample', () => {
    expect(Object.values(sceneAvailability(DENSE_YEAR)).every(Boolean)).toBe(true);
  });

  it('drops the shift scene when fewer than two months have a centre', () => {
    const single: YearData = { ...DENSE_YEAR, focusByMonth: DENSE_YEAR.focusByMonth.map((p, i) => (i === 0 ? p : null)) };
    expect(sceneAvailability(single).shift).toBe(false);
  });
});

describe('focus movement', () => {
  it('measures from the first centre to the current month', () => {
    const jan = focusMovement(DENSE_YEAR, 0);
    expect(jan).toEqual({ km: 0, direction: null });
    const july = focusMovement(DENSE_YEAR, 6);
    expect(july?.direction).toBe('north-west');
    expect(roundKm(july?.km ?? 0)).toBeGreaterThan(1500);
  });

  it('returns null before the first centre exists', () => {
    expect(focusMovement(SPARSE_YEAR, 0)).toBeNull();
  });
});

describe('geometry helpers', () => {
  it('computes a plausible great-circle distance', () => {
    const km = distanceKm({ lat: 0, lon: 0 }, { lat: 1, lon: 0 });
    expect(km).toBeCloseTo(111.2, 0);
  });

  it('returns a compass direction, or null for the same point', () => {
    expect(compassFrom({ lat: 30, lon: -90 }, { lat: 30, lon: -90 })).toBeNull();
    expect(compassFrom({ lat: 30, lon: -90 }, { lat: 40, lon: -90 })).toBe('north');
  });
});

describe('furthestFocus', () => {
  it('finds July as the farthest dense centre from January', () => {
    const peak = furthestFocus(DENSE_YEAR);
    expect(peak?.monthIndex).toBe(6);
    expect(peak?.direction).toBe('north-west');
  });

  it('returns null when there is no centre', () => {
    expect(furthestFocus({ ...DENSE_YEAR, focusByMonth: DENSE_YEAR.focusByMonth.map(() => null) })).toBeNull();
  });
});
