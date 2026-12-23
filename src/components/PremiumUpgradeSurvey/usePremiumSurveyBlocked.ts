import { useEffect, useMemo, useState } from 'react';
import { getTelemetryConsent } from '../../lib/telemetry';
import { TELEMETRY_CONSENT_EVENT } from '../../lib/telemetry/consentBroadcast';

interface PremiumSurveyBlockers {
  showFeedback: boolean;
  showDocumentation: boolean;
  showTermsViewer: boolean;
  showPrivacyViewer: boolean;
  showUsageData: boolean;
}

/** True while another modal or the telemetry consent prompt should run before the upgrade survey. */
export const usePremiumSurveyBlocked = ({
  showFeedback,
  showDocumentation,
  showTermsViewer,
  showPrivacyViewer,
  showUsageData,
}: PremiumSurveyBlockers): boolean => {
  const [telemetryConsent, setTelemetryConsent] = useState(() => getTelemetryConsent());

  useEffect(() => {
    // skipcq: JS-D1001
    const sync = () => setTelemetryConsent(getTelemetryConsent());
    window.addEventListener('storage', sync);
    window.addEventListener(TELEMETRY_CONSENT_EVENT, sync);
    // skipcq: JS-0045 -- React effects intentionally return cleanup callbacks.
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener(TELEMETRY_CONSENT_EVENT, sync);
    };
  }, []);

  return useMemo(
    () =>
      showFeedback
      || showDocumentation
      || showTermsViewer
      || showPrivacyViewer
      || showUsageData
      || telemetryConsent === 'unset',
    [showDocumentation, showFeedback, showPrivacyViewer, showTermsViewer, showUsageData, telemetryConsent],
  );
};