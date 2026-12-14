/**
 * Verification page stale-chunk test: a deploy that replaces the hashed dashboard assets reloads the page once.
 */
import { render, screen, waitFor } from '@testing-library/react';
import * as flagsModule from '../config/flags';
import VerificationPage from './VerificationPage';

jest.mock('../components/VerificationMode/VerificationMode', () => () => null);

jest.mock('../components/ForecastGrade/ForecastGradeDashboard', () => {
  throw new Error('Unable to preload CSS for https://gfc.example.test/assets/ForecastGradeDashboard-abc.css');
});

describe('VerificationPage stale chunk', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    sessionStorage.clear();
  });

  it('reloads once instead of failing when the dashboard assets are gone', async () => {
    jest.spyOn(flagsModule, 'flag').mockReturnValue(true);

    render(<VerificationPage />);

    await waitFor(() => expect(sessionStorage.getItem('gfc-chunk-reload:forecast-grade')).toBe('1'));
    expect(screen.getByRole('status', { name: 'Loading Forecast Grade' })).toBeInTheDocument();
  });
});
