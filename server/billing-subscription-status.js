'use strict';

/**
 * Decides whether an account already holds a subscription that a new Checkout
 * would duplicate. Used by both billing backends (VPS and Cloudflare Worker).
 *
 * Stored `billingStatus` mirrors Stripe's subscription status. Stripe only
 * ends a subscription in `canceled` or `incomplete_expired`, so every other
 * status keeps a subscription Stripe can still bill or recover (active,
 * trialing, past_due, unpaid, paused, incomplete). `inactive` is the baseline
 * for accounts that never subscribed. A missing status means no live data
 * and never blocks checkout.
 */
const ENDED_OR_NONE_BILLING_STATUSES = new Set(['inactive', 'canceled', 'incomplete_expired']);

const LIVE_SUBSCRIPTION_MESSAGE = 'You already have a subscription. Open Manage Subscription to change it.';

/** True when the stored entitlement shows a subscription that has not ended. */
const hasLiveSubscription = (entitlement) => typeof entitlement?.billingStatus === 'string'
  && !ENDED_OR_NONE_BILLING_STATUSES.has(entitlement.billingStatus);

module.exports = { LIVE_SUBSCRIPTION_MESSAGE, hasLiveSubscription };
