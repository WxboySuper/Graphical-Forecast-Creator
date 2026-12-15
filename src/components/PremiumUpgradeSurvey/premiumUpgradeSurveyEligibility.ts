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

/** Returns whether the one-time Premium upgrade survey should be offered. */
export const isPremiumUpgradeSurveyEligible = ({
  resolved,
  blocked,
  entitlementLoading,
  signedIn,
  userId,
  premiumActive,
}: PremiumUpgradeSurveyEligibilityInput): boolean => {
  if (resolved || blocked || entitlementLoading) return false;
  if (!isFeedbackEnabled() || !signedIn || !userId || !premiumActive) return false;
  if (getTelemetryConsent() === 'unset') return false;
  if (isPremiumUpgradeSurveyGraceActive(userId)) return false;
  return getPremiumUpgradeSurveyStatus(userId) === 'pending';
};