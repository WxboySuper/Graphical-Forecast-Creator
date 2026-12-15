import { isFeedbackEnabled } from '../../config/feedback';
import { getTelemetryConsent } from '../../lib/telemetry';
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
  premiumActive: boolean;
}

const hasPremiumSurveyAudience = (
  signedIn: boolean,
  userId: string | undefined,
  premiumActive: boolean,
): userId is string => Boolean(signedIn && userId && premiumActive);

/** Returns whether the one-time Premium upgrade survey should be offered. */
export const isPremiumUpgradeSurveyEligible = (input: PremiumUpgradeSurveyEligibilityInput): boolean => {
  if (input.resolved || input.blocked || input.entitlementLoading) return false;
  if (!isFeedbackEnabled()) return false;
  if (!hasPremiumSurveyAudience(input.signedIn, input.userId, input.premiumActive)) return false;
  if (getTelemetryConsent() === 'unset') return false;
  if (isPremiumUpgradeSurveyGraceActive(input.userId)) return false;
  return getPremiumUpgradeSurveyStatus(input.userId) === 'pending';
};