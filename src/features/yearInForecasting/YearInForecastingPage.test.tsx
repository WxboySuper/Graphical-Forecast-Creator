/** Signed-out and dev-only Review boundaries for the Year in Forecasting page. */
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { useAuth } from '../../auth/AuthProvider';
import YearInForecastingPage from './YearInForecastingPage';

jest.mock('../../auth/AuthProvider', () => ({
  useAuth: jest.fn(),
}));

jest.mock('./useExperienceAssets', () => ({
  useExperienceAssets: () => ({ fontsReady: true, fontsFailed: false, mapPaths: null, mapFailed: false }),
}));

jest.mock('./YearExperienceView', () => ({
  YearExperienceView: (props: { showReview: boolean; reviewOpen: boolean }) => (
    <div
      data-testid="yif-view"
      data-show-review={String(props.showReview)}
      data-review-open={String(props.reviewOpen)}
    />
  ),
}));

const mockUseAuth = useAuth as jest.Mock;

describe('YearInForecastingPage', () => {
  afterEach(() => {
    mockUseAuth.mockReset();
    globalThis.__GFC_DEV_MODE__ = false;
  });

  test.each(['signed_out', 'disabled', 'error'] as const)(
    'shows the friendly sign-in prompt instead of the recap for %s auth',
    (status) => {
      mockUseAuth.mockReturnValue({ status, user: null });

      render(
        <MemoryRouter>
          <YearInForecastingPage />
        </MemoryRouter>,
      );

      expect(screen.getByTestId('yif-gate')).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Sign in to see your forecast year' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/account');
      expect(screen.queryByTestId('yif-view')).not.toBeInTheDocument();
    },
  );

  test('shows a loading gate instead of the recap while auth resolves', () => {
    mockUseAuth.mockReturnValue({ status: 'loading', user: null });

    render(
      <MemoryRouter>
        <YearInForecastingPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Putting your recap together' })).toBeInTheDocument();
    expect(screen.queryByTestId('yif-view')).not.toBeInTheDocument();
  });

  test('opens the recap for a signed-in user', () => {
    mockUseAuth.mockReturnValue({ status: 'signed_in', user: { uid: 'user-1' } });

    render(
      <MemoryRouter>
        <YearInForecastingPage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('yif-view')).toBeInTheDocument();
    expect(screen.queryByTestId('yif-gate')).not.toBeInTheDocument();
  });

  test('passes the dev-only review switch through to the stage', () => {
    mockUseAuth.mockReturnValue({ status: 'signed_in', user: { uid: 'user-1' } });
    globalThis.__GFC_DEV_MODE__ = true;

    const first = render(
      <MemoryRouter>
        <YearInForecastingPage />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('yif-view')).toHaveAttribute('data-show-review', 'true');
    expect(screen.getByTestId('yif-view')).toHaveAttribute('data-review-open', 'false');
    first.unmount();

    globalThis.__GFC_DEV_MODE__ = false;
    render(
      <MemoryRouter>
        <YearInForecastingPage />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('yif-view')).toHaveAttribute('data-show-review', 'false');
  });
});
