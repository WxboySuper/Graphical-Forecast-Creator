import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import type { AuthBackendUser } from '../../auth/AuthBackend';
import {
  FEEDBACK_MIN_LENGTH,
  PREMIUM_UPGRADE_SURVEY_CATEGORY,
} from '../../config/feedback';
import { FeedbackSubmitError, submitFeedback } from '../../lib/feedbackClient';
import {
  PREMIUM_UPGRADE_SURVEY_GRACE_MS,
  setPremiumUpgradeSurveyStatus,
  startPremiumUpgradeSurveyGrace,
} from '../../lib/premiumUpgradeSurveyState';
import { isPremiumUpgradeSurveyEligible } from './premiumUpgradeSurveyEligibility';

interface UsePremiumUpgradeSurveyArgs {
  blocked: boolean;
  signedIn: boolean;
  user: AuthBackendUser | null | undefined;
  userId: string | undefined;
  premiumActive: boolean;
  entitlementLoading: boolean;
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

export interface PremiumUpgradeSurveyController {
  open: boolean;
  message: string;
  setMessage: (value: string) => void;
  canSubmit: boolean;
  sending: boolean;
  error: string | null;
  handleOpenChange: (next: boolean) => void;
  submit: () => void;
}

/** State and actions for the Premium upgrade survey dialog. */
export function usePremiumUpgradeSurvey({
  blocked,
  signedIn,
  user,
  userId,
  premiumActive,
  entitlementLoading,
}: UsePremiumUpgradeSurveyArgs): PremiumUpgradeSurveyController | null {
  useUpgradeGraceWatcher(userId, premiumActive, entitlementLoading);
  const location = useLocation();
  const [resolved, setResolved] = useState(false);
  const eligible = isPremiumUpgradeSurveyEligible({
    resolved,
    blocked,
    entitlementLoading,
    signedIn,
    userId,
    premiumActive,
  });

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

  const dismiss = (): void => {
    if (userId) setPremiumUpgradeSurveyStatus(userId, 'dismissed');
    setResolved(true);
    setOpen(false);
  };

  const trimmedLength = message.trim().length;
  const canSubmit = Boolean(user && userId) && signedIn && !sending && trimmedLength >= FEEDBACK_MIN_LENGTH;

  const runSubmit = async (): Promise<void> => {
    if (!canSubmit) return;
    if (!user || !userId) return;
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

  return {
    open,
    message,
    setMessage,
    canSubmit,
    sending,
    error,
    handleOpenChange: (next: boolean) => {
      if (!next) dismiss();
      else setOpen(true);
    },
    submit: () => {
      runSubmit().catch(() => undefined);
    },
  };
}