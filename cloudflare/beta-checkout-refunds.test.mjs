import test from 'node:test';
import assert from 'node:assert/strict';
import { D1Mock } from './beta-worker-test-mock.mjs';
import {
  createStrictRequestRouter,
  createWebhookEnv,
  sendSignedStripeEvent,
  withMockFetch,
} from './beta-worker-test-helpers.mjs';

test('Checkout refunds its purchase invoice for a Clerk-deleted D1 owner', async () => {
  const db = new D1Mock();
  db.users.set('user_checkout_owner', { clerk_id: 'user_checkout_owner', beta_access: 1 });
  db.entitlements.set('user_checkout_owner', JSON.stringify({ stripeCustomerId: 'cus_checkout_owner', premiumActive: true }));
  const env = createWebhookEnv(db);
  const refunds = [];
  const stripeCalls = [];
  const route = createStrictRequestRouter([
    ['GET /v1/users/user_checkout_owner', () => new Response(null, { status: 404 })],
    ['GET /v1/subscriptions/sub_checkout_owner', () => {
      stripeCalls.push('read-subscription');
      return Response.json({
        id: 'sub_checkout_owner', customer: 'cus_checkout_owner', metadata: { clerkId: 'user_checkout_owner' },
        latest_invoice: 'in_renewal',
      });
    }],
    ['GET /v1/invoices/in_checkout_owner', () => {
      stripeCalls.push('read-checkout-invoice');
      return Response.json({ id: 'in_checkout_owner', payments: {
        data: [{ payment: { payment_intent: { id: 'pi_checkout_purchase' } } }],
      } });
    }],
    ['POST /v1/refunds', (url, init) => {
      stripeCalls.push('refund');
      refunds.push({ url, init });
      return Response.json({ id: 're_checkout_purchase' });
    }],
    ['DELETE /v1/subscriptions/sub_checkout_owner', () => {
      stripeCalls.push('cancel-subscription');
      return Response.json({ id: 'sub_checkout_owner', status: 'canceled' });
    }],
  ]);
  const response = await withMockFetch(() => sendSignedStripeEvent(env, {
    id: 'evt_checkout_owner', type: 'checkout.session.completed', created: 1800,
    data: { object: {
      id: 'cs_checkout_owner', customer: 'cus_checkout_owner', subscription: 'sub_checkout_owner',
      invoice: 'in_checkout_owner', payment_status: 'paid',
    } },
  }), route);

  assert.equal(response.status, 200, await response.clone().text());
  assert.deepEqual(stripeCalls, ['read-subscription', 'read-checkout-invoice', 'refund', 'cancel-subscription']);
  assert.equal(refunds.length, 1);
  assert.equal(new URLSearchParams(String(refunds[0].init.body)).get('payment_intent'), 'pi_checkout_purchase');
  assert.equal(refunds[0].init.headers['Idempotency-Key'], 'account-deletion-checkout-refund:cs_checkout_owner');
  assert.equal(db.billingCleanupQueue.has('cus_checkout_owner'), true);
  assert.equal(db.deletedBilling.get('cus_checkout_owner')?.clerk_id, 'user_checkout_owner');
  const ownerEntitlement = db.entitlements.get('user_checkout_owner');
  assert.ok(ownerEntitlement, 'expected the owner entitlement to remain available');
  assert.equal(JSON.parse(ownerEntitlement).lastStripeEventId, undefined);
});

test('invoice webhook accepts already-refunded after Checkout refund succeeds', async () => {
  const db = new D1Mock();
  db.deletedBilling.set('cus_checkout_refunded', {
    stripe_customer_id: 'cus_checkout_refunded', clerk_id: 'user_checkout_refunded', legacy_uid: null,
    deleted_at: new Date().toISOString(),
  });
  const env = createWebhookEnv(db);
  const refunds = [];
  const subscriptionResponses = [
    Response.json({
      id: 'sub_checkout_refunded', customer: 'cus_checkout_refunded', status: 'active',
      metadata: { clerkId: 'user_checkout_refunded' },
    }),
    Response.json({
      id: 'sub_checkout_refunded', customer: 'cus_checkout_refunded', status: 'canceled',
      metadata: { clerkId: 'user_checkout_refunded' },
    }),
  ];
  const refundResponses = [
    Response.json({ id: 're_checkout_refunded' }),
    Response.json({ error: { code: 'charge_already_refunded', message: 'Charge has already been refunded.' } }, { status: 400 }),
  ];
  const route = createStrictRequestRouter([
    ['GET /v1/subscriptions/sub_checkout_refunded', () => subscriptionResponses.shift()],
    ['DELETE /v1/subscriptions/sub_checkout_refunded', () => Response.json({ id: 'sub_checkout_refunded', status: 'canceled' })],
    ['POST /v1/refunds', (url, init) => {
      refunds.push({ url, init });
      return refundResponses.shift();
    }],
  ]);
  const response = await withMockFetch(async () => {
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
  }, route);

  assert.equal(response.checkout.status, 200, await response.checkout.clone().text());
  assert.equal(response.invoice.status, 200, await response.invoice.clone().text());
  assert.equal(refunds.length, 2);
  assert.equal(refunds[0].init.headers['Idempotency-Key'], 'account-deletion-checkout-refund:cs_checkout_refunded');
  assert.equal(refunds[1].init.headers['Idempotency-Key'], 'account-deletion-invoice-refund:in_checkout_refunded');
  assert.equal(db.stripeEvents.get('evt_checkout_refunded')?.status, 'completed');
  assert.equal(db.stripeEvents.get('evt_invoice_refunded')?.status, 'completed');
});

