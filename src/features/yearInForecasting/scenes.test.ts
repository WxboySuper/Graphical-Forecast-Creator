/** Scene gating: scenes without their required data are dropped, never zero-filled. */
import { YEAR_IN_FORECASTING_FIXTURES, type YearInForecastingData } from './fixtures';
import { getScenes } from './scenes';

const dense = YEAR_IN_FORECASTING_FIXTURES.dense;
const sparse = YEAR_IN_FORECASTING_FIXTURES.sparse;

describe('getScenes', () => {
  test('dense sample plays every personal chapter in order', () => {
    expect(getScenes(dense)).toEqual(['cover', 'tease', 'volume', 'calendar', 'rhythm', 'peak', 'days', 'streak', 'hazards', 'footprint', 'journey', 'split', 'gradeSpread', 'gradeTrend', 'graded', 'title', 'account', 'convective', 'card']);
  });

  test('sparse sample drops the journey, shift, hazard, and graded scenes', () => {
    expect(getScenes(sparse)).toEqual(['cover', 'tease', 'volume', 'calendar', 'rhythm', 'peak', 'days', 'title', 'account', 'convective', 'card']);
  });

  test('a single focus centre is not enough for the journey or the shift', () => {
    const oneStop: YearInForecastingData = {
      ...dense,
      months: dense.months.map((month) =>
        month.month === 0 ? month : { ...month, focusCentre: null },
      ),
    };
    const scenes = getScenes(oneStop);
    expect(scenes).not.toContain('journey');
    expect(scenes).not.toContain('split');
    expect(scenes).toContain('hazards');
    expect(scenes).toContain('graded');
  });

  test('missing hazard mix or graduated data drops only those scenes', () => {
    const noHazards = getScenes({ ...dense, hazardMix: null });
    expect(noHazards).not.toContain('hazards');
    expect(noHazards).toContain('graded');
    expect(noHazards).toContain('journey');
    expect(noHazards).toContain('split');

    const noGraded = getScenes({ ...dense, gradedForecasts: 0, bestGradedDay: null });
    expect(noGraded).not.toContain('graded');
    expect(noGraded).toContain('hazards');

    const gradedWithoutBestDay = getScenes({ ...dense, bestGradedDay: null });
    expect(gradedWithoutBestDay).not.toContain('graded');
  });

  test('account-only history skips all year-specific scenes', () => {
    const empty: YearInForecastingData = {
      ...sparse,
      forecastCount: 0,
      forecastDays: 0,
      longestStreakDays: 0,
      months: sparse.months.map((month) => ({ ...month, forecasts: 0, focusCentre: null })),
    };
    expect(getScenes(empty)).toEqual(['cover', 'account', 'card']);
  });
});
