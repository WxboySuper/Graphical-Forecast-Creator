/** Generic-recap, personal-recap, auth, loading, and error boundaries for the recap page. */
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { useAuth } from '../../auth/AuthProvider';
import { trackEvent } from '../../lib/telemetry/events';
import type { ForecastLedgerEntry } from '../../utils/forecastLedger';
import { buildYearData } from './data/buildYearData';
import { useYearInForecastingData } from './data/useYearInForecastingData';
import YearInForecastingPage from './YearInForecastingPage';

jest.mock('./fonts', () => ({ loadExperienceFonts: jest.fn(() => Promise.resolve()), fontsAreReady: () => true }));
jest.mock('../../auth/AuthProvider', () => ({ useAuth: jest.fn() }));
jest.mock('../../lib/telemetry/events', () => ({ trackEvent: jest.fn() }));
jest.mock('./data/useYearInForecastingData', () => ({ useYearInForecastingData: jest.fn() }));

jest.mock('./useExperienceAssets', () => ({
  useExperienceAssets: () => ({ fontsReady: true, fontsFailed: false, mapPaths: null, mapFailed: false }),
}));

jest.mock('./YearExperienceView', () => ({
  YearExperienceView: (props: {
    showReview: boolean;
    reviewOpen: boolean;
    voice: 'playful' | 'discussion';
    sceneIndex: number;
    total: number;
    onChangeVoice: (voice: 'playful' | 'discussion') => void;
    onSkipToCard: () => void;
  }) => (
    <div
      data-testid="yif-view"
      data-show-review={String(props.showReview)}
      data-review-open={String(props.reviewOpen)}
      data-voice={props.voice}
      data-scene-index={props.sceneIndex}
      data-total={props.total}
    >
      <button type="button" onClick={() => props.onChangeVoice('discussion')}>Mock switch voice</button>
      <button type="button" onClick={props.onSkipToCard}>Mock skip to card</button>
    </div>
  ),
}));

const mockUseAuth = useAuth as jest.Mock;
const mockedData = useYearInForecastingData as jest.Mock;

/** Builds a ledger with `count` saved forecasts on distinct days in 2026. */
const reportWithForecasts = (count: number) => {
  const ledger: ForecastLedgerEntry[] = Array.from({ length: count }, (_, index) => ({
    date: `2026-03-${String(index + 1).padStart(2, '0')}`,
    workspaceId: 'severe',
    savedAt: `2026-03-${String(index + 1).padStart(2, '0')}T18:00:00.000Z`,
    days: { 1: { outlooks: 0, hazards: {} } },
  }));
  return buildYearData(ledger, [], 2026);
};

const renderPage = () =>
  render(
    <MemoryRouter>
      <YearInForecastingPage />
    </MemoryRouter>,
  );

/** Jumps the generic recap to its last scene, where the calls to action live. */
const goToLastGenericScene = () => {
  fireEvent.click(screen.getByRole('button', { name: /^Go to scene 6:/ }));
};

