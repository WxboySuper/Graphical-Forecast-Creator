import { useEffect, useState } from 'react';
import {
  consumePremiumUpgradeSurveyPreviewParam,
  isPremiumUpgradeSurveyPreviewEnabled,
} from '../../lib/premiumUpgradeSurveyState';

/** Reads the browser preview opt-in and applies a one-time preview URL parameter on mount. */
export function usePremiumSurveyPreviewOverride(): boolean {
  const [previewOverride, setPreviewOverride] = useState<boolean>(() => isPremiumUpgradeSurveyPreviewEnabled());

  useEffect(() => {
    if (consumePremiumUpgradeSurveyPreviewParam()) {
      setPreviewOverride(isPremiumUpgradeSurveyPreviewEnabled());
    }
  }, []);

  return previewOverride;
}
