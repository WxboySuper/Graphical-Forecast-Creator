import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import type { AuthBackendUser } from '../../auth/AuthBackend';
import {
  FEEDBACK_MAX_LENGTH,
  FEEDBACK_MIN_LENGTH,
  PREMIUM_UPGRADE_SURVEY_CATEGORY,
} from '../../config/feedback';
import { FeedbackSubmitError, submitFeedback } from '../../lib/feedbackClient';
import { getPremiumUpgradeSurveyStatusKey, setPremiumUpgradeSurveyStatus } from '../../lib/premiumUpgradeSurveyState';
import { isPremiumUpgradeSurveyEligible } from './premiumUpgradeSurveyEligibility';
import { usePremiumSurveyPreviewOverride } from './usePremiumSurveyPreviewOverride';
import { usePremiumUpgradeSurveyGrace } from './premiumUpgradeSurveyGrace';

interface UsePremiumUpgradeSurveyArgs {
  blocked: boolean;
  signedIn: boolean;
  user: AuthBackendUser | null | undefined;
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
  // User id with a submit in flight. Set synchronously so a rapid second submit cannot duplicate the entry.
  const sendingUserRef = useRef<string | null>(null);
  const submitGenerationRef = useRef(0);
  // Kept per account so another account's submit or typing cannot hide this account's failure.
  const submitAttemptsRef = useRef(new Map<string, number>());
  const editedSinceSubmitRef = useRef(new Set<string>());
  const currentUserIdRef = useRef(userId);
  const [statusEpoch, setStatusEpoch] = useState(0);

  useLayoutEffect(() => {
    currentUserIdRef.current = userId;
  }, [userId]);

  useEffect(() => {
    submitGenerationRef.current += 1;
    sendingUserRef.current = null;
    setResolved(false);
    setOpen(false);
    setMessage('');
    setSending(false);
    setError(null);
  }, [userId]);

  useEffect(() => {
    if (!userId) return undefined;
    const key = getPremiumUpgradeSurveyStatusKey(userId);
    const onStorage = (event: StorageEvent) => { if (event.key === key) setStatusEpoch((epoch) => epoch + 1); };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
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
      graceEpoch: graceEpoch + statusEpoch,
    }),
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
    setMessage: (value: string) => {
      if (userId) editedSinceSubmitRef.current.add(userId);
      setMessage(value);
    },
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
      if (!canSubmit || !user || !userId) return;
      if (sendingUserRef.current) return;
      sendingUserRef.current = userId;
      const generation = submitGenerationRef.current;
      const attempt = (submitAttemptsRef.current.get(userId) ?? 0) + 1;
      submitAttemptsRef.current.set(userId, attempt);
      editedSinceSubmitRef.current.delete(userId);
      const submittedMessage = message;
      setSending(true);
      setError(null);
      submitFeedback(user, {
        category: PREMIUM_UPGRADE_SURVEY_CATEGORY,
        message: toSurveySubmissionMessage(message, previewOverride, paidPremium),
        contactOk: false,
        page: location.pathname,
      })
        .then(() => {
          setPremiumUpgradeSurveyStatus(userId, 'submitted');
          setStatusEpoch((epoch) => epoch + 1);
          if (currentUserIdRef.current !== userId) return;
          setResolved(true);
          setOpen(false);
        })
        .catch((err: unknown) => {
          if (currentUserIdRef.current !== userId || submitAttemptsRef.current.get(userId) !== attempt) return;
          // Restore the answer unless the user has edited it since.
          if (!editedSinceSubmitRef.current.has(userId)) setMessage(submittedMessage);
          setError(
            err instanceof FeedbackSubmitError
              ? err.message
              : 'Feedback could not be sent right now. Please try again.',
          );
        })
        .finally(() => {
          if (sendingUserRef.current === userId && submitGenerationRef.current === generation) sendingUserRef.current = null;
          if (submitGenerationRef.current === generation) setSending(false);
        });
    },
  };
}
