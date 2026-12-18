/** Guess scenes handle empty years and count guesses and skips without forecast content. */
import { fireEvent, render, screen } from '@testing-library/react';
import { trackEvent } from '../../lib/telemetry/events';
import { buildCopy, type Voice } from './copy';
import { YEAR_IN_FORECASTING_FIXTURES, type YearInForecastingData } from './fixtures';
import { HazardScene, RhythmScene } from './GuessScenes';
import { deriveYear } from './model';

jest.mock('../../lib/telemetry/events', () => ({ trackEvent: jest.fn() }));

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

const sceneCopy = (data: YearInForecastingData, voice: Voice = 'playful') => {
  const derived = deriveYear(data);
  return { derived, copy: buildCopy({ voice, data, derived }) };
};

const renderRhythm = ({
  data,
  voice = 'playful',
}: {
  data: YearInForecastingData;
  voice?: Voice;
}) => {
  const { derived, copy } = sceneCopy(data, voice);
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

const renderHazard = ({ data = dense, voice = 'playful' }: { data?: YearInForecastingData; voice?: Voice } = {}) => {
  const { derived, copy } = sceneCopy(data, voice);
  render(
    <HazardScene
      data={data}
      derived={derived}
      copy={copy}
      voice={voice}
      reducedMotion={false}
      active
    />,
  );
};

describe('Guess scenes', () => {
  beforeEach(() => {
    jest.mocked(trackEvent).mockClear();
  });

  test('reveals the chart without a guess or event when no month has a peak', () => {
    const { derived, onHighlight } = renderRhythm({ data: emptyData });
    expect(derived.peak).toBeNull();
    expect(screen.getByRole('group', { name: 'Forecasts per month' })).toHaveClass('is-revealed');
    expect(screen.getByRole('button', { name: 'January: 0 forecasts' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /lock in this guess/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Skip the guess' })).not.toBeInTheDocument();
    expect(screen.getByText('Twelve bars, one for every month.')).toBeInTheDocument();
    expect(onHighlight).not.toHaveBeenCalled();
    expect(trackEvent).not.toHaveBeenCalled();
  });

  test('month columns are disabled when the chart has no peak', () => {
    renderRhythm({ data: emptyData });
    expect(screen.getByRole('button', { name: 'January: 0 forecasts' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'January: 0 forecasts' })).toHaveAttribute('tabindex', '-1');
  });

  test('skip reveals the chart, highlights the busiest month, and counts the skip', () => {
    const { derived, onHighlight } = renderRhythm({ data: dense });
    expect(derived.peak).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Skip the guess' }));
    expect(screen.getByRole('group', { name: 'Forecasts per month' })).toHaveClass('is-revealed');
    expect(screen.getByRole('button', { name: /January:/ })).toHaveAttribute('aria-disabled', 'true');
    expect(onHighlight).toHaveBeenCalledWith([derived.peak?.peak.month]);
    expect(trackEvent).toHaveBeenCalledWith('year_in_forecasting_guess', 'month-skip');
  });

  test('counts a month guess without including which month was picked', () => {
    const { derived, onHighlight } = renderRhythm({ data: dense });
    fireEvent.click(screen.getByRole('button', { name: 'January: lock in this guess' }));
    expect(screen.getByRole('group', { name: 'Forecasts per month' })).toHaveClass('is-revealed');
    expect(onHighlight).toHaveBeenCalledWith([derived.peak?.peak.month]);
    expect(trackEvent).toHaveBeenCalledWith('year_in_forecasting_guess', 'month-guess');
  });

  test('counts a hazard guess without including which hazard was picked', () => {
    renderHazard();
    fireEvent.click(screen.getByRole('button', { name: 'Hail' }));
    expect(screen.getByText('Share of hazard mix')).toBeInTheDocument();
    expect(trackEvent).toHaveBeenCalledWith('year_in_forecasting_guess', 'hazard-guess');
  });

  test('accepts a guess tied for the highest hazard share', () => {
    const tiedData = { ...dense, hazardMix: { hail: 50, wind: 50, tornado: 0 } };
    renderHazard({ data: tiedData });
    fireEvent.click(screen.getByRole('button', { name: 'Wind' }));
    expect(screen.getByRole('status')).toHaveClass('is-correct');
    expect(screen.getByRole('status')).toHaveTextContent(/called it.*shared the top spot/i);
  });
});
