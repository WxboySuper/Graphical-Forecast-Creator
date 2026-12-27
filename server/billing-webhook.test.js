'use strict';

/**
 * Billing-webhook server test boundary: this suite verifies webhook parsing,
 * signature and entitlement updates, metrics effects, and failure handling at
 * the Stripe-to-account billing boundary.
 */

const { after, beforeEach, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const firebaseAdminPath = require.resolve('./firebase-admin');
const metricsPath = require.resolve('./metrics');
const billingPath = require.resolve('./billing');
const originalFirebaseAdmin = require.cache[firebaseAdminPath];
const originalMetrics = require.cache[metricsPath];
const documents = new Map();
let queue = Promise.resolve();
let checkoutProfile;

const createRef = (collection, id) => ({
  collection,
  id,
  key: `${collection}/${id}`,
  get: async function get() { return getSnapshot(this); },
});
const getSnapshot = (ref) => ({
  exists: documents.has(ref.key),
  ref,
  data: () => documents.get(ref.key) || {},
});
const db = {
  collection: (collection) => ({
    doc: (id) => createRef(collection, id),
    where: (field, _operator, value) => ({
      limit: () => ({
        get: async () => {
          const match = [...documents.entries()].find(
            ([key, data]) => key.startsWith(`${collection}/`) && data[field] === value
          );
          if (!match) return { empty: true, docs: [] };
          const id = match[0].slice(collection.length + 1);
          return { empty: false, docs: [getSnapshot(createRef(collection, id))] };
        },
      }),
    }),
  }),
  runTransaction: (callback) => {
    const run = queue.then(async () => {
      const writes = [];
      const result = await callback({
        get: async (ref) => getSnapshot(ref),
        set: (ref, data, options) => writes.push({ ref, data, options }),
      });
      for (const write of writes) {
        const previous = write.options?.merge ? documents.get(write.ref.key) || {} : {};
        documents.set(write.ref.key, { ...previous, ...write.data });
      }
      return result;
    });
    queue = run.catch(() => undefined);
    return run;
  },
};

require.cache[firebaseAdminPath] = {
  id: firebaseAdminPath,
  filename: firebaseAdminPath,
  loaded: true,
  exports: { getAdminDb: () => db, getAdminAuth: () => checkoutProfile ? { verifyIdToken: async () => checkoutProfile, getUser: async () => checkoutProfile } : null, hasFirebaseAdminConfig: () => true },
};
require.cache[metricsPath] = {
  id: metricsPath,
  filename: metricsPath,
  loaded: true,
  exports: { recordBillingMetricEvent: async () => true },
};
delete require.cache[billingPath];
const { __testing } = require('./billing');

const subscription = (status, overrides = {}) => ({
  id: 'sub_1',
  customer: 'cus_1',
  status,
  cancel_at_period_end: status === 'canceled',
  current_period_end: 2_000_000_000,
  metadata: { uid: 'user-1' },
  items: { data: [{ price: { recurring: { interval: 'month' } } }] },
  ...overrides,
});

beforeEach(() => {
  documents.clear();
  documents.set('userEntitlements/user-1', { uid: 'user-1', betaOverrideActive: false });
  queue = Promise.resolve();
});

after(() => {
  if (originalFirebaseAdmin) require.cache[firebaseAdminPath] = originalFirebaseAdmin;
  else delete require.cache[firebaseAdminPath];
  if (originalMetrics) require.cache[metricsPath] = originalMetrics;
  else delete require.cache[metricsPath];
  delete require.cache[billingPath];
});

describe('billing webhook state', () => {
  it('refunds a late invoice payment when its subscription was deleted with the account', async () => {
    documents.set('accountDeletionRequests/user-1', { stripeCustomerId: 'cus_1' });
    const calls = [];
    const missing = Object.assign(new Error('No such subscription'), { code: 'resource_missing' });
    const stripe = {
      subscriptions: { retrieve: async () => { throw missing; } },
      refunds: { create: async (...args) => { calls.push(['refund', ...args]); } },
      customers: { del: async (id) => { calls.push(['delete', id]); } },
    };
    const event = {
      id: 'evt_late',
      type: 'invoice.paid',
      created: 300,
      data: { object: { id: 'in_late', subscription: 'sub_gone', customer: 'cus_1', payment_intent: 'pi_late' } },
    };

    await __testing.handleWebhookEvent(event, stripe);

    assert.deepEqual(calls[0], [
      'refund',
      { payment_intent: 'pi_late' },
      { idempotencyKey: 'account-deletion-invoice-refund:in_late' },
    ]);
  });

  it('skips a missing-subscription invoice for an account that is not being deleted', async () => {
    const calls = [];
    const missing = Object.assign(new Error('No such subscription'), { code: 'resource_missing' });
    const stripe = {
      subscriptions: { retrieve: async () => { throw missing; } },
      refunds: { create: async (...args) => { calls.push(args); } },
    };
    const event = {
      id: 'evt_skip',
      type: 'invoice.paid',
      created: 300,
      data: { object: { id: 'in_skip', subscription: 'sub_gone', customer: 'cus_other', payment_intent: 'pi_x' } },
    };

    await __testing.handleWebhookEvent(event, stripe);

    assert.deepEqual(calls, []);
  });

  it('derives invoice entitlement from the current subscription', async () => {
    const retrieved = subscription('canceled');
    const stripe = { subscriptions: { retrieve: async (id) => {
      assert.equal(id, 'sub_1');
      return retrieved;
    } } };
    const event = {
      id: 'evt_invoice',
      type: 'invoice.paid',
      created: 200,
      data: { object: { subscription: 'sub_1', customer: 'cus_1' } },
    };

    await __testing.handleWebhookEvent(event, stripe);

    const entitlement = documents.get('userEntitlements/user-1');
    assert.equal(entitlement.billingStatus, 'canceled');
    assert.equal(entitlement.premiumActive, false);
    assert.equal(entitlement.lastStripeEventId, 'evt_invoice');
  });

  it('does not let an older subscription update reverse a deletion', async () => {
    const stripe = { subscriptions: { retrieve: async () => { throw new Error('not expected'); } } };
    await __testing.handleWebhookEvent({
      id: 'evt_deleted',
      type: 'customer.subscription.deleted',
      created: 300,
      data: { object: subscription('canceled') },
    }, stripe);
    await __testing.handleWebhookEvent({
      id: 'evt_delayed',
      type: 'customer.subscription.updated',
      created: 250,
      data: { object: subscription('active') },
    }, stripe);

    const entitlement = documents.get('userEntitlements/user-1');
    assert.equal(entitlement.billingStatus, 'canceled');
    assert.equal(entitlement.lastStripeEventId, 'evt_deleted');
    assert.equal(documents.get('processedStripeWebhookEvents/evt_delayed').outcome, 'stale');
  });

  it('applies a replayed event id once', async () => {
    const stripe = { subscriptions: { retrieve: async () => { throw new Error('not expected'); } } };
    const event = {
      id: 'evt_replay',
      type: 'customer.subscription.updated',
      created: 400,
      data: { object: subscription('active') },
    };

    await Promise.all([
      __testing.handleWebhookEvent(event, stripe),
      __testing.handleWebhookEvent(event, stripe),
    ]);

    assert.equal(documents.get('userEntitlements/user-1').billingStatus, 'active');
    assert.equal(documents.get('processedStripeWebhookEvents/evt_replay').outcome, 'applied');
  });
});

it('legacy checkout ignores trial input while disabled and uses Stripe trial terms when enabled', async (t) => {
  const overrides = {
    STRIPE_SECRET_KEY: 'sk_test_checkout', STRIPE_PRICE_MONTHLY: 'price_monthly',
    STRIPE_PRICE_ANNUAL_STANDARD: 'price_annual', APP_BASE_URL: 'https://gfcweather.com',
    PREMIUM_TRIAL_ENABLED: 'false',
    PREMIUM_TRIAL_D1_ACCOUNT_ID: 'cloudflare_account', PREMIUM_TRIAL_D1_DATABASE_ID: 'shared_db',
    PREMIUM_TRIAL_D1_TOKEN: 'test_token',
  };
  const before = Object.fromEntries(Object.keys(overrides).map((key) => [key, process.env[key]]));
  Object.assign(process.env, overrides);
  t.after(() => {
    checkoutProfile = undefined;
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(join(__dirname, '../cloudflare/migrations/0011_premium_trials.sql'), 'utf8'));
  t.after(() => sqlite.close());
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.match(url, /api\.cloudflare\.com/);
    const { sql, params } = JSON.parse(init.body);
    const statement = sqlite.prepare(sql);
    const results = sql.startsWith('SELECT') ? statement.all(...params) : (statement.run(...params), []);
    return Response.json({ success: true, result: [{ success: true, results }] });
  });

  const requests = [];
  const stripe = {
    checkout: { sessions: {
      create: async (options) => {
        requests.push(options);
        return { url: 'https://checkout.stripe.test/session' };
      },
    } },
    subscriptions: { retrieve: async (id) => ({ id, status: id === 'sub_past_due' ? 'past_due' : 'canceled' }) },
  };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; },
  };
  const checkout = (choice) => __testing.handleCheckout({
    body: { plan: 'monthly', trial: choice }, headers: { authorization: 'Bearer token' },
  }, res, stripe);

  checkoutProfile = { uid: 'trial_disabled', email: '  Person@example.com ', emailVerified: false };
  await checkout('no_card');
  assert.equal(res.statusCode, 200);
  assert.equal(requests[0].payment_method_collection, undefined);
  assert.equal(requests[0].subscription_data.trial_period_days, undefined);

  process.env.PREMIUM_TRIAL_ENABLED = 'true';
  await checkout('no_card');
  assert.equal(res.statusCode, 403);
  assert.equal(requests.length, 1);

  for (const [choice, collection] of [['no_card', 'if_required'], ['with_card', 'always']]) {
    checkoutProfile = { uid: choice, email: `  ${choice.toUpperCase()}@example.com `, emailVerified: true };
    documents.set(`userEntitlements/${choice}`, { stripeSubscriptionId: 'sub_prior', billingStatus: 'canceled' });
    await checkout(choice);
    const params = requests.at(-1);
    assert.equal(params.customer_email, `${choice}@example.com`);
    assert.equal(params.payment_method_collection, collection);
    assert.equal(params.subscription_data.trial_period_days, 30);
    assert.equal(params.subscription_data.trial_settings.end_behavior.missing_payment_method, 'pause');
    const record = sqlite.prepare('SELECT * FROM premium_trials WHERE account_id = ?').get(`firebase:${choice}`);
    assert.equal(record.started_subscription, null);
  }

  // A past_due subscription has not ended, so a trial must not start a second one.
  documents.set('userEntitlements/past_due_account', { stripeSubscriptionId: 'sub_past_due', billingStatus: 'past_due' });
  checkoutProfile = { uid: 'past_due_account', email: 'past@example.com', emailVerified: true };
  const sessionsBefore = requests.length;
  res.statusCode = 200;
  await checkout('no_card');
  assert.equal(res.statusCode, 409, JSON.stringify(res.body));
  assert.equal(requests.length, sessionsBefore);
});