test('deleted unpaid Checkout cancels its subscription before queuing customer deletion', async () => {
  const db = new D1Mock();
  db.deletedBilling.set('cus_checkout_unpaid', {
    stripe_customer_id: 'cus_checkout_unpaid', clerk_id: 'user_checkout_unpaid', legacy_uid: null,
    deleted_at: new Date().toISOString(),
  });
  const env = createWebhookEnv(db);
  const calls = [];
  const route = createStrictRequestRouter([
    ['GET /v1/subscriptions/sub_checkout_unpaid', () => {
      calls.push('read-subscription');
      return Response.json({ id: 'sub_checkout_unpaid', customer: 'cus_checkout_unpaid', status: 'incomplete' });
    }],
    ['DELETE /v1/subscriptions/sub_checkout_unpaid', () => {
      calls.push('cancel-subscription');
      return Response.json({ id: 'sub_checkout_unpaid', status: 'canceled' });
    }],
  ]);
  const response = await withMockFetch(() => sendSignedStripeEvent(env, {
    id: 'evt_checkout_unpaid', type: 'checkout.session.completed', created: 1950,
    data: { object: {
      id: 'cs_checkout_unpaid', customer: 'cus_checkout_unpaid', subscription: 'sub_checkout_unpaid', payment_status: 'unpaid',
    } },
  }), route);

  assert.equal(response.status, 200, await response.clone().text());
  assert.deepEqual(calls, ['read-subscription', 'cancel-subscription']);
  assert.equal(db.billingCleanupQueue.has('cus_checkout_unpaid'), true);
});

test('deleted Checkout stays retryable when Stripe cannot create the refund', async () => {
  const db = new D1Mock();
  db.deletedBilling.set('cus_checkout_retry', {
    stripe_customer_id: 'cus_checkout_retry', clerk_id: 'user_checkout_retry', legacy_uid: null,
    deleted_at: new Date().toISOString(),
  });
  const env = createWebhookEnv(db);
  const refundRequests = [];
  const route = createStrictRequestRouter([
    ['GET /v1/subscriptions/sub_checkout_retry', () => Response.json({
      id: 'sub_checkout_retry', customer: 'cus_checkout_retry', metadata: { clerkId: 'user_checkout_retry' },
    })],
    ['POST /v1/refunds', (url, init) => {
      refundRequests.push({ url, init });
      return Response.json({ error: { code: 'rate_limit', message: 'Try again.' } }, { status: 429 });
    }],
  ]);
  const response = await withMockFetch(() => sendSignedStripeEvent(env, {
    id: 'evt_checkout_retry', type: 'checkout.session.completed', created: 2000,
    data: { object: {
      id: 'cs_checkout_retry', customer: 'cus_checkout_retry', subscription: 'sub_checkout_retry',
      payment_intent: 'pi_checkout_retry', payment_status: 'paid',
    } },
  }), route);

  assert.equal(response.status, 500);
  assert.equal(refundRequests.length, 1);
  assert.equal(refundRequests[0].init.headers['Idempotency-Key'], 'account-deletion-checkout-refund:cs_checkout_retry');
  assert.equal(db.stripeEvents.has('evt_checkout_retry'), false);
  assert.equal(db.billingCleanupQueue.has('cus_checkout_retry'), false);
});

