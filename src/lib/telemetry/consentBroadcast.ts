/** DOM event name for same-tab telemetry consent updates (storage events are cross-tab only). */
export const TELEMETRY_CONSENT_EVENT = 'gfc-telemetry-consent';

/** Notifies in-tab listeners after `setTelemetryConsent` writes local storage. */
export function broadcastTelemetryConsentChange(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(TELEMETRY_CONSENT_EVENT));
}