describe('YearInForecastingPage', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    mockUseAuth.mockReturnValue({ status: 'signed_in', user: { uid: 'user-1' } });
    mockedData.mockReturnValue({ status: 'ready', data: reportWithForecasts(3) });
    jest.mocked(trackEvent).mockClear();
  });

  afterEach(() => {
    mockUseAuth.mockReset();
    mockedData.mockReset();
    globalThis.__GFC_DEV_MODE__ = false;
    window.history.replaceState(null, '', '/');
  });

  test('shows the generic recap to a signed-out visitor with sign-in on the last scene', () => {
    mockUseAuth.mockReturnValue({ status: 'signed_out', user: null });
    renderPage();

    expect(screen.getByTestId('yif-generic')).toBeInTheDocument();
    expect(screen.queryByTestId('yif-gate')).not.toBeInTheDocument();
    expect(screen.queryByTestId('yif-view')).not.toBeInTheDocument();
    expect(mockedData).not.toHaveBeenCalled();

    goToLastGenericScene();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/account');
    expect(screen.getByRole('link', { name: 'Make a forecast' })).toHaveAttribute('href', '/forecast');
    expect(trackEvent).not.toHaveBeenCalled();
  });

  test.each([
    {
      status: 'error',
      heading: 'We could not check your account',
      control: { role: 'button', name: 'Try again', href: null },
    },
    {
      status: 'disabled',
      heading: 'Sign-in is not available in this build',
      control: { role: 'link', name: 'Open forecast', href: '/forecast' },
    },
  ])('shows the $status auth gate with a recovery path', ({ status, heading, control }) => {
    mockUseAuth.mockReturnValue({ status, user: null });
    renderPage();

    expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
    const action = screen.getByRole(control.role, { name: control.name });
    if (control.href) expect(action).toHaveAttribute('href', control.href);
    expect(screen.queryByTestId('yif-generic')).not.toBeInTheDocument();
    expect(screen.queryByTestId('yif-view')).not.toBeInTheDocument();
  });

  test('shows a loading gate instead of the generic or personal recap while auth resolves', () => {
    mockUseAuth.mockReturnValue({ status: 'loading', user: null });
    renderPage();

    expect(screen.getByRole('heading', { name: 'Putting your recap together' })).toBeInTheDocument();
    expect(screen.queryByTestId('yif-generic')).not.toBeInTheDocument();
    expect(screen.queryByTestId('yif-view')).not.toBeInTheDocument();
  });

  test('shows a loading gate while the signed-in account data resolves', () => {
    mockedData.mockReturnValue({ status: 'loading', data: null });
    renderPage();

    expect(screen.getByRole('heading', { name: 'Putting your recap together' })).toBeInTheDocument();
    expect(screen.queryByTestId('yif-generic')).not.toBeInTheDocument();
    expect(screen.queryByTestId('yif-view')).not.toBeInTheDocument();
  });

  test('keeps the recap data error gate instead of the generic recap', () => {
    // An unmapped source state reaches the seam's error branch, which must show the error gate.
    mockedData.mockReturnValue({ status: 'unmapped', data: null });
    renderPage();

    expect(screen.getByRole('heading', { name: 'We could not load your forecast year' })).toBeInTheDocument();
    expect(screen.queryByTestId('yif-generic')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
  });

  test('opens the personal recap with real ready data at three forecasts and counts the open', () => {
    renderPage();

    expect(screen.getByTestId('yif-view')).toBeInTheDocument();
    expect(screen.queryByTestId('yif-generic')).not.toBeInTheDocument();
    expect(screen.getByTestId('yif-view')).toHaveAttribute('data-total', '6');
    expect(trackEvent).toHaveBeenCalledWith('year_in_forecasting_opened');
  });

  test('shows the generic recap to a signed-in user with fewer than three forecasts', () => {
    mockedData.mockReturnValue({ status: 'ready', data: reportWithForecasts(2) });
    renderPage();

    expect(screen.getByTestId('yif-generic')).toBeInTheDocument();
    expect(screen.queryByTestId('yif-view')).not.toBeInTheDocument();
    expect(trackEvent).not.toHaveBeenCalledWith('year_in_forecasting_opened');

    goToLastGenericScene();
    expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Make a forecast' })).toHaveAttribute('href', '/forecast');
  });

  test('shows the generic recap to a signed-in user with no forecasts this year', () => {
    mockedData.mockReturnValue({ status: 'empty', data: null });
    renderPage();

    expect(screen.getByTestId('yif-generic')).toBeInTheDocument();
    expect(screen.queryByTestId('yif-view')).not.toBeInTheDocument();

    goToLastGenericScene();
    expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Make a forecast' })).toHaveAttribute('href', '/forecast');
  });

  test('shows the generic recap with sign-in if the data seam reports signed out', () => {
    mockedData.mockReturnValue({ status: 'signed-out', data: null });
    renderPage();

    expect(screen.getByTestId('yif-generic')).toBeInTheDocument();
    expect(screen.queryByTestId('yif-view')).not.toBeInTheDocument();
    goToLastGenericScene();
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument();
  });

  test('keeps the generic preview reachable in development before the auth gate', () => {
    globalThis.__GFC_DEV_MODE__ = true;
    window.history.replaceState(null, '', '/?view=generic');
    mockUseAuth.mockReturnValue({ status: 'loading', user: null });
    renderPage();

    expect(screen.getByTestId('yif-generic')).toBeInTheDocument();
    expect(screen.queryByTestId('yif-gate')).not.toBeInTheDocument();
    goToLastGenericScene();
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument();
  });

  test('counts reaching the last scene once per recap open', () => {
    renderPage();
    expect(screen.getByTestId('yif-view')).toHaveAttribute('data-scene-index', '0');

    fireEvent.click(screen.getByRole('button', { name: 'Mock skip to card' }));

    expect(screen.getByTestId('yif-view')).toHaveAttribute('data-scene-index', '5');
    const lastSceneCalls = jest.mocked(trackEvent).mock.calls
      .filter(([event]) => event === 'year_in_forecasting_last_scene_reached');
    expect(lastSceneCalls).toHaveLength(1);
  });

  test('switches voice and counts only actual voice changes', () => {
    renderPage();
    const switchButton = screen.getByRole('button', { name: 'Mock switch voice' });

    fireEvent.click(switchButton);
    expect(screen.getByTestId('yif-view')).toHaveAttribute('data-voice', 'discussion');
    expect(trackEvent).toHaveBeenCalledWith('year_in_forecasting_voice_switched', 'discussion');

    fireEvent.click(switchButton);
    expect(
      jest.mocked(trackEvent).mock.calls.filter(([event]) => event === 'year_in_forecasting_voice_switched'),
    ).toHaveLength(1);
  });

  test('passes the dev-only review switch through to the stage', () => {
    globalThis.__GFC_DEV_MODE__ = true;

    const first = renderPage();
    expect(screen.getByTestId('yif-view')).toHaveAttribute('data-show-review', 'true');
    expect(screen.getByTestId('yif-view')).toHaveAttribute('data-review-open', 'false');
    first.unmount();

    globalThis.__GFC_DEV_MODE__ = false;
    renderPage();
    expect(screen.getByTestId('yif-view')).toHaveAttribute('data-show-review', 'false');
  });
});
