import { useMemo } from 'react';
import { useTelemetryConsent } from '../../lib/telemetry';

interface PremiumSurveyBlockers {
  showFeedback: boolean;
  showDocumentation: boolean;
  showTermsViewer: boolean;
  showPrivacyViewer: boolean;
}

/** True while another modal or the telemetry consent prompt should run before the upgrade survey. */
export const usePremiumSurveyBlocked = ({
  showFeedback,
  showDocumentation,
  showTermsViewer,
  showPrivacyViewer,
}: PremiumSurveyBlockers): boolean => {
  const [telemetryConsent] = useTelemetryConsent();
  return useMemo(
    () =>
      showFeedback
      || showDocumentation
      || showTermsViewer
      || showPrivacyViewer
      || telemetryConsent === 'unset',
    [showDocumentation, showFeedback, showPrivacyViewer, showTermsViewer, telemetryConsent],
  );
};