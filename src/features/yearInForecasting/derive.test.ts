import { DENSE_YEAR_DATA, SPARSE_YEAR_DATA } from './fixture';
import { buildSceneIds, convectiveBreakdown, pickForecasterTitle, topHazard } from './derive';
import { fillCopy } from './copy';

describe('year in forecasting derivations', () => {
  test('dense data builds the full scene list', () => {
    expect(buildSceneIds(DENSE_YEAR_DATA)).toEqual(['cover', 'volume', 'guess', 'rhythm', 'map', 'best-day', 'title', 'card']);
  });

  test('sparse data drops scenes that have no data behind them', () => {
    expect(buildSceneIds(SPARSE_YEAR_DATA)).toEqual(['cover', 'volume', 'rhythm', 'title', 'card']);
  });

  test('dense convective window holds March to June forecasts', () => {
    const breakdown = convectiveBreakdown(DENSE_YEAR_DATA);
    expect(breakdown.windowForecasts).toBe(28);
    expect(breakdown.totalForecasts).toBe(48);
    expect(breakdown.share).toBeCloseTo(28 / 48);
    expect(breakdown.windowLabel).toBe('Mar to Jun');
  });

  test('top hazard comes from the mix, and is null without one', () => {
    expect(topHazard(DENSE_YEAR_DATA)).toEqual({ hazard: 'hail', share: 0.42 });
    expect(topHazard(SPARSE_YEAR_DATA)).toBeNull();
  });

  test('dense title follows the documented rules', () => {
    const { title, rulesApplied } = pickForecasterTitle(DENSE_YEAR_DATA);
    expect(title).toBe('Full-Year Hail Plate, Northbound');
    expect(rulesApplied.length).toBeGreaterThanOrEqual(3);
  });

  test('a tiny sample gets a title that claims no habit and no skill', () => {
    const { title } = pickForecasterTitle(SPARSE_YEAR_DATA);
    expect(title).toBe('First Plate');
  });

  test('fillCopy swaps known tokens and leaves the rest alone', () => {
    expect(fillCopy('{forecasts} forecasts', { forecasts: 48 })).toBe('48 forecasts');
    expect(fillCopy('{missing}', {})).toBe('{missing}');
  });
});
