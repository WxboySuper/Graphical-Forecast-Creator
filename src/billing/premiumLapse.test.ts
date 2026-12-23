/**
 * Premium lapse rule tests. Lapsed means Premium is off and a subscription has existed,
 * whichever backend reports it.
 */
import { isPremiumLapsed } from './premiumLapse';

describe('isPremiumLapsed', () => {
  test('is not lapsed while Premium is active', () => {
    expect(isPremiumLapsed({ premiumActive: true, effectiveSource: 'stripe', hasSubscriptionHistory: true })).toBe(false);
  });

  test('is lapsed when the Clerk worker reports no source after a subscription existed', () => {
    expect(isPremiumLapsed({ premiumActive: false, effectiveSource: 'none', hasSubscriptionHistory: true })).toBe(true);
  });

  test('is lapsed for a Stripe-sourced entitlement that is no longer active', () => {
    expect(isPremiumLapsed({ premiumActive: false, effectiveSource: 'stripe', hasSubscriptionHistory: false })).toBe(true);
  });

  test('is not lapsed for an abandoned checkout or a Premium-never account', () => {
    expect(isPremiumLapsed({ premiumActive: false, effectiveSource: 'none', hasSubscriptionHistory: false })).toBe(false);
  });
});
