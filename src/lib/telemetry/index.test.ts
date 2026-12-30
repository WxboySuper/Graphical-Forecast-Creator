import { getTelemetryConsent, isAllowedTelemetryEvent, pageNameForPath, pingDailyActive, pingVisit, recordDesktopLaunch, setTelemetryConsent, TELEMETRY_CONSENT_KEY, trackEvent, useTelemetryConsent } from './index';
import type { GfcDesktopBridge } from '../../desktop/desktopBridge';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { User } from 'firebase/auth';

const fetchMock = jest.fn().mockResolvedValue({ ok: true });
const appVersion = globalThis as typeof globalThis & { __GFC_APP_VERSION__?: string };

beforeEach(() => {
  setTelemetryConsent('unset');
  localStorage.clear();
  fetchMock.mockClear();
  globalThis.fetch = fetchMock;
  appVersion.__GFC_APP_VERSION__ = '2.0.0';
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterEach(() => {
  Reflect.deleteProperty(appVersion, '__GFC_APP_VERSION__');
});

test('keeps opt-in events silent until consent is granted', () => {
  trackEvent('forecast_created');
  trackEvent('first_shape_drawn');
  trackEvent('mesoscale_workspace_opened', 'mesoscale');
  expect(fetchMock).not.toHaveBeenCalled();
  setTelemetryConsent('denied');
  trackEvent('forecast_created');
  trackEvent('first_shape_drawn');
  trackEvent('mesoscale_workspace_opened', 'mesoscale');
  expect(fetchMock).not.toHaveBeenCalled();
});

test('sends new telemetry events only after consent is granted', () => {
  expect(isAllowedTelemetryEvent('first_shape_drawn')).toBe(true);
  expect(isAllowedTelemetryEvent('mesoscale_workspace_opened')).toBe(true);
  expect(isAllowedTelemetryEvent('winter_workspace_opened')).toBe(true);
  expect(isAllowedTelemetryEvent('winter_window_created')).toBe(true);
  expect(isAllowedTelemetryEvent('winter_area_drawn')).toBe(true);
  expect(isAllowedTelemetryEvent('winter_window_updated')).toBe(true);
  expect(isAllowedTelemetryEvent('winter_window_deleted')).toBe(true);
  expect(isAllowedTelemetryEvent('winter_timeline_updated')).toBe(true);
  expect(isAllowedTelemetryEvent('winter_timeline_deleted')).toBe(true);
  expect(isAllowedTelemetryEvent('winter_exported')).toBe(true);
  expect(isAllowedTelemetryEvent('winter_sample_loaded')).toBe(true);
  expect(isAllowedTelemetryEvent('winter_layout_used')).toBe(true);
  expect(isAllowedTelemetryEvent('year_in_forecasting_opened')).toBe(true);
  expect(isAllowedTelemetryEvent('account_activity_viewed')).toBe(true);
  expect(isAllowedTelemetryEvent('year_in_forecasting_last_scene_reached')).toBe(true);
  expect(isAllowedTelemetryEvent('year_in_forecasting_guess')).toBe(true);
  expect(isAllowedTelemetryEvent('year_in_forecasting_voice_switched')).toBe(true);
  expect(isAllowedTelemetryEvent('year_in_forecasting_card_downloaded')).toBe(true);
  setTelemetryConsent('granted');
  trackEvent('first_shape_drawn');
  trackEvent('mesoscale_workspace_opened', 'mesoscale');
  expect(fetchMock).toHaveBeenNthCalledWith(1, 'https://telemetry.gfcweather.com/v1/event', expect.objectContaining({ body: JSON.stringify({ event: 'first_shape_drawn', version: '2.0.0' }) }));
  expect(fetchMock).toHaveBeenNthCalledWith(2, 'https://telemetry.gfcweather.com/v1/event', expect.objectContaining({ body: JSON.stringify({ event: 'mesoscale_workspace_opened', version: '2.0.0', detail: 'mesoscale' }) }));
});

test('resets an old opt-in, preserves an opt-out, and leaves unanswered consent unset', () => {
  localStorage.setItem('gfc-analytics-enabled', 'true');
  expect(getTelemetryConsent()).toBe('unset');
  expect(localStorage.getItem(TELEMETRY_CONSENT_KEY)).toBeNull();
  expect(localStorage.getItem('gfc-analytics-enabled')).toBeNull();
  localStorage.clear();
  localStorage.setItem('gfc-analytics-enabled', 'false');
  expect(getTelemetryConsent()).toBe('denied');
  expect(localStorage.getItem(TELEMETRY_CONSENT_KEY)).toBe('denied');
  expect(localStorage.getItem('gfc-analytics-enabled')).toBeNull();
  localStorage.clear();
  expect(getTelemetryConsent()).toBe('unset');
});

test('syncs consent changes from another tab', () => {
  const { result } = renderHook(() => useTelemetryConsent());
  localStorage.setItem(TELEMETRY_CONSENT_KEY, 'granted');
  act(() => window.dispatchEvent(new StorageEvent('storage', { key: TELEMETRY_CONSENT_KEY })));
  expect(result.current[0]).toBe('granted');
});

test('syncs consent changes in the same tab when another component updates storage', () => {
  const { result } = renderHook(() => useTelemetryConsent());
  act(() => setTelemetryConsent('denied'));
  expect(result.current[0]).toBe('denied');
});

test('sends only allowlisted event, short safe detail and app version', () => {
  setTelemetryConsent('granted');
  trackEvent('page_view', 'forecast');
  expect(fetchMock).toHaveBeenCalledWith('https://telemetry.gfcweather.com/v1/event', expect.objectContaining({
    method: 'POST', keepalive: true, credentials: 'omit',
    body: JSON.stringify({ event: 'page_view', version: '2.0.0', detail: 'forecast' }),
  }));
});

test('rejects unsupported events and unsafe details without attaching arbitrary fields', () => {
  setTelemetryConsent('granted');
  trackEvent('workflow_complete' as never);
  trackEvent('page_view', 'forecast?uid=abc');
  trackEvent('page_view', { event: 'error_shown', uid: 'private-user' } as never);
  expect(fetchMock).not.toHaveBeenCalled();
});

test('omits cookies and user identity from daily active telemetry and stores only the successful day', async () => {
  const user = { uid: 'private-user-id', getIdToken: jest.fn().mockResolvedValue('firebase-token') } as unknown as User;
  pingDailyActive(user);
  pingDailyActive(user);
  await waitFor(() => expect(localStorage.getItem('gfc-telemetry-active-day')).toMatch(/^\d{4}-\d{2}-\d{2}$/));
  expect(user.getIdToken).toHaveBeenCalledTimes(1);
  expect(fetchMock).toHaveBeenCalledWith('https://telemetry.gfcweather.com/v1/active', expect.objectContaining({
    method: 'POST', keepalive: true, credentials: 'omit', body: undefined,
    headers: { Authorization: 'Bearer firebase-token' },
  }));
  expect(localStorage.getItem('gfc-telemetry-active-day')).not.toContain('private-user-id');
});

test('retries daily active telemetry when token acquisition fails', async () => {
  const getIdToken = jest.fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce('firebase-token');
  const user = { getIdToken } as unknown as User;

  pingDailyActive(user);
  await waitFor(() => {
    pingDailyActive(user);
    expect(getIdToken).toHaveBeenCalledTimes(2);
  });
  await waitFor(() => expect(localStorage.getItem('gfc-telemetry-active-day')).toMatch(/^\d{4}-\d{2}-\d{2}$/));

  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test('retries daily active telemetry when the Worker request fails', async () => {
  fetchMock.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true });
  const user = { getIdToken: jest.fn().mockResolvedValue('firebase-token') } as unknown as User;

  pingDailyActive(user);
  await waitFor(() => {
    pingDailyActive(user);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  await waitFor(() => expect(localStorage.getItem('gfc-telemetry-active-day')).toMatch(/^\d{4}-\d{2}-\d{2}$/));

  expect(localStorage.getItem('gfc-telemetry-active-day')).not.toContain('private-user-id');
});

test('normalizes routes to names and never exposes path parameters', () => {
  expect(pageNameForPath('/forecast/secret-cycle-id?token=secret')).toBe('forecast');
  expect(pageNameForPath('/forecast/mesoscale')).toBe('mesoscale');
});

test('sends one consent-free visit ping per page load', () => {
  pingVisit();
  pingVisit();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock).toHaveBeenCalledWith('https://telemetry.gfcweather.com/v1/visit', expect.objectContaining({
    method: 'POST', keepalive: true, credentials: 'omit', body: undefined,
  }));
});

test('swallows synchronous and asynchronous transport failures', async () => {
  setTelemetryConsent('granted');
  fetchMock.mockRejectedValueOnce(new Error('offline'));
  expect(() => trackEvent('forecast_created')).not.toThrow();
  await Promise.resolve();
  fetchMock.mockImplementationOnce(() => { throw new Error('offline'); });
  expect(() => trackEvent('forecast_created')).not.toThrow();
});

test('local development builds never send telemetry to the real service', async () => {
  const scope = globalThis as unknown as { __GFC_DEV_MODE__?: boolean };
  const previous = scope.__GFC_DEV_MODE__;
  scope.__GFC_DEV_MODE__ = true;
  try {
    setTelemetryConsent('granted');
    trackEvent('page_view', 'home');
    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
  } finally {
    scope.__GFC_DEV_MODE__ = previous;
  }
});

describe('desktop app telemetry', () => {
  const desktopBridge = (platform: string): GfcDesktopBridge => ({
    platform,
    showAppMenu: jest.fn(),
    setTitleBarTheme: jest.fn(),
    onCommand: jest.fn(() => () => undefined),
  });

  beforeEach(() => {
    sessionStorage.clear();
    appVersion.__GFC_APP_VERSION__ = '2.0.0';
  });

  afterEach(() => {
    delete window.gfcDesktop;
  });

  test('is an allowed opt-in event', () => {
    expect(isAllowedTelemetryEvent('desktop_launch')).toBe(true);
  });

  test('tags desktop events with a platform query marker and leaves browser events unchanged', () => {
    setTelemetryConsent('granted');
    window.gfcDesktop = desktopBridge('linux');
    trackEvent('first_shape_drawn');
    delete window.gfcDesktop;
    trackEvent('first_shape_drawn');
    expect(fetchMock).toHaveBeenNthCalledWith(1, 'https://telemetry.gfcweather.com/v1/event?platform=desktop-linux', expect.objectContaining({ body: JSON.stringify({ event: 'first_shape_drawn', version: '2.0.0' }) }));
    expect(fetchMock).toHaveBeenNthCalledWith(2, 'https://telemetry.gfcweather.com/v1/event', expect.objectContaining({ body: JSON.stringify({ event: 'first_shape_drawn', version: '2.0.0' }) }));
  });

  test('counts the launch when the user allows telemetry after the app opened', () => {
    window.gfcDesktop = desktopBridge('win32');
    recordDesktopLaunch();
    expect(fetchMock).not.toHaveBeenCalled();

    setTelemetryConsent('granted');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('https://telemetry.gfcweather.com/v1/event?platform=desktop-windows', expect.objectContaining({ body: JSON.stringify({ event: 'desktop_launch', version: '2.0.0' }) }));

    recordDesktopLaunch();
    setTelemetryConsent('granted');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('counts one desktop launch per window, only with consent, and never in the browser', () => {
    recordDesktopLaunch();
    expect(fetchMock).not.toHaveBeenCalled();

    window.gfcDesktop = desktopBridge('win32');
    recordDesktopLaunch();
    expect(fetchMock).not.toHaveBeenCalled();

    setTelemetryConsent('granted');
    recordDesktopLaunch();
    recordDesktopLaunch();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('https://telemetry.gfcweather.com/v1/event?platform=desktop-windows', expect.objectContaining({ body: JSON.stringify({ event: 'desktop_launch', version: '2.0.0' }) }));
  });
});
