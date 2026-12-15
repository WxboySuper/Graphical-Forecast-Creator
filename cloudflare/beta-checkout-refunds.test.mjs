import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker from './beta-clerk-d1-worker.mjs';
import { D1Mock } from './beta-worker-test-mock.mjs';

const createEnv = (db) => ({
  DB: db,
  STRIPE_WEBHOOK_SECRET: 'whsec_beta_test',
  STRIPE_SECRET_KEY: 'sk_test_beta',
  CLERK_SECRET_KEY: 'sk_test_worker',
});

/** Sends a signed Stripe webhook event through the Worker. */
const sendSignedStripeEvent = (env, event) => {
  const raw = JSON.stringify(event);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', env.STRIPE_WEBHOOK_SECRET).update(`${timestamp}.${raw}`).digest('hex');
  return worker.fetch(new Request('https://beta.gfcweather.com/api/billing/webhook', {
    method: 'POST', headers: { 'Stripe-Signature': `t=${timestamp},v1=${signature}` }, body: raw,
  }), env);
};

/** Answers Stripe API requests with a fixture while leaving Clerk and other fetches intact. */
const withStripeFetch = async (action, stripeFetch) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => String(input).startsWith('https://api.stripe.com/v1/')
    ? stripeFetch(String(input), init) : originalFetch(input, init);
  try { return await action(); } finally { globalThis.fetch = originalFetch; }
};

test('Checkout refunds the purchase invoice after Clerk deletion even when D1 still has the owner', async () => {
  const db = new D1Mock();
  db.users.set('user_checkout_owner', { clerk_id: 'user_checkout_owner', beta_access: 1 });
  db.entitlements.set('user_checkout_owner', JSON.stringify({ stripeCustomerId: 'cus_checkout_owner', premiumActive: true }));
  const env = createEnv(db);
  const refunds = [];
  const invoiceRequests = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = String(input);
    if (url === 'https://api.clerk.com/v1/users/user_checkout_owner') return Promise.resolve(new Response(null, { status: 404 }));
    if (url.startsWith('https://api.stripe.com/v1/')) {
      if (url.endsWith('/subscriptions/sub_checkout_owner')) return Promise.resolve(Response.json({
        id: 'sub_checkout_owner', customer: 'cus_checkout_owner', metadata: { clerkId: 'user_checkout_owner' },
        latest_invoice: 'in_renewal',
      }));
      if (url.endsWith('/invoices/in_checkout_owner')) {
        invoiceRequests.push(url);
        return Promise.resolve(Response.json({ id: 'in_checkout_owner', payments: {
          data: [{ payment: { payment_intent: { id: 'pi_checkout_purchase' } } }],
        } }));
      }
      if (url.endsWith('/refunds')) {
        refunds.push({ url, init });
        return Promise.resolve(Response.json({ id: 're_checkout_purchase' }));
      }
    }
    return originalFetch(input, init);
  };
  try {
    const response = await sendSignedStripeEvent(env, {
      id: 'evt_checkout_owner', type: 'checkout.session.completed', created: 1800,
      data: { object: {
        id: 'cs_checkout_owner', customer: 'cus_checkout_owner', subscription: 'sub_checkout_owner',
        invoice: 'in_checkout_owner', payment_status: 'paid',
      } },
    });
    assert.equal(response.status, 200, await response.clone().text());
  } finally { globalThis.fetch = originalFetch; }

  assert.deepEqual(invoiceRequests, ['https://api.stripe.com/v1/invoices/in_checkout_owner']);
  assert.equal(refunds.length, 1);
  assert.equal(new URLSearchParams(String(refunds[0].init.body)).get('payment_intent'), 'pi_checkout_purchase');
  assert.equal(refunds[0].init.headers['Idempotency-Key'], 'account-deletion-checkout-refund:cs_checkout_owner');
  assert.equal(db.billingCleanupQueue.has('cus_checkout_owner'), true);
  assert.equal(db.deletedBilling.get('cus_checkout_owner')?.clerk_id, 'user_checkout_owner');
  assert.equal(JSON.parse(db.entitlements.get('user_checkout_owner')).lastStripeEventId, undefined);
});

