/**
 * One-time survey for paying Premium users. Submits through the feedback service
 * with a dedicated category and persists seen/dismissed state per account.
 */
import React from 'react';
import { useAuth } from '../../auth/AuthProvider';
import { useEntitlement } from '../../billing/EntitlementProvider';
import { Dialog, DialogContent } from '../ui/dialog';
import PremiumUpgradeSurveyForm from './PremiumUpgradeSurveyForm';
import { usePremiumUpgradeSurvey } from './usePremiumUpgradeSurvey';

export interface PremiumUpgradeSurveyPromptProps {
  /** True while another blocking modal or overlay should take precedence. */
  blocked: boolean;
}

/** Premium-only, once-per-account survey prompt. */
export const PremiumUpgradeSurveyPrompt: React.FC<PremiumUpgradeSurveyPromptProps> = ({ blocked }) => {
  const { status, user } = useAuth();
  const { premiumActive, entitlementStatus, effectiveSource } = useEntitlement();
  const paidPremium = premiumActive && effectiveSource === 'stripe';
  const survey = usePremiumUpgradeSurvey({
    blocked,
    signedIn: status === 'signed_in' && Boolean(user),
    user,
    userId: user?.uid,
    paidPremium,
    premiumActive,
    entitlementLoading: entitlementStatus === 'loading',
  });

  if (!survey) return null;

  return (
    <Dialog open={survey.open} onOpenChange={survey.handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <PremiumUpgradeSurveyForm
          message={survey.message}
          onMessageChange={survey.setMessage}
          onDismiss={() => survey.handleOpenChange(false)}
          onDefer={survey.handleDefer}
          onSubmit={survey.submit}
          canSubmit={survey.canSubmit}
          sending={survey.sending}
          error={survey.error}
        />
      </DialogContent>
    </Dialog>
  );
};

export default PremiumUpgradeSurveyPrompt;