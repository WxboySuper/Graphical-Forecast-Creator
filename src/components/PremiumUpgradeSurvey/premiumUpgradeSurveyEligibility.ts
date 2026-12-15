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
}

/** Returns whether the one-time Premium upgrade survey should be offered. */
export function isPremiumUpgradeSurveyEligible(input: PremiumUpgradeSurveyEligibilityInput): boolean {
  if (input.resolved || input.blocked || input.entitlementLoading) return false;
  if (!isFeedbackEnabled()) return false;
  if (!input.signedIn || !input.userId || !input.paidPremium) return false;
  if (isPremiumUpgradeSurveyGraceActive(input.userId)) return false;
  return getPremiumUpgradeSurveyStatus(input.userId) === 'pending';
}