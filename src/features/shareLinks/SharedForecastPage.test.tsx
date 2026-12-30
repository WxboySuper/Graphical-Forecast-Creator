/** Read-only shared forecast viewer (#2038). */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { trackEvent } from '../../lib/telemetry';
import SharedForecastPage from './SharedForecastPage';

jest.mock('../../config/flags', () => ({ flag: () => true }));
jest.mock('../../lib/telemetry', () => ({ trackEvent: jest.fn() }));
jest.mock('./SharedForecastMap', () => ({
  __esModule: true,
  default: ({ day, outlookType }: { day: { day: number }; outlookType?: string }) => <div>map day {day?.day} {outlookType}</div>,
}));

const share = {
  displayName: 'Storm Fan',
  createdAt: '2026-10-15T12:00:00.000Z',
  expiresAt: '2026-10-22T12:00:00.000Z',
  snapshot: {
    schemaVersion: 1,
    workspaceId: 'severe',
    cycleDate: '2026-10-15',
    days: [
      {
        day: 1, validDate: '2026-10-15', issueDate: '2026-10-15', issuanceTime: '',
        outlooks: { tornado: [['2%', []]], categorical: [['MRGL', []]] },
        discussion: { mode: 'diy', validStart: '', validEnd: '', forecasterName: 'Storm Fan', diyContent: 'Day one thinking' },
      },
      {
        day: 2, validDate: '2026-10-16', issueDate: '2026-10-15', issuanceTime: '', outlooks: {},
        lowProbabilityOutlooks: ['tornado'],
        discussion: {
          mode: 'guided', validStart: '', validEnd: '', forecasterName: 'Storm Fan',
          guidedContent: { synopsis: 'Quiet day', meteorologicalSetup: '', severeWeatherExpectations: '', timing: '', regionalBreakdown: '', additionalConsiderations: '' },
        },
      },
    ],
  },
};

const respond = (status: number, body: unknown = {}) => {
  global.fetch = jest.fn().mockResolvedValue({ status, ok: status < 400, json: () => Promise.resolve(body) }) as unknown as typeof fetch;
};

const renderViewer = () => render(
  <MemoryRouter initialEntries={['/share/abc']}>
    <Routes><Route path="share/:shareId" element={<SharedForecastPage />} /></Routes>
  </MemoryRouter>
);

// A meta tag has no role or text for Testing Library to query.
// eslint-disable-next-line testing-library/no-node-access
const robots = () => document.head.querySelector('meta[name="robots"]')?.getAttribute('content');

describe('SharedForecastPage', () => {
  const originalFetch = global.fetch;
  beforeEach(() => jest.mocked(trackEvent).mockClear());
  afterEach(() => { global.fetch = originalFetch; });

  test('shows a whole Mesoscale discussion without day choices', async () => {
    respond(200, { share: { ...share, snapshot: {
      schemaVersion: 1, workspaceId: 'mesoscale', areas: [{ title: 'West', hazard: 'Wind', confidence: 0,
        validStart: '2026-10-15T12:00:00Z', validEnd: '2026-10-15T18:00:00Z' }], discussion: 'Gusts',
    } } });
    renderViewer();
    expect(await screen.findByText('Gusts')).toBeInTheDocument();
    expect(screen.getByText('Wind, 0% confidence')).toBeInTheDocument();
    expect(screen.getByText(/Forecast by Storm Fan/)).toBeInTheDocument();
    expect(screen.queryByText('Day 1')).toBeNull();
  });

  test('disables reporting while the request is pending', async () => {
    respond(200, { share });
    renderViewer();
    const button = await screen.findByRole('button', { name: 'Report link' });
    jest.mocked(global.fetch).mockReturnValueOnce(new Promise<Response>(() => {}));
    await userEvent.click(button);
    expect(button).toBeDisabled();
  });

  test('clears a failed report on retry and keeps it clear after success', async () => {
    respond(200, { share });
    renderViewer();
    const button = await screen.findByRole('button', { name: 'Report link' });
    respond(500);
    await userEvent.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not send');
    let finish!: (response: Response) => void;
    jest.mocked(global.fetch).mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve; }));
    await userEvent.click(button);
    expect(screen.queryByRole('alert')).toBeNull();
    finish({ ok: true } as Response);
    expect(await screen.findByText(/Report received/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('shows the forecast as an unofficial user forecast with its author and discussion', async () => {
    respond(200, { share });
    renderViewer();

    expect(await screen.findByText('map day 1 categorical')).toBeInTheDocument();
    expect(screen.getByText(/Forecast by Storm Fan/)).toBeInTheDocument();
    expect(screen.getByText(/not an official outlook/i)).toBeInTheDocument();
    expect(screen.getByText('Day one thinking')).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledWith('/api/shares/abc', expect.anything());
    expect(trackEvent).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith('share_link_opened');
  });

  test('switches between shared outlooks and days', async () => {
    respond(200, { share });
    renderViewer();

    await userEvent.click(await screen.findByRole('button', { name: 'Tornado' }));
    expect(screen.getByText('map day 1 tornado')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Day 2' }));
    expect(screen.getByRole('button', { name: 'Day 2' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('map day 2 tornado')).toBeInTheDocument();
    expect(screen.getByText(/below the lowest outlook threshold/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Synopsis' })).toBeInTheDocument();
    expect(screen.getByText('Quiet day')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Timing' })).not.toBeInTheDocument();
  });

  test('shows one unavailable state for a link that cannot be read', async () => {
    respond(404);
    renderViewer();

    expect(await screen.findByRole('heading', { name: /no longer available/i })).toBeInTheDocument();
    expect(trackEvent).toHaveBeenCalledWith('share_link_unavailable');
  });

  test('offers a retry after a temporary failure, without reporting the link as gone', async () => {
    respond(429);
    renderViewer();

    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(trackEvent).not.toHaveBeenCalled();
    respond(200, { share });
    await userEvent.click(retry);
    expect(await screen.findByText('map day 1 categorical')).toBeInTheDocument();
  });

  test('asks search engines not to index the page', async () => {
    respond(200, { share });
    const view = renderViewer();

    expect(await screen.findByText('map day 1 categorical')).toBeInTheDocument();
    expect(robots()).toBe('noindex, nofollow');
    view.unmount();
    expect(robots()).toBeUndefined();
  });
});
