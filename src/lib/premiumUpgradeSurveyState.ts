/**
 * Per-account state for the one-time Premium upgrade survey prompt.
 * Status is stored in localStorage keyed by user id so it follows the account
 * across browsers once each device has answered, without expanding Firestore settings.
 */

export type PremiumUpgradeSurveyStatus = 'pending' | 'dismissed' | 'submitted';

const STATUS_PREFIX = 'gfc-premium-upgrade-survey:';
const GRACE_PREFIX = 'gfc-premium-upgrade-survey-grace:';

/** localStorage key that opts this browser in to previewing the survey. */
export const PREMIUM_UPGRADE_SURVEY_PREVIEW_KEY = 'gfc.premiumSurvey.preview';

/** One-time URL parameter that enables preview mode and is stripped after use. */
export const PREMIUM_UPGRADE_SURVEY_PREVIEW_PARAM = 'premiumSurveyPreview';

/** True when this browser opted in to previewing the survey with the preview key set to `1`. */
export const isPremiumUpgradeSurveyPreviewEnabled = (): boolean => {
  try {
    return localStorage.getItem(PREMIUM_UPGRADE_SURVEY_PREVIEW_KEY) === '1';
  } catch {
    return false;
  }
};

/**
 * Stores the preview opt-in from `?premiumSurveyPreview=1` and removes the parameter.
 * Returns true when the parameter was present and consumed.
 */
export const consumePremiumUpgradeSurveyPreviewParam = (): boolean => {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get(PREMIUM_UPGRADE_SURVEY_PREVIEW_PARAM) !== '1') return false;
    url.searchParams.delete(PREMIUM_UPGRADE_SURVEY_PREVIEW_PARAM);
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    try {
      localStorage.setItem(PREMIUM_UPGRADE_SURVEY_PREVIEW_KEY, '1');
    } catch {
      /* storage unavailable */
    }
    return true;
  } catch {
    return false;
  }
};

export const PREMIUM_UPGRADE_SURVEY_GRACE_MS = 5 * 60 * 1000;

/** localStorage key holding one account's survey status. */
export const getPremiumUpgradeSurveyStatusKey = (userId: string): string => `${STATUS_PREFIX}${userId}`;

/** True when dismiss/submit state can be stored for this browser session. */
export const canPersistPremiumUpgradeSurveyStatus = (): boolean => {
  try {
    const probe = `${STATUS_PREFIX}__probe__`;
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
};

/** Returns whether this account has already dismissed or submitted the survey. */
export const getPremiumUpgradeSurveyStatus = (userId: string | undefined): PremiumUpgradeSurveyStatus | null => {
  if (!userId || !canPersistPremiumUpgradeSurveyStatus()) return null;
  try {
    const stored = localStorage.getItem(getPremiumUpgradeSurveyStatusKey(userId));
    if (stored === 'dismissed' || stored === 'submitted') return stored;
  } catch {
    return null;
  }
  return 'pending';
};

/** Persists dismissal or submission for this account on this browser. */
export const setPremiumUpgradeSurveyStatus = (
  userId: string,
  status: Exclude<PremiumUpgradeSurveyStatus, 'pending'>,
): void => {
  try {
    localStorage.setItem(getPremiumUpgradeSurveyStatusKey(userId), status);
  } catch {
    /* storage unavailable */
  }
};

/** Starts a post-upgrade grace window so checkout is not interrupted in-session. */
export const startPremiumUpgradeSurveyGrace = (userId: string, untilMs: number): void => {
  try {
    sessionStorage.setItem(`${GRACE_PREFIX}${userId}`, String(untilMs));
  } catch {
    /* storage unavailable */
  }
};

/** Clears the post-upgrade grace marker for this account in the current session. */
export const clearPremiumUpgradeSurveyGrace = (userId: string | undefined): void => {
  if (!userId) return;
  try {
    sessionStorage.removeItem(`${GRACE_PREFIX}${userId}`);
  } catch {
    /* storage unavailable */
  }
};

/** Returns the grace window end time in ms, or null when none is stored. */
export const readPremiumUpgradeSurveyGraceUntilMs = (userId: string | undefined): number | null => {
  if (!userId) return null;
  try {
    const until = sessionStorage.getItem(`${GRACE_PREFIX}${userId}`);
    if (!until) return null;
    const untilMs = Number(until);
    return Number.isFinite(untilMs) ? untilMs : null;
  } catch {
    return null;
  }
};

/** True while the user recently became Premium in this browser session. */
export const isPremiumUpgradeSurveyGraceActive = (userId: string | undefined): boolean => {
  const untilMs = readPremiumUpgradeSurveyGraceUntilMs(userId);
  if (untilMs === null) return false;
  return Date.now() < untilMs;
};