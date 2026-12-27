import { render, screen } from '@testing-library/react';
import { ForecastCountScene, AccountScene, DaysScene } from './PersonalScenes';
import { CalendarScene, GradeSpreadScene, GradeTrendScene } from './PersonalCharts';
import { FootprintScene } from './FootprintScene';
import { YEAR_IN_FORECASTING_FIXTURES } from './fixtures';
import { deriveYear } from './model';
import { buildCopy } from './copy';
import type { SceneProps } from './sceneTypes';

const data = YEAR_IN_FORECASTING_FIXTURES.dense;
const derived = deriveYear(data);
const props: SceneProps = { data, derived, copy: buildCopy({ data, derived, voice: 'playful' }),
  voice: 'playful', active: true, reducedMotion: true };

test('reduced-motion forecast reveal exposes the final count immediately', () => {
  render(<ForecastCountScene {...props} />);
  expect(screen.getByLabelText('48 saved forecasts in 2026')).toBeInTheDocument();
  expect(screen.getByText('48')).toBeInTheDocument();
});

test('calendar exposes every recorded date without adding forecast dates', () => {
  render(<CalendarScene {...props} />);
  expect(screen.getByRole('img', { name: 'Forecast calendar: 48 dates recorded' })).toBeInTheDocument();
  data.forecastDates?.forEach(({ date, count }) => expect(screen.getByTitle(`${date}: ${count} forecasts`)).toBeInTheDocument());
  expect(screen.getByTitle('2026-12-31: 0 forecasts')).toBeInTheDocument();
});

test('map keeps every recorded centre, including overlapping locations', () => {
  render(<FootprintScene {...props} map={null} />);
  expect(screen.getByRole('img', { name: '96 recorded hazard centres on a US map' })).toBeInTheDocument();
  expect(screen.getAllByText(/2026-.*: (hail|wind)/)).toHaveLength(96);
});

test('grade views show recorded observations and disclose repeat runs', () => {
  const view = render(<GradeSpreadScene {...props} />);
  expect(screen.getByText(/18 recorded grade cards/)).toBeInTheDocument();
  expect(screen.getByText('A-')).toBeInTheDocument();
  view.rerender(<GradeTrendScene {...props} />);
  expect(screen.getAllByText(/2026-.*: .*?, [0-9]+/)).toHaveLength(18);
});

test('account activity labels its separate all-time scope', () => {
  render(<AccountScene {...props} />);
  expect(screen.getByText('All time, not just 2026')).toBeInTheDocument();
  expect(screen.getByText('Forecast saves / exports')).toBeInTheDocument();
  expect(screen.getByText('186')).toBeInTheDocument();
});

test('outlook day boxes light up only for covered days', () => {
  render(<DaysScene {...props} data={{ ...data, coveredOutlookDays: [1, 4] }} />);
  expect(screen.getByRole('img', { name: 'Outlook days covered: D1, D4' })).toBeInTheDocument();
  ['D1', 'D4'].forEach((day) => expect(screen.getByText(day)).toHaveClass('is-covered'));
  ['D2', 'D3', 'D5', 'D6', 'D7', 'D8'].forEach((day) => expect(screen.getByText(day)).not.toHaveClass('is-covered'));
});
