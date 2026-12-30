'use strict';

const trial = require('./premium-trial');

function createTrialOperation({ checkout, choice, id, now, subscription }) {
  const terms = trial.trialCheckoutParams(choice, id);
  const metadata = { ...checkout.metadata, gfcTrial: id };
  if (subscription) return {
    kind: 'existing',
    subscriptionId: subscription.id,
    params: trial.existingSubscriptionTrial(metadata, now),
  };
  return {
    kind: 'checkout',
    params: {
      ...checkout, ...terms, metadata, expires_at: now + 2 * 3600,
      subscription_data: { ...terms.subscription_data, metadata },
    },
  };
}

async function executeTrialOperation({ record, id, accountId, email, choice, stripe, consume, release }) {
  if (record.startedSubscription) return { status: 409, error: trial.USED };
  if (record.accountId !== accountId || record.email !== email) {
    return { status: 409, error: trial.PENDING };
  }
  const { kind, params, subscriptionId } = record.operation;
  const key = `gfc-trial:${record.id}`;
  if (kind === 'existing') {
    if (choice === 'with_card') return { status: 400, error: 'Start the trial on your current subscription. You can update your card in Manage Subscription.' };
    const current = await stripe.getSubscription(subscriptionId);
    const subscription = current.metadata?.gfcTrial === record.id
      ? current : await stripe.updateSubscription(subscriptionId, params, key);
    await consume(subscription);
    return { trialStarted: true };
  }
  let created;
  try {
    created = await stripe.createCheckout(params, key);
  } catch (error) {
    // An expired timestamp is a Stripe validation failure. A successful
    // creation under the same key would have returned the original Session.
    const keyMayHaveExpired = Date.now() / 1000 >= params.expires_at + 22 * 3600;
    if (error?.param !== 'expires_at' || keyMayHaveExpired) throw error;
    await release({ metadata: params.metadata });
    return { status: 409, error: 'Your previous trial checkout expired. Choose a trial option again.' };
  }
  const session = record.id === id ? created : await stripe.getCheckout(created.id);
  if (session.status === 'expired') {
    await release(session);
    return { status: 409, error: 'Your previous trial checkout expired. Choose a trial option again.' };
  }
  if (session.status === 'complete') {
    if (session.subscription) await consume(await stripe.getSubscription(session.subscription));
    return { status: 409, error: trial.USED };
  }
  if (params.payment_method_collection !== trial.trialCheckoutParams(choice, id).payment_method_collection) {
    return { status: 409, error: trial.PENDING };
  }
  if (!session.url) return { status: 502, error: 'Stripe checkout session did not include a URL.' };
  return { url: session.url };
}

module.exports = { createTrialOperation, executeTrialOperation };
