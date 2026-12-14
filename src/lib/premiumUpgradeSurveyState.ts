/**
 * Per-account state for the one-time Premium upgrade survey prompt.
 * Status is stored in localStorage keyed by user id so it follows the account
 * across browsers once each device has answered, without expanding Firestore settings.
 */

export type PremiumUpgradeSurveyStatus = 'pending' | 'dismissed' | 'submitted';

const STATUS_PREFIX = 'gfc-premium-upgrade-survey:';
const GRACE_PREFIX = 'gfc-premium-upgrade-survey-grace:';

export const PREMIUM_UPGRADE_SURVEY_GRACE_MS = 5 * 60 * 1000;

const statusKey = (userId: string): string => `${STATUS_PREFIX}${userId}`;
const graceKey = (userId: string): string => `${GRACE_PREFIX}${userId}`;

const readStoredStatus = (userId: string): PremiumUpgradeSurveyStatus => {
  try {
    const stored = localStorage.getItem(statusKey(userId));
    if (stored === 'dismissed' || stored === 'submitted') return stored;
  } catch {
    /* storage unavailable */
  }
  return 'pending';
};

/** Returns whether this account has already dismissed or submitted the survey. */
export const getPremiumUpgradeSurveyStatus = (userId: string | undefined): PremiumUpgradeSurveyStatus | null => {
  if (!userId) return null;
  return readStoredStatus(userId);
};

/** Persists dismissal or submission for this account on this browser. */
export const setPremiumUpgradeSurveyStatus = (
  userId: string,
  status: Exclude<PremiumUpgradeSurveyStatus, 'pending'>,
): void => {
  try {
    localStorage.setItem(statusKey(userId), status);
  } catch {
    /* storage unavailable */
  }
};

/** Starts a post-upgrade grace window so checkout is not interrupted in-session. */
export const startPremiumUpgradeSurveyGrace = (userId: string, untilMs: number): void => {
  try {
    sessionStorage.setItem(graceKey(userId), String(untilMs));
  } catch {
    /* storage unavailable */
  }
};

/** True while the user recently became Premium in this browser session. */
export const isPremiumUpgradeSurveyGraceActive = (userId: string | undefined): boolean => {
  if (!userId) return false;
  try {
    const until = sessionStorage.getItem(graceKey(userId));
    if (!until) return false;
    return Date.now() < Number(until);
  } catch {
    return false;
  }
};