it('legacy checkout refuses a new subscription while the account has a live one, and allows one after it ended', async (t) => {
  const overrides = {
    STRIPE_SECRET_KEY: 'sk_test_checkout', STRIPE_PRICE_MONTHLY: 'price_monthly',
    STRIPE_PRICE_ANNUAL_STANDARD: 'price_annual', APP_BASE_URL: 'https://gfcweather.com',
    PREMIUM_TRIAL_ENABLED: 'false',
  };
  const before = Object.fromEntries(Object.keys(overrides).map((key) => [key, process.env[key]]));
  Object.assign(process.env, overrides);
  t.after(() => {
    checkoutProfile = undefined;
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const requests = [];
  const stripe = {
    checkout: { sessions: {
      create: async (options) => {
        requests.push(options);
        return { url: 'https://checkout.stripe.test/session' };
      },
    } },
  };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; },
  };
  const checkout = () => __testing.handleCheckout({
    body: { plan: 'monthly' }, headers: { authorization: 'Bearer token' },
  }, res, stripe);

  checkoutProfile = { uid: 'live_account', email: 'live@example.com', emailVerified: true };
  for (const billingStatus of ['active', 'trialing', 'past_due', 'paused', 'unpaid', 'incomplete']) {
    documents.set('userEntitlements/live_account', { stripeCustomerId: 'cus_live', stripeSubscriptionId: 'sub_live', billingStatus });
    res.statusCode = 200;
    res.body = undefined;
    await checkout();
    assert.equal(res.statusCode, 409, `${billingStatus}: ${JSON.stringify(res.body)}`);
    assert.match(res.body.error, /Manage Subscription/);
  }
  assert.equal(requests.length, 0);

  for (const entitlement of [
    { stripeCustomerId: 'cus_old', stripeSubscriptionId: 'sub_old', billingStatus: 'canceled' },
    { stripeCustomerId: 'cus_old', stripeSubscriptionId: 'sub_old', billingStatus: 'incomplete_expired' },
    undefined,
  ]) {
    if (entitlement) documents.set('userEntitlements/live_account', entitlement);
    else documents.delete('userEntitlements/live_account');
    res.statusCode = 200;
    res.body = undefined;
    await checkout();
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(res.body.url, 'https://checkout.stripe.test/session');
  }
  assert.equal(requests.length, 3);
});
