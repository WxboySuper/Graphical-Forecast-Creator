/**
 * Shared lapse rule for Premium cloud features. Premium has lapsed when it is off and a
 * subscription has existed. The Clerk worker reports effectiveSource 'none' once a
 * subscription ends, so the subscription record is the signal. An abandoned checkout
 * can leave a Stripe customer with no subscription, so it never counts as lapsed.
 */
export interface PremiumLapseInput {
  premiumActive: boolean;
  effectiveSource: 'stripe' | 'beta_override' | 'none';
  hasSubscriptionHistory: boolean;
}

export const isPremiumLapsed = ({ premiumActive, effectiveSource, hasSubscriptionHistory }: PremiumLapseInput): boolean =>
  !premiumActive && (effectiveSource === 'stripe' || hasSubscriptionHistory);
