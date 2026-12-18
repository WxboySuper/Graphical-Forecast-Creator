/** Busiest-month rhythm scene handles a year with no peak and keeps Skip working. */
import { fireEvent, render, screen } from '@testing-library/react';
import { buildCopy } from './copy';
import { YEAR_IN_FORECASTING_FIXTURES } from './fixtures';
import { RhythmScene } from './GuessScenes';
import { deriveYear } from './model';

const dense = YEAR_IN_FORECASTING_FIXTURES.dense;
const emptyData = {
  ...dense,
  forecastCount: 0,
  forecastDays: 0,
  longestStreakDays: 0,
  hazardMix: null,
  gradedForecasts: 0,
  bestGradedDay: null,
  months: dense.months.map((month) => ({ ...month, forecasts: 0, focusCentre: null })),
};

const renderRhythm = ({
  data,
  voice = 'playful',
}: {
  data: typeof dense;
  voice?: 'playful' | 'discussion';
}) => {
  const derived = deriveYear(data);
  const copy = buildCopy({ voice, data, derived });
  const onHighlight = jest.fn();
  render(
    <RhythmScene
      data={data}
      derived={derived}
      copy={copy}
      voice={voice}
      reducedMotion={false}
      active
      onHighlight={onHighlight}
    />,
  );
  return { derived, onHighlight };
};

describe('RhythmScene', () => {
  test('reveals the chart without a guess when no month has a peak', () => {
    const { derived, onHighlight } = renderRhythm({ data: emptyData });
    expect(derived.peak).toBeNull();
    expect(screen.getByRole('group', { name: 'Forecasts per month' })).toHaveClass('is-revealed');
    expect(screen.getByRole('button', { name: 'January: 0 forecasts' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /lock in this guess/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Skip the guess' })).not.toBeInTheDocument();
    expect(screen.getByText('Twelve bars, one for every month.')).toBeInTheDocument();
    expect(onHighlight).not.toHaveBeenCalled();
  });

  test('skip reveals the chart and highlights the busiest month', () => {
    const { derived, onHighlight } = renderRhythm({ data: dense });
    expect(derived.peak).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Skip the guess' }));
    expect(screen.getByRole('group', { name: 'Forecasts per month' })).toHaveClass('is-revealed');
    expect(onHighlight).toHaveBeenCalledWith([derived.peak?.peak.month]);
  });
});
