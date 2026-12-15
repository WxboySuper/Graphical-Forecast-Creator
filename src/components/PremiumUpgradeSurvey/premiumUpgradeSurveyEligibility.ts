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

function isSurveyUiBlocked(input: PremiumUpgradeSurveyEligibilityInput): boolean {
  return input.resolved || input.blocked || input.entitlementLoading;
}

function isSurveyAudience(input: PremiumUpgradeSurveyEligibilityInput): boolean {
  return Boolean(input.signedIn && input.userId && input.paidPremium);
}

function isSurveyPendingForUser(userId: string | undefined): boolean {
  return getPremiumUpgradeSurveyStatus(userId) === 'pending';
}

/** Returns whether the one-time Premium upgrade survey should be offered. */
export function isPremiumUpgradeSurveyEligible(input: PremiumUpgradeSurveyEligibilityInput): boolean {
  return !isSurveyUiBlocked(input)
    && isFeedbackEnabled()
    && isSurveyAudience(input)
    && !isPremiumUpgradeSurveyGraceActive(input.userId)
    && isSurveyPendingForUser(input.userId);
}