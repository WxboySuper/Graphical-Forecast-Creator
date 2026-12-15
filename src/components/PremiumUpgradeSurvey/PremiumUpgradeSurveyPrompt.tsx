/**
 * One-time survey for paying Premium users. Submits through the feedback service
 * with a dedicated category and persists seen/dismissed state per account.
 */
import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { useAuth } from '../../auth/AuthProvider';
import { useEntitlement } from '../../billing/EntitlementProvider';
import {
  FEEDBACK_MIN_LENGTH,
  isFeedbackEnabled,
  PREMIUM_UPGRADE_SURVEY_CATEGORY,
} from '../../config/feedback';
import { FeedbackSubmitError, submitFeedback } from '../../lib/feedbackClient';
import { getTelemetryConsent } from '../../lib/telemetry';
import {
  getPremiumUpgradeSurveyStatus,
  isPremiumUpgradeSurveyGraceActive,
  PREMIUM_UPGRADE_SURVEY_GRACE_MS,
  setPremiumUpgradeSurveyStatus,
  startPremiumUpgradeSurveyGrace,
} from '../../lib/premiumUpgradeSurveyState';
import { Dialog, DialogContent } from '../ui/dialog';
import PremiumUpgradeSurveyForm from './PremiumUpgradeSurveyForm';

export interface PremiumUpgradeSurveyPromptProps {
  /** True while another blocking modal or overlay should take precedence. */
  blocked: boolean;
}

/** Tracks in-session upgrades and opens a short grace window. */
function useUpgradeGraceWatcher(
  userId: string | undefined,
  premiumActive: boolean,
  entitlementLoading: boolean,
): void {
  const previousPremium = useRef<boolean | undefined>(undefined);

  useEffect(() => {
    if (!userId || entitlementLoading) return;
    const wasPremium = previousPremium.current;
    previousPremium.current = premiumActive;
    if (wasPremium === false && premiumActive) {
      startPremiumUpgradeSurveyGrace(userId, Date.now() + PREMIUM_UPGRADE_SURVEY_GRACE_MS);
    }
  }, [entitlementLoading, premiumActive, userId]);
}

/** Premium-only, once-per-account survey prompt. */
export const PremiumUpgradeSurveyPrompt: React.FC<PremiumUpgradeSurveyPromptProps> = ({ blocked }) => {
  const { status, user } = useAuth();
  const { premiumActive, entitlementStatus } = useEntitlement();
  const location = useLocation();
  const userId = user?.uid;
  const signedIn = status === 'signed_in' && Boolean(user);
  const entitlementLoading = entitlementStatus === 'loading';
  useUpgradeGraceWatcher(userId, premiumActive, entitlementLoading);
  const [resolved, setResolved] = useState(false);

  const eligible =
    !resolved
    && isFeedbackEnabled()
    && !blocked
    && !entitlementLoading
    && signedIn
    && Boolean(userId)
    && premiumActive
    && getTelemetryConsent() !== 'unset'
    && !isPremiumUpgradeSurveyGraceActive(userId)
    && getPremiumUpgradeSurveyStatus(userId) === 'pending';

  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (eligible) {
      const timer = window.setTimeout(() => setOpen(true), 400);
      return () => window.clearTimeout(timer);
    }
    setOpen(false);
    return undefined;
  }, [eligible]);

  /** Persists dismissal and closes the dialog. */
  const dismiss = (): void => {
    if (userId) setPremiumUpgradeSurveyStatus(userId, 'dismissed');
    setResolved(true);
    setOpen(false);
  };

  /** Radix dialog open change; closing counts as dismiss. */
  function handleOpenChange(next: boolean): void {
    if (!next) dismiss();
    else setOpen(true);
  }

  const trimmedLength = message.trim().length;
  const canSubmit = signedIn && Boolean(user) && !sending && trimmedLength >= FEEDBACK_MIN_LENGTH;

  /** Posts the answer through the shared feedback client. */
  const submit = async (): Promise<void> => {
    if (!user || !userId || !canSubmit) return;
    setSending(true);
    setError(null);
    try {
      await submitFeedback(user, {
        category: PREMIUM_UPGRADE_SURVEY_CATEGORY,
        message,
        contactOk: false,
        page: location.pathname,
      });
      setPremiumUpgradeSurveyStatus(userId, 'submitted');
      setResolved(true);
      setOpen(false);
    } catch (err) {
      setError(
        err instanceof FeedbackSubmitError
          ? err.message
          : 'Feedback could not be sent right now. Please try again.',
      );
    } finally {
      setSending(false);
    }
  };

  if (!eligible && !open) return null;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <PremiumUpgradeSurveyForm
          message={message}
          onMessageChange={setMessage}
          onDismiss={dismiss}
          onSubmit={() => {
            submit().catch(() => undefined);
          }}
          canSubmit={canSubmit}
          sending={sending}
          error={error}
        />
      </DialogContent>
    </Dialog>
  );
};

export default PremiumUpgradeSurveyPrompt;