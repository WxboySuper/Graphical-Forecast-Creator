/**
 * Alert-banner test suite. Verifies configuration loading, visibility, dismissal,
 * scheduling, and error handling for the site-wide alert component.
 */
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import AlertBanner from './AlertBanner';

const renderBanner = () =>
  render(
    <MemoryRouter>
      <AlertBanner />
    </MemoryRouter>,
  );

class MockResizeObserver {
  static instance: MockResizeObserver | null = null;
  callback: ResizeObserverCallback;
  disconnected = false;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    MockResizeObserver.instance = this;
  }

  observe() {}

  disconnect() {
    this.disconnected = true;
  }

  trigger() {
    this.callback([], this as unknown as ResizeObserver);
  }
}

describe('AlertBanner', () => {
  const mockBannerFetch = (config: unknown, ok = true) => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok,
      json: () => Promise.resolve(config),
    });
  };

  beforeEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
    global.fetch = jest.fn();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('renders alert when enabled', async () => {
    mockBannerFetch({
      enabled: true,
      message: 'Test Alert',
      type: 'warning',
      dismissible: true,
    });

    renderBanner();

    expect(await screen.findByText('Test Alert')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveClass('alert-banner--warning');
  });

  test('renders internal link CTA', async () => {
    mockBannerFetch({
      enabled: true,
      message: 'v1.6 is live',
      type: 'info',
      dismissible: true,
      linkUrl: '/updates',
      linkLabel: "What's new",
    });

    renderBanner();
    await waitFor(() => expect(screen.getByRole('link', { name: "What's new" })).toHaveAttribute('href', '/updates'));
  });

  test('hides banner before startsAt', async () => {
    let resolveConfig!: (config: unknown) => void;
    const configPromise = new Promise<unknown>((resolve) => {
      resolveConfig = resolve;
    });
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: () => configPromise,
    });

    renderBanner();

    await act(async () => {
      resolveConfig({
        enabled: true,
        message: 'Future alert',
        type: 'info',
        dismissible: true,
        startsAt: '2099-01-01T00:00:00.000Z',
      });
      await configPromise;
    });

    expect(screen.queryByText('Future alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  test('updates visibility at schedule boundaries', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-09-10T12:00:00.000Z'));
    mockBannerFetch({
      enabled: true,
      message: 'Scheduled alert',
      type: 'info',
      dismissible: true,
      startsAt: '2026-09-10T12:00:01.000Z',
      expiresAt: '2026-09-10T12:00:02.000Z',
    });

    renderBanner();
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });
    expect(screen.getByText('Scheduled alert')).toBeInTheDocument();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    jest.useRealTimers();
  });

  test('hides the previous alert when a replacement load fails', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({
        enabled: true,
        message: 'Old alert',
        type: 'info',
        dismissible: true,
      }),
    });
    (global.fetch as jest.Mock).mockRejectedValueOnce(new Error('Fetch failed'));

    const view = render(
      <MemoryRouter>
        <AlertBanner configPath="/old-alert.json" />
      </MemoryRouter>,
    );
    expect(await screen.findByText('Old alert')).toBeInTheDocument();

    view.rerender(
      <MemoryRouter>
        <AlertBanner configPath="/new-alert.json" />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
  });

  it.each([
    ['remains hidden when disabled', { enabled: false, message: 'Hidden', type: 'info', dismissible: true }, true],
    ['remains hidden on fetch failure', new Error('Fetch failed'), false],
    ['handles non-ok response', null, null],
  ])('%s', async (_name, config, ok) => {
    if (config instanceof Error) {
      (global.fetch as jest.Mock).mockRejectedValue(config);
    } else if (config === null) {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: false });
    } else {
      mockBannerFetch(config, ok ?? true);
    }

    renderBanner();

    await waitFor(() => {
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });
  });

  test('can be dismissed', async () => {
    mockBannerFetch({
      enabled: true,
      message: 'Dismiss me',
      type: 'error',
      dismissible: true,
    });

    renderBanner();

    expect(await screen.findByText('Dismiss me')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Dismiss alert'));
    expect(screen.queryByText('Dismiss me')).not.toBeInTheDocument();
  });

  test('does not render unsafe javascript banner links', async () => {
    mockBannerFetch({
      enabled: true,
      message: 'Click me',
      type: 'info',
      dismissible: true,
      linkUrl: 'javascript:alert(1)',
      linkLabel: 'Bad link',
    });

    renderBanner();

    expect(await screen.findByText('Click me')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Bad link' })).not.toBeInTheDocument();
  });

  test('is not dismissible when dismissible is false', async () => {
    mockBannerFetch({
      enabled: true,
      message: 'Permanent',
      type: 'info',
      dismissible: false,
    });

    renderBanner();

    expect(await screen.findByText('Permanent')).toBeInTheDocument();
    expect(screen.queryByLabelText('Dismiss alert')).not.toBeInTheDocument();
  });

  test('publishes its height once loaded and clears it on dismissal', async () => {
    mockBannerFetch({ enabled: true, message: 'Tall', type: 'info', dismissible: true });
    const rect = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ height: 44 } as DOMRect);
    const height = () => document.documentElement.style.getPropertyValue('--alert-banner-height');

    renderBanner();
    await waitFor(() => expect(height()).toBe('44px'));

    fireEvent.click(screen.getByLabelText('Dismiss alert'));
    expect(height()).toBe('0px');
    rect.mockRestore();
  });

  test('updates its published height on resize and disconnects on unmount', async () => {
    mockBannerFetch({ enabled: true, message: 'Wrap me', type: 'info', dismissible: true });
    let bannerHeight = 44;
    const rect = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => ({ height: bannerHeight }) as DOMRect,
    );
    (global as unknown as { ResizeObserver: typeof ResizeObserver }).ResizeObserver =
      MockResizeObserver as unknown as typeof ResizeObserver;

    const view = renderBanner();
    await waitFor(() => expect(document.documentElement.style.getPropertyValue('--alert-banner-height')).toBe('44px'));

    const observer = MockResizeObserver.instance;
    expect(observer).not.toBeNull();
    bannerHeight = 72;
    act(() => observer?.trigger());
    expect(document.documentElement.style.getPropertyValue('--alert-banner-height')).toBe('72px');

    view.unmount();
    expect(observer?.disconnected).toBe(true);
    rect.mockRestore();
    delete (global as unknown as { ResizeObserver?: unknown }).ResizeObserver;
  });
});