test('live Checkout updates entitlement without refunding or canceling the subscription', async () => {
  const db = new D1Mock();
  db.users.set('user_checkout_live', { clerk_id: 'user_checkout_live', beta_access: 1 });
  db.entitlements.set('user_checkout_live', JSON.stringify({ stripeCustomerId: 'cus_checkout_live', premiumActive: false }));
  const env = createWebhookEnv(db);
  const calls = [];
  const refunds = [];
  const route = createStrictRequestRouter([
    ['GET /v1/users/user_checkout_live', () => Response.json({ id: 'user_checkout_live' })],
    ['GET /v1/subscriptions/sub_checkout_live', () => Response.json({
      id: 'sub_checkout_live', customer: 'cus_checkout_live', metadata: { clerkId: 'user_checkout_live' }, status: 'active',
    })],
    ['DELETE /v1/subscriptions/sub_checkout_live', () => {
      calls.push('cancel');
      return Response.json({ id: 'sub_checkout_live', status: 'canceled' });
    }],
    ['POST /v1/refunds', (url, init) => {
      refunds.push({ url, init });
      return Response.json({ id: 're_checkout_live' });
    }],
  ]);
  const response = await withMockFetch(() => sendSignedStripeEvent(env, {
    id: 'evt_checkout_live', type: 'checkout.session.completed', created: 2100,
    data: { object: {
      id: 'cs_checkout_live', customer: 'cus_checkout_live', subscription: 'sub_checkout_live',
      payment_intent: 'pi_checkout_live', payment_status: 'paid',
    } },
  }), route);

  assert.equal(response.status, 200, await response.clone().text());
  assert.deepEqual(calls, []);
  assert.deepEqual(refunds, []);
  assert.equal(db.billingCleanupQueue.has('cus_checkout_live'), false);
  assert.equal(db.deletedBilling.has('cus_checkout_live'), false);
  const liveEntitlement = db.entitlements.get('user_checkout_live');
  assert.ok(liveEntitlement, 'expected the live entitlement to remain available');
  assert.equal(JSON.parse(liveEntitlement).billingStatus, 'active');
});

test('deleted Checkout without a session id uses the payment intent id for idempotency', async () => {
  const db = new D1Mock();
  db.deletedBilling.set('cus_checkout_missing_id', {
    stripe_customer_id: 'cus_checkout_missing_id', clerk_id: 'user_checkout_missing_id', legacy_uid: null,
    deleted_at: new Date().toISOString(),
  });
  const env = createWebhookEnv(db);
  const refundRequests = [];
  const missingSubscription = () => Response.json({
    error: { code: 'resource_missing', message: 'No such subscription.' },
  }, { status: 404 });
  const route = createStrictRequestRouter([
    ['GET /v1/subscriptions/sub_checkout_missing_id', missingSubscription],
    ['DELETE /v1/subscriptions/sub_checkout_missing_id', missingSubscription],
    ['POST /v1/refunds', (url, init) => {
      refundRequests.push({ url, init });
      return Response.json({ id: 're_checkout_missing_id' });
    }],
  ]);
  const response = await withMockFetch(() => sendSignedStripeEvent(env, {
    id: 'evt_checkout_missing_id', type: 'checkout.session.completed', created: 2200,
    data: { object: {
      customer: 'cus_checkout_missing_id', subscription: 'sub_checkout_missing_id',
      payment_intent: 'pi_checkout_missing_id', payment_status: 'paid',
    } },
  }), route);

  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(refundRequests.length, 1);
  assert.equal(refundRequests[0].init.headers['Idempotency-Key'], 'account-deletion-checkout-refund:pi_checkout_missing_id');
  assert.equal(db.billingCleanupQueue.has('cus_checkout_missing_id'), true);
});

test('deleted Checkout without a customer stays retryable before billing side effects', async () => {
  const db = new D1Mock();
  const env = createWebhookEnv(db);
  const billingCalls = [];
  const route = createStrictRequestRouter([
    ['GET /v1/subscriptions/sub_checkout_no_customer', () => Response.json({
      id: 'sub_checkout_no_customer', status: 'active', metadata: { clerkId: 'user_checkout_no_customer' },
    })],
    ['GET /v1/users/user_checkout_no_customer', () => new Response(null, { status: 404 })],
    ['POST /v1/refunds', () => {
      billingCalls.push('refund');
      return Response.json({ id: 're_checkout_no_customer' });
    }],
    ['DELETE /v1/subscriptions/sub_checkout_no_customer', () => {
      billingCalls.push('cancel');
      return Response.json({ id: 'sub_checkout_no_customer', status: 'canceled' });
    }],
  ]);
  const response = await withMockFetch(() => sendSignedStripeEvent(env, {
    id: 'evt_checkout_no_customer', type: 'checkout.session.completed', created: 2300,
    data: { object: {
      id: 'cs_checkout_no_customer', customer: null, subscription: 'sub_checkout_no_customer',
      payment_intent: 'pi_checkout_no_customer', payment_status: 'paid',
    } },
  }), route);

  assert.equal(response.status, 500);
  assert.deepEqual(billingCalls, []);
  assert.equal(db.stripeEvents.has('evt_checkout_no_customer'), false);
  assert.equal(db.billingCleanupQueue.size, 0);
});
