/** A forecaster whose monthly focus never moves gets wording that says so. */
import { buildCopy } from './copy';
import { YEAR_IN_FORECASTING_FIXTURES, type YearInForecastingData } from './fixtures';
import { deriveYear } from './model';
import { buildShareCardModel } from './shareCardModel';

const dense = YEAR_IN_FORECASTING_FIXTURES.dense;
const anchor = dense.months.find((month) => month.focusCentre)?.focusCentre ?? null;
const steady: YearInForecastingData = {
  ...dense,
  months: dense.months.map((month) => ({ ...month, focusCentre: month.focusCentre ? anchor : null })),
};

describe.each(['playful', 'discussion'] as const)('steady focus, %s voice', (voice) => {
  const derived = deriveYear(steady);
  const copy = buildCopy({ voice, data: steady, derived });

  test('never describes a move or a gap', () => {
    const text = [
      copy.cover.lede,
      copy.journey.heading,
      copy.journey.caption,
      copy.split.heading,
      copy.split.body,
      copy.split.connector,
      copy.split.stat,
      copy.split.layerTopTag,
      buildShareCardModel(steady, derived).blurb,
    ].join(' ');
    expect(text).not.toMatch(/about 0|0 miles|0-mile|big gap|scenic|climbed|brought it back|farthest|getting started|would not sit still/i);
    expect(text).toMatch(/stayed/i);
  });
});
