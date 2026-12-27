'use strict';

/**
 * Decides whether an account already holds a subscription that a new Checkout
 * would duplicate. Used by both billing backends (VPS and Cloudflare Worker).
 *
 * Stored `billingStatus` mirrors Stripe's subscription status. Only the
 * statuses Stripe can still bill or recover count as live, so sentinel values
 * never block checkout by themselves.
 *
 * The account migration writes `pending_verification` to every moved account,
 * free ones included. It blocks only when a subscription ID came with it,
 * because that subscription may still be live and is not yet verified.
 */
const LIVE_BILLING_STATUSES = new Set(['active', 'trialing', 'past_due', 'unpaid', 'paused', 'incomplete']);

const LIVE_SUBSCRIPTION_MESSAGE = 'You already have a subscription. Open Manage Subscription to change it.';

/** True when the stored entitlement shows a subscription that has not ended. */
const hasLiveSubscription = (entitlement) => LIVE_BILLING_STATUSES.has(entitlement?.billingStatus)
  || (entitlement?.billingStatus === 'pending_verification' && Boolean(entitlement.stripeSubscriptionId));

module.exports = { LIVE_SUBSCRIPTION_MESSAGE, hasLiveSubscription };
