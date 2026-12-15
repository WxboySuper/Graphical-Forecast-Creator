import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import type { User } from 'firebase/auth';
import {
  FEEDBACK_MAX_LENGTH,
  FEEDBACK_MIN_LENGTH,
  PREMIUM_UPGRADE_SURVEY_CATEGORY,
} from '../../config/feedback';
import { FeedbackSubmitError, submitFeedback } from '../../lib/feedbackClient';
import {
  getPremiumUpgradeSurveyStatusKey,
  setPremiumUpgradeSurveyStatus,
} from '../../lib/premiumUpgradeSurveyState';
import { isPremiumUpgradeSurveyEligible } from './premiumUpgradeSurveyEligibility';
import { usePremiumSurveyPreviewOverride } from './usePremiumSurveyPreviewOverride';
import { usePremiumUpgradeSurveyGrace } from './premiumUpgradeSurveyGrace';

interface UsePremiumUpgradeSurveyArgs {
  blocked: boolean;
  signedIn: boolean;
  user: User | null | undefined;
  userId: string | undefined;
  paidPremium: boolean;
  premiumActive: boolean;
  entitlementLoading: boolean;
}

export interface PremiumUpgradeSurveyController {
  open: boolean;
  message: string;
  setMessage: (value: string) => void;
  canSubmit: boolean;
  sending: boolean;
  error: string | null;
  handleOpenChange: (next: boolean) => void;
  /** Records a permanent dismissal ("Don't ask again") and closes the survey. */
  handleDismiss: () => void;
  /** Closes the survey for now without recording a dismissal, so it can be offered again later. */
  handleDefer: () => void;
  submit: () => void;
}

/** Suffix added to preview answers from non-paying accounts so survey results can exclude them. */
const PREVIEW_SUBMISSION_TAG = ' [Premium survey preview]';

/** Returns the message to send, tagging preview answers submitted without paid Premium. */
function toSurveySubmissionMessage(message: string, previewOverride: boolean, paidPremium: boolean): string {
  if (!previewOverride || paidPremium) return message;
  const answer = message.trim().slice(0, FEEDBACK_MAX_LENGTH - PREVIEW_SUBMISSION_TAG.length).trimEnd();
  return `${answer}${PREVIEW_SUBMISSION_TAG}`;
}

interface SurveySubmitArgs {
  generationRef: { current: number };
  generation: number;
  sendingUserRef: { current: string | null };
  user: User;
  userId: string;
  message: string;
  page: string;
  setSending: (value: boolean) => void;
  setError: (value: string | null) => void;
  setResolved: (value: boolean) => void;
  setOpen: (value: boolean) => void;
}

/** Sends the survey answer, applying completion state only when this account is still current. */
async function runSurveySubmit(args: SurveySubmitArgs): Promise<void> {
  const { generationRef, generation, sendingUserRef, user, userId, message, page, setSending, setError, setResolved, setOpen } = args;
  const isCurrent = () => generationRef.current === generation;
  try {
    await submitFeedback(user, {
      category: PREMIUM_UPGRADE_SURVEY_CATEGORY,
      message,
      contactOk: false,
      page,
    });
    setPremiumUpgradeSurveyStatus(userId, 'submitted');
    if (isCurrent()) {
      setResolved(true);
      setOpen(false);
    }
  } catch (err: unknown) {
    if (isCurrent()) {
      setError(
        err instanceof FeedbackSubmitError
          ? err.message
          : 'Feedback could not be sent right now. Please try again.',
      );
    }
  } finally {
    if (sendingUserRef.current === userId) sendingUserRef.current = null;
    if (isCurrent()) setSending(false);
  }
}

/** State and actions for the Premium upgrade survey dialog. */
export function usePremiumUpgradeSurvey({
  blocked,
  signedIn,
  user,
  userId,
  paidPremium,
  premiumActive,
  entitlementLoading,
}: UsePremiumUpgradeSurveyArgs): PremiumUpgradeSurveyController | null {
  const graceEpoch = usePremiumUpgradeSurveyGrace(
    userId,
    premiumActive,
    paidPremium,
    entitlementLoading,
  );

  const location = useLocation();
  const previewOverride = usePremiumSurveyPreviewOverride();
  const [resolved, setResolved] = useState(false);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusEpoch, setStatusEpoch] = useState(0);
  const submitGenerationRef = useRef(0);
  // User id with a submit in flight. Set synchronously so a rapid second submit cannot duplicate the entry.
  const sendingUserRef = useRef<string | null>(null);

  useEffect(() => {
    // Invalidate submit callbacks from a previous account so they cannot close or mark errors on this form.
    submitGenerationRef.current += 1;
    sendingUserRef.current = null;
    setResolved(false);
    setOpen(false);
    setMessage('');
    setSending(false);
    setError(null);
  }, [userId]);

  // Another tab answering the survey writes this account's status key; refresh eligibility here.
  useEffect(() => {
    if (!userId) return undefined;
    const statusKey = getPremiumUpgradeSurveyStatusKey(userId);
    const syncStatus = (event: StorageEvent) => {
      if (event.key === statusKey) setStatusEpoch((value) => value + 1);
    };
    window.addEventListener('storage', syncStatus);
    // skipcq: JS-0045 -- React effects intentionally return cleanup callbacks.
    return () => window.removeEventListener('storage', syncStatus);
  }, [userId]);

  const eligible = useMemo(
    () => isPremiumUpgradeSurveyEligible({
      resolved,
      blocked,
      entitlementLoading,
      signedIn,
      userId,
      paidPremium,
      previewOverride,
      graceEpoch,
    }),
    // statusEpoch only invalidates the memo so eligibility re-reads localStorage after another tab writes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [blocked, entitlementLoading, graceEpoch, paidPremium, previewOverride, resolved, signedIn, statusEpoch, userId],
  );

  useEffect(() => {
    if (!eligible) {
      setOpen(false);
      return undefined;
    }
    const timer = window.setTimeout(() => setOpen(true), 400);
    // skipcq: JS-0045 -- React effects intentionally return cleanup callbacks.
    return () => window.clearTimeout(timer);
  }, [eligible, userId]);

  const trimmedLength = message.trim().length;
  const hasAuth = Boolean(user && userId && signedIn);
  const canSubmit = hasAuth && !sending && trimmedLength >= FEEDBACK_MIN_LENGTH;

  if (!eligible) return null;

  return {
    open: eligible && open,
    message,
    setMessage,
    canSubmit,
    sending,
    error,
    handleOpenChange: (next: boolean) => {
      // Uncontrolled closes (X button, Escape, overlay click) defer like Not now; only Don't ask again dismisses.
      setOpen(next);
    },
    handleDismiss: () => {
      if (userId) setPremiumUpgradeSurveyStatus(userId, 'dismissed');
      setResolved(true);
      setOpen(false);
    },
    handleDefer: () => {
      setOpen(false);
    },
    submit: () => {
      if (!canSubmit) return;
      if (!user || !userId) return;
      if (sendingUserRef.current) return;
      sendingUserRef.current = userId;
      const generation = submitGenerationRef.current;
      setSending(true);
      setError(null);
      void runSurveySubmit({
        generationRef: submitGenerationRef,
        generation,
        sendingUserRef,
        user,
        userId,
        message: toSurveySubmissionMessage(message, previewOverride, paidPremium),
        page: location.pathname,
        setSending,
        setError,
        setResolved,
        setOpen,
      });
    },
  };
}