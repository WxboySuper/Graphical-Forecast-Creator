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

const isSurveyUiBlocked = (input: PremiumUpgradeSurveyEligibilityInput): boolean =>
  input.resolved || input.blocked || input.entitlementLoading;

const isSurveyAudience = (input: PremiumUpgradeSurveyEligibilityInput): boolean =>
  Boolean(input.signedIn && input.userId && input.paidPremium);

const isSurveyPendingForUser = (userId: string | undefined): boolean =>
  getPremiumUpgradeSurveyStatus(userId) === 'pending';

/** Returns whether the one-time Premium upgrade survey should be offered. */
export const isPremiumUpgradeSurveyEligible = (input: PremiumUpgradeSurveyEligibilityInput): boolean =>
  !isSurveyUiBlocked(input)
  && isFeedbackEnabled()
  && isSurveyAudience(input)
  && !isPremiumUpgradeSurveyGraceActive(input.userId)
  && isSurveyPendingForUser(input.userId);