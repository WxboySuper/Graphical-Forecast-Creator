'use strict';

const { resolveFlag } = require('./lib/flags');
const DAY = 86400;
const TRIAL_DAYS = 30;
const USED = 'This account or verified email already used a Premium trial. You can still subscribe normally.';
const VERIFY = 'Verify your email before starting a Premium trial.';
const PENDING = 'A trial checkout is already open. Finish it or try again after it expires.';

const premiumTrialEnabled = (env) => env.PREMIUM_TRIAL_ENABLED === 'true' || (env.PREMIUM_TRIAL_ENABLED === undefined
  && resolveFlag('premiumTrial', env.SERVER_TARGET) === true);
const trialChoice = (env, value) => premiumTrialEnabled(env) && ['no_card', 'with_card'].includes(value);
const normalizeTrialEmail = (email) => typeof email === 'string' ? email.trim().toLowerCase() : '';

function trialCheckoutParams(choice, reservationId) {
  return {
    payment_method_collection: choice === 'with_card' ? 'always' : 'if_required',
    subscription_data: {
      trial_period_days: TRIAL_DAYS,
      trial_settings: { end_behavior: { missing_payment_method: 'pause' } },
      metadata: { gfcTrial: reservationId },
    },
  };
}

function trialEndUnix(subscription) {
  return subscription?.metadata?.gfcTrial && Number.isFinite(subscription.trial_end) ? subscription.trial_end : null;
}

function trialCardSession(subscription, returnUrl) {
  return {
    mode: 'setup',
    customer: subscription.customer,
    currency: subscription.currency,
    success_url: returnUrl,
    cancel_url: returnUrl,
    metadata: { gfcTrialCard: subscription.id },
  };
}

/** The signed setup-session webhook supplies the Stripe customer and saved method. */
async function applyTrialCard(session, stripe) {
  const id = session.metadata?.gfcTrialCard;
  if (session.mode !== 'setup' || !id || !session.setup_intent) return;
  const subscription = await stripe.getSubscription(id);
  if (!trialEndUnix(subscription) || subscription.customer !== session.customer) return;
  if (!['trialing', 'paused'].includes(subscription.status)) return;
  const intent = await stripe.getSetupIntent(session.setup_intent);
  if (intent.status !== 'succeeded' || intent.customer !== session.customer || !intent.payment_method) {
    throw new Error('Trial payment method setup has not completed.');
  }
  await stripe.updateSubscription(id, { default_payment_method: intent.payment_method }, `trial-card:${session.id}`);
  if (subscription.status === 'paused') {
    const resumed = await stripe.resumeSubscription(id, `trial-resume:${session.id}`);
    if (resumed.status === 'paused' && resumed.latest_invoice) {
      const invoice = await stripe.getInvoice(resumed.latest_invoice);
      if (invoice.status === 'open') {
        await stripe.payInvoice(invoice.id, intent.payment_method, `trial-payment:${session.id}`);
      }
    }
  }
}

function existingSubscriptionTrial(metadata, now) {
  return {
    trial_end: now + TRIAL_DAYS * DAY,
    proration_behavior: 'none',
    trial_settings: { end_behavior: { missing_payment_method: 'pause' } },
    metadata,
  };
}

module.exports = {
  USED, VERIFY, PENDING, premiumTrialEnabled, trialChoice, normalizeTrialEmail,
  trialCheckoutParams, trialEndUnix, trialCardSession, applyTrialCard, existingSubscriptionTrial,
};
