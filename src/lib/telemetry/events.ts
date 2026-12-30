import { getDesktopBridge, getClientPlatform } from '../../desktop/desktopBridge';
import { getTelemetryConsent } from './consent';
import { TELEMETRY_CONSENT_EVENT } from './consentBroadcast';
import { postTelemetry } from './network';

export const TELEMETRY_EVENTS = [
  'page_view', 'forecast_created', 'first_shape_drawn', 'forecast_exported', 'forecast_shared',
  'forecast_saved_cloud', 'mesoscale_layer_opened', 'mesoscale_workspace_opened', 'winter_workspace_opened',
  'winter_cloud_saved', 'winter_cloud_opened',
  'winter_window_created', 'winter_area_drawn', 'winter_exported', 'winter_sample_loaded', 'winter_layout_used',
  'winter_window_updated', 'winter_window_deleted', 'winter_timeline_updated', 'winter_timeline_deleted',
  'verification_used', 'map_layer_changed', 'premium_feature_used', 'error_shown',
  'autosave_conflict_shown', 'autosave_conflict_resolved',
  'year_in_forecasting_opened', 'year_in_forecasting_last_scene_reached', 'year_in_forecasting_guess',
  'year_in_forecasting_voice_switched', 'year_in_forecasting_card_downloaded',
  'share_link_created', 'share_link_revoked', 'share_link_cap_reached',
  'share_link_opened', 'share_link_unavailable',
  'desktop_launch', 'account_activity_viewed',
] as const;

export type TelemetryEvent = (typeof TELEMETRY_EVENTS)[number];
const eventSet = new Set<string>(TELEMETRY_EVENTS);
const DETAIL_PATTERN = /^[A-Za-z0-9 _:./-]{1,80}$/;
const DESKTOP_LAUNCH_SESSION_KEY = 'gfc-desktop-launch-counted';

export const isAllowedTelemetryEvent = (event: unknown): event is TelemetryEvent =>
  typeof event === 'string' && eventSet.has(event);

export const isSafeTelemetryDetail = (detail: unknown): detail is string =>
  typeof detail === 'string' && DETAIL_PATTERN.test(detail);

const getAppVersion = (): string =>
  typeof __GFC_APP_VERSION__ === 'string' ? __GFC_APP_VERSION__ : 'unknown';

declare const __GFC_APP_VERSION__: string;

/**
 * The platform rides in the query string, not the body. The Worker routes by path, so one that predates
 * the marker ignores it and still accepts the event. Browser requests add nothing, so they stay byte-for-byte as before.
 */
const eventPath = (): string => {
  const platform = getClientPlatform();
  return platform === 'web' ? '/v1/event' : `/v1/event?platform=${platform}`;
};

export const trackEvent = (event: TelemetryEvent, detail?: string): void => {
  if (getTelemetryConsent() !== 'granted') return;
  if (!isAllowedTelemetryEvent(event)) return;
  if (detail !== undefined && !isSafeTelemetryDetail(detail)) return;

  const payload: { event: TelemetryEvent; detail?: string; version: string } = {
    event,
    version: getAppVersion(),
  };
  if (detail !== undefined) payload.detail = detail;
  postTelemetry(eventPath(), JSON.stringify(payload));
};

const hasCountedDesktopLaunch = (): boolean => {
  try {
    return sessionStorage.getItem(DESKTOP_LAUNCH_SESSION_KEY) === '1';
  } catch {
    return false;
  }
};

const markDesktopLaunchCounted = (): void => {
  try {
    sessionStorage.setItem(DESKTOP_LAUNCH_SESSION_KEY, '1');
  } catch {
    // Without storage a reload may count again; that is the only effect.
  }
};

let waitingForConsent = false;

/** Runs `recordDesktopLaunch` again once this window's consent becomes granted, then stops listening. */
const waitForConsentToCountLaunch = (): void => {
  if (waitingForConsent) return;
  waitingForConsent = true;
  const onConsentChange = (): void => {
    if (getTelemetryConsent() !== 'granted') return;
    window.removeEventListener(TELEMETRY_CONSENT_EVENT, onConsentChange);
    waitingForConsent = false;
    recordDesktopLaunch();
  };
  window.addEventListener(TELEMETRY_CONSENT_EVENT, onConsentChange);
};

/**
 * Counts one `desktop_launch` per desktop window session, under the same consent as every other
 * feature event. The browser never sends it, and a reload in the same window does not count again.
 * When consent is still unset, the launch waits for this window's consent change and counts then.
 */
export const recordDesktopLaunch = (): void => {
  if (!getDesktopBridge() || hasCountedDesktopLaunch()) return;
  if (getTelemetryConsent() !== 'granted') {
    waitForConsentToCountLaunch();
    return;
  }
  markDesktopLaunchCounted();
  trackEvent('desktop_launch');
};