test('invoice webhook accepts an already-refunded response after Checkout refund succeeds', async () => {
  const db = new D1Mock();
  db.deletedBilling.set('cus_checkout_refunded', {
    stripe_customer_id: 'cus_checkout_refunded', clerk_id: 'user_checkout_refunded', legacy_uid: null,
    deleted_at: new Date().toISOString(),
  });
  const env = createEnv(db);
  const refunds = [];
  const response = await withStripeFetch(async () => {
    const checkout = await sendSignedStripeEvent(env, {
      id: 'evt_checkout_refunded', type: 'checkout.session.completed', created: 1900,
      data: { object: {
        id: 'cs_checkout_refunded', customer: 'cus_checkout_refunded', subscription: 'sub_checkout_refunded',
        payment_intent: 'pi_checkout_refunded', payment_status: 'paid',
      } },
    });
    const invoice = await sendSignedStripeEvent(env, {
      id: 'evt_invoice_refunded', type: 'invoice.paid', created: 1901,
      data: { object: {
        id: 'in_checkout_refunded', customer: 'cus_checkout_refunded', subscription: 'sub_checkout_refunded',
        payment_intent: 'pi_checkout_refunded',
      } },
    });
    return { checkout, invoice };
  }, (url, init) => {
    if (url.endsWith('/subscriptions/sub_checkout_refunded')) return Response.json({
      id: 'sub_checkout_refunded', customer: 'cus_checkout_refunded', metadata: { clerkId: 'user_checkout_refunded' },
    });
    if (url.endsWith('/refunds')) {
      refunds.push({ url, init });
      if (refunds.length === 1) return Response.json({ id: 're_checkout_refunded' });
      return Response.json({ error: { code: 'charge_already_refunded', message: 'Charge has already been refunded.' } }, { status: 400 });
    }
    return Response.json({ error: { code: 'resource_missing', message: 'No such subscription.' } }, { status: 404 });
  });

  assert.equal(response.checkout.status, 200, await response.checkout.clone().text());
  assert.equal(response.invoice.status, 200, await response.invoice.clone().text());
  assert.equal(refunds.length, 2);
  assert.equal(refunds[0].init.headers['Idempotency-Key'], 'account-deletion-checkout-refund:cs_checkout_refunded');
  assert.equal(refunds[1].init.headers['Idempotency-Key'], 'account-deletion-invoice-refund:in_checkout_refunded');
  assert.equal(db.stripeEvents.get('evt_checkout_refunded').status, 'completed');
  assert.equal(db.stripeEvents.get('evt_invoice_refunded').status, 'completed');
});

test('Stripe Checkout remains retryable when Stripe cannot create the deletion refund', async () => {
  const db = new D1Mock();
  db.deletedBilling.set('cus_checkout_retry', {
    stripe_customer_id: 'cus_checkout_retry', clerk_id: 'user_checkout_retry', legacy_uid: null,
    deleted_at: new Date().toISOString(),
  });
  const env = createEnv(db);
  const refundRequests = [];
  const response = await withStripeFetch(() => sendSignedStripeEvent(env, {
    id: 'evt_checkout_retry', type: 'checkout.session.completed', created: 2000,
    data: { object: {
      id: 'cs_checkout_retry', customer: 'cus_checkout_retry', subscription: 'sub_checkout_retry',
      payment_intent: 'pi_checkout_retry', payment_status: 'paid',
    } },
  }), (url, init) => {
    if (url.endsWith('/subscriptions/sub_checkout_retry')) return Response.json({
      id: 'sub_checkout_retry', customer: 'cus_checkout_retry', metadata: { clerkId: 'user_checkout_retry' },
    });
    refundRequests.push({ url, init });
    return Response.json({ error: { code: 'rate_limit', message: 'Try again.' } }, { status: 429 });
  });

  assert.equal(response.status, 500);
  assert.equal(refundRequests.length, 1);
  assert.equal(refundRequests[0].init.headers['Idempotency-Key'], 'account-deletion-checkout-refund:cs_checkout_retry');
  assert.equal(db.stripeEvents.has('evt_checkout_retry'), false);
  assert.equal(db.billingCleanupQueue.has('cus_checkout_retry'), false);
});

test('Stripe Checkout for a live D1 and Clerk account updates entitlement without refunding', async () => {
  const db = new D1Mock();
  db.users.set('user_checkout_live', { clerk_id: 'user_checkout_live', beta_access: 1 });
  db.entitlements.set('user_checkout_live', JSON.stringify({ stripeCustomerId: 'cus_checkout_live', premiumActive: false }));
  const env = createEnv(db);
  const refunds = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = String(input);
    if (url === 'https://api.clerk.com/v1/users/user_checkout_live') return Promise.resolve(Response.json({ id: 'user_checkout_live' }));
    if (url.startsWith('https://api.stripe.com/v1/')) {
      if (url.endsWith('/subscriptions/sub_checkout_live')) return Promise.resolve(Response.json({
        id: 'sub_checkout_live', customer: 'cus_checkout_live', metadata: { clerkId: 'user_checkout_live' }, status: 'active',
      }));
      if (url.endsWith('/refunds')) refunds.push(url);
    }
    return originalFetch(input, init);
  };
  try {
    const response = await sendSignedStripeEvent(env, {
      id: 'evt_checkout_live', type: 'checkout.session.completed', created: 2100,
      data: { object: {
        id: 'cs_checkout_live', customer: 'cus_checkout_live', subscription: 'sub_checkout_live',
        payment_intent: 'pi_checkout_live', payment_status: 'paid',
      } },
    });
    assert.equal(response.status, 200, await response.clone().text());
  } finally { globalThis.fetch = originalFetch; }

  assert.deepEqual(refunds, []);
  assert.equal(db.billingCleanupQueue.has('cus_checkout_live'), false);
  assert.equal(db.deletedBilling.has('cus_checkout_live'), false);
  assert.equal(JSON.parse(db.entitlements.get('user_checkout_live')).billingStatus, 'active');
});
