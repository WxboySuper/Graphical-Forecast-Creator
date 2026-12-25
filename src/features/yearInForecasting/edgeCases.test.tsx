/** Edge-case years: two-month records and tied leaders. */
import { fireEvent, render, screen } from '@testing-library/react';
import { buildCopy, buildRhythmFeedback, type Voice } from './copy';
import type { YearInForecastingData } from './fixtures';
import { RhythmScene } from './GuessScenes';
import { TitleScene } from './InfoScenes';
import { deriveYear } from './model';
import { buildShareCardModel } from './shareCardModel';

type Month = [month: number, forecasts: number, lat?: number, lon?: number];

const yearOf = (entries: Month[]): YearInForecastingData => ({
  year: 2026,
  forecastCount: entries.reduce((sum, [, count]) => sum + count, 0),
  forecastDays: entries.length,
  longestStreakDays: 1,
  hazardMix: null,
  gradedForecasts: 0,
  bestGradedDay: null,
  months: Array.from({ length: 12 }, (_, month) => {
    const found = entries.find(([index]) => index === month);
    const focusCentre = found && found[2] !== undefined ? { lat: found[2], lon: found[3] as number } : null;
    return { month, forecasts: found?.[1] ?? 0, focusCentre };
  }),
});

const copyOf = (voice: Voice, data: YearInForecastingData) => buildCopy({ voice, data, derived: deriveYear(data) });
const VOICES: Voice[] = ['playful', 'discussion'];

describe('a year whose farthest centre is also its last', () => {
  const data = yearOf([[2, 2, 30, -97], [3, 2, 40, -97]]);

  test.each(VOICES)('%s split copy does not claim a return', (voice) => {
    const { split } = copyOf(voice, data);
    expect(`${split.body} ${split.stat}`).not.toContain('back');
    expect(split.stat).toContain('April');
  });

  test('share card blurb does not claim a return', () => {
    expect(buildShareCardModel(data, deriveYear(data)).blurb).not.toContain('came back');
  });

  test.each(VOICES)('%s journey caption does not return to where it already is', (voice) => {
    const { caption } = copyOf(voice, data).journey;
    expect(caption).not.toContain('brought it back');
    expect(caption.match(/40°N/g)).toHaveLength(1);
  });

  test('playful caption does not say "back" when the year opened northernmost', () => {
    expect(copyOf('playful', yearOf([[2, 1, 40, -97], [3, 1, 30, -97]])).journey.caption).not.toContain('back');
  });
});

test('a steady year keeps the discussion section header', () => {
  const data = yearOf([[2, 2, 35, -97], [3, 2, 35, -97]]);
  expect(copyOf('discussion', data).split.eyebrow).toBe('.SHIFT...');
});

describe('tied busiest months', () => {
  const data = yearOf([[2, 5], [4, 5]]);
  const peak = deriveYear(data).peak!;

  test.each([2, 4])('either tied month (%i) is a right call', (guessedMonth) => {
    expect(buildRhythmFeedback({ voice: 'playful', peak, guessedMonth })).toMatch(/^Called it\. March and May tied/);
    expect(buildRhythmFeedback({ voice: 'discussion', peak, guessedMonth })).toBe(
      'March and May shared the lead with 5 outlooks each. Your call was right.',
    );
  });

  test('many tied months are counted rather than listed', () => {
    const flat = deriveYear(yearOf(Array.from({ length: 12 }, (_, month): Month => [month, 1]))).peak!;
    expect(buildRhythmFeedback({ voice: 'playful', peak: flat, guessedMonth: null })).toBe(
      '12 months tied with 1 forecast each.',
    );
  });

  test('one quiet month is singular', () => {
    const one = deriveYear(yearOf(Array.from({ length: 11 }, (_, month): Month => [month, month + 1]))).peak!;
    expect(buildRhythmFeedback({ voice: 'discussion', peak: one, guessedMonth: null })).toContain('1 month had no forecasts.');
  });

  test('the scene marks the later tied month correct and highlights both', () => {
    const onHighlight = jest.fn();
    render(
      <RhythmScene data={data} derived={deriveYear(data)} copy={copyOf('playful', data)} voice="playful" reducedMotion active onHighlight={onHighlight} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /^May/ }));
    expect(screen.getByRole('status').className).toContain('is-correct');
    expect(screen.getAllByRole('button', { name: /busiest month/ })).toHaveLength(2);
    expect(onHighlight).toHaveBeenCalledWith([2, 4]);
  });

  test('the share card marks every tied month', () => {
    expect(buildShareCardModel(data, deriveYear(data)).peakMonths).toEqual([2, 4]);
  });
});

// The phone connector column is 34px wide, which holds about six letters of its label per line.
test.each(VOICES)('%s steady connector label has no word too long for a phone', (voice) => {
  const { connector } = copyOf(voice, yearOf([[2, 2, 35, -97], [3, 2, 35, -97]])).split;
  expect(Math.max(...connector.split(' ').map((word) => word.length))).toBeLessThanOrEqual(6);
});

describe('a year that stays at its farthest centre into a later month', () => {
  const data = yearOf([[2, 1, 30, -97], [3, 1, 40, -97], [4, 1, 40, -97]]);

  test.each(VOICES)('%s split copy does not claim a return', (voice) => {
    const { split } = copyOf(voice, data);
    expect(`${split.body} ${split.stat}`).not.toContain('back');
    expect(split.stat).toContain('May: still about 690 miles from March');
  });

  test('share card blurb does not claim a return', () => {
    expect(buildShareCardModel(data, deriveYear(data)).blurb).not.toContain('came back');
  });
});

test.each([
  [2, 'March and April'],
  [3, 'March, April and May'],
  [4, '4 months tied'],
])('title scene and rhythm feedback name a %i-way tie the same way', (size, names) => {
  const data = yearOf(Array.from({ length: size }, (_, index): Month => [index + 2, 2]));
  const derived = deriveYear(data);
  render(
    <TitleScene data={data} derived={derived} copy={copyOf('playful', data)} voice="playful" reducedMotion active />,
  );
  expect(screen.getByText(`${names} · 2`)).toBeInTheDocument();
  expect(buildRhythmFeedback({ voice: 'playful', peak: derived.peak!, guessedMonth: null })).toContain(
    names.replace(' tied', ''),
  );
});
