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

/** Returns whether the one-time Premium upgrade survey should be offered. */
export function isPremiumUpgradeSurveyEligible(input: PremiumUpgradeSurveyEligibilityInput): boolean {
  const previewOverride = input.previewOverride === true;
  if (input.blocked || input.entitlementLoading) return false;
  if (!previewOverride && input.resolved) return false;
  if (!isFeedbackEnabled()) return false;
  if (!input.signedIn || !input.userId) return false;
  if (!previewOverride && !input.paidPremium) return false;
  if (isPremiumUpgradeSurveyGraceActive(input.userId)) return false;
  if (previewOverride) return input.graceEpoch >= 0;
  return getPremiumUpgradeSurveyStatus(input.userId) === 'pending' && input.graceEpoch >= 0;
}