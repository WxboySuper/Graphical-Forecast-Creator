import { isFeedbackEnabled } from '../../config/feedback';
import {
  getPremiumUpgradeSurveyStatus,
  isPremiumUpgradeSurveyGraceActive,
} from '../../lib/premiumUpgradeSurveyState';

export interface PremiumUpgradeSurveyEligibilityInput {
  resolved: boolean;
  blocked: boolean;
  entitlementLoading: boolean;
  signedIn: boolean;
  userId?: string;
  paidPremium: boolean;
  /**
   * Client-side preview opt-in for this browser. When true, the paid-plan and
   * already-resolved/dismissed checks are waived. Sign-in, blocking, loading,
   * feedback-flag, and grace checks still apply.
   */
  previewOverride?: boolean;
  /** Bumped when post-upgrade grace is written or expires so callers re-read sessionStorage. */
  graceEpoch: number;
}

/**
 * Checks the paid-plan and already-answered conditions after the sign-in,
 * blocking, loading, feedback-flag, and grace checks pass. Preview mode
 * waives both conditions checked here.
 */
function isSurveyReadyForUser(input: PremiumUpgradeSurveyEligibilityInput): boolean {
  if (input.previewOverride === true) return input.graceEpoch >= 0;
  if (input.resolved || !input.paidPremium) return false;
  return getPremiumUpgradeSurveyStatus(input.userId) === 'pending' && input.graceEpoch >= 0;
}

/** Returns whether the one-time Premium upgrade survey should be offered. */
export function isPremiumUpgradeSurveyEligible(input: PremiumUpgradeSurveyEligibilityInput): boolean {
  if (input.blocked || input.entitlementLoading) return false;
  if (!isFeedbackEnabled()) return false;
  if (!input.signedIn || !input.userId) return false;
  if (isPremiumUpgradeSurveyGraceActive(input.userId)) return false;
  return isSurveyReadyForUser(input);
}