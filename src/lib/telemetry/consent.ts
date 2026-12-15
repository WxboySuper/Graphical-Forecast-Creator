import { useCallback, useEffect, useState } from 'react';

export type TelemetryConsent = 'granted' | 'denied' | 'unset';
import { broadcastTelemetryConsentChange, TELEMETRY_CONSENT_EVENT } from './consentBroadcast';

export const TELEMETRY_CONSENT_KEY = 'gfc-telemetry-consent';
export { TELEMETRY_CONSENT_EVENT };
const LEGACY_CONSENT_KEY = 'gfc-analytics-enabled';
let failedStorageConsent: TelemetryConsent | null = null;

// skipcq: JS-D1001
const isTelemetryConsent = (value: string | null): value is TelemetryConsent =>
  value === 'granted' || value === 'denied' || value === 'unset';

// skipcq: JS-D1001
const canReadBrowserStorage = (): boolean => typeof localStorage !== 'undefined';

// skipcq: JS-D1001
const readCurrentConsent = (): TelemetryConsent | null => {
  if (!canReadBrowserStorage()) return null;
  const stored = localStorage.getItem(TELEMETRY_CONSENT_KEY);
  return isTelemetryConsent(stored) ? stored : null;
};

// skipcq: JS-D1001
const migrateLegacyConsent = (): TelemetryConsent => {
  const legacy = localStorage.getItem(LEGACY_CONSENT_KEY);
  if (legacy === null) return 'unset';
  const migrated: TelemetryConsent = legacy === 'true' ? 'unset' : 'denied';
  if (migrated !== 'unset') localStorage.setItem(TELEMETRY_CONSENT_KEY, migrated);
  localStorage.removeItem(LEGACY_CONSENT_KEY);
  return migrated;
};

// skipcq: JS-D1001
export const getTelemetryConsent = (): TelemetryConsent => {
  if (failedStorageConsent) return failedStorageConsent;
  try {
    return readCurrentConsent() ?? migrateLegacyConsent();
  } catch {
    return 'unset';
  }
};

// skipcq: JS-D1001
const isWritableConsent = (value: unknown): value is TelemetryConsent =>
  value === 'granted' || value === 'denied' || value === 'unset';

/** Persists telemetry consent to localStorage and notifies listeners in this tab. */
export const setTelemetryConsent = (value: TelemetryConsent): void => {
  if (!isWritableConsent(value)) return;
  try {
    localStorage.setItem(TELEMETRY_CONSENT_KEY, value);
    localStorage.removeItem(LEGACY_CONSENT_KEY);
    failedStorageConsent = null;
    broadcastTelemetryConsentChange();
  } catch {
    failedStorageConsent = value === 'granted' ? 'unset' : value;
  }
};

// skipcq: JS-D1001
const isConsentStorageEvent = (key: string | null): boolean =>
  key === TELEMETRY_CONSENT_KEY || key === LEGACY_CONSENT_KEY || key === null;

/** Tracks telemetry consent and syncs across tabs plus same-tab custom events. */
export const useTelemetryConsent = (): [TelemetryConsent, (value: TelemetryConsent) => void] => {
  const [state, setState] = useState<TelemetryConsent>(() => getTelemetryConsent());
  const updateState = useCallback((value: TelemetryConsent) => {
    setTelemetryConsent(value);
    setState(getTelemetryConsent());
  }, []);

  useEffect(() => {
    // skipcq: JS-D1001
    const syncFromStorage = (event: StorageEvent) => {
      if (!isConsentStorageEvent(event.key)) return;
      failedStorageConsent = null;
      setState(getTelemetryConsent());
    };
    // skipcq: JS-D1001
    const syncLocal = () => {
      failedStorageConsent = null;
      setState(getTelemetryConsent());
    };
    window.addEventListener('storage', syncFromStorage);
    window.addEventListener(TELEMETRY_CONSENT_EVENT, syncLocal);
    return () => {
      window.removeEventListener('storage', syncFromStorage);
      window.removeEventListener(TELEMETRY_CONSENT_EVENT, syncLocal);
    };
  }, []);

  return [state, updateState];
};
