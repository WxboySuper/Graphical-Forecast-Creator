import test from 'node:test';
import assert from 'node:assert/strict';
import { D1Mock } from './beta-worker-test-mock.mjs';
import { createWebhookEnv, sendSignedStripeEvent, withMockFetch } from './beta-worker-test-helpers.mjs';

const createOwnerCheckoutRoute = (stripeCalls, refunds) => (url, init) => {
  const method = init.method;
  if (url === 'https://api.clerk.com/v1/users/user_checkout_owner') return new Response(null, { status: 404 });
  if (url.endsWith('/subscriptions/sub_checkout_owner') && method === 'GET') {
    stripeCalls.push('read-subscription');
    return Response.json({
      id: 'sub_checkout_owner', customer: 'cus_checkout_owner', metadata: { clerkId: 'user_checkout_owner' },
      latest_invoice: 'in_renewal',
    });
  }
  if (url.endsWith('/invoices/in_checkout_owner')) {
    stripeCalls.push('read-checkout-invoice');
    return Response.json({ id: 'in_checkout_owner', payments: {
      data: [{ payment: { payment_intent: { id: 'pi_checkout_purchase' } } }],
    } });
  }
  if (url.endsWith('/refunds')) {
    stripeCalls.push('refund');
    refunds.push({ url, init });
    return Response.json({ id: 're_checkout_purchase' });
  }
  if (url.endsWith('/subscriptions/sub_checkout_owner') && method === 'DELETE') {
    stripeCalls.push('cancel-subscription');
    return Response.json({ id: 'sub_checkout_owner', status: 'canceled' });
  }
  throw new Error(`Unexpected outbound request: ${url}`);
};

const createAlreadyRefundedRoute = (refunds) => {
  let subscriptionReads = 0;
  return (url, init) => {
    if (url.endsWith('/subscriptions/sub_checkout_refunded') && init.method === 'GET') {
      subscriptionReads++;
      return Response.json({
        id: 'sub_checkout_refunded', customer: 'cus_checkout_refunded',
        status: subscriptionReads === 1 ? 'active' : 'canceled', metadata: { clerkId: 'user_checkout_refunded' },
      });
    }
    if (url.endsWith('/subscriptions/sub_checkout_refunded') && init.method === 'DELETE') {
      return Response.json({ id: 'sub_checkout_refunded', status: 'canceled' });
    }
    if (url.endsWith('/refunds')) {
      refunds.push({ url, init });
      if (refunds.length === 1) return Response.json({ id: 're_checkout_refunded' });
      return Response.json({ error: { code: 'charge_already_refunded', message: 'Charge has already been refunded.' } }, { status: 400 });
    }
    throw new Error(`Unexpected outbound request: ${url}`);
  };
};

test('Checkout refunds its purchase invoice for a Clerk-deleted D1 owner', async () => {
  const db = new D1Mock();
  db.users.set('user_checkout_owner', { clerk_id: 'user_checkout_owner', beta_access: 1 });
  db.entitlements.set('user_checkout_owner', JSON.stringify({ stripeCustomerId: 'cus_checkout_owner', premiumActive: true }));
  const env = createWebhookEnv(db);
  const refunds = [];
  const stripeCalls = [];
  const response = await withMockFetch(() => sendSignedStripeEvent(env, {
    id: 'evt_checkout_owner', type: 'checkout.session.completed', created: 1800,
    data: { object: {
      id: 'cs_checkout_owner', customer: 'cus_checkout_owner', subscription: 'sub_checkout_owner',
      invoice: 'in_checkout_owner', payment_status: 'paid',
    } },
  }), createOwnerCheckoutRoute(stripeCalls, refunds));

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
  }, createAlreadyRefundedRoute(refunds));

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
  const response = await withMockFetch(() => sendSignedStripeEvent(env, {
    id: 'evt_checkout_unpaid', type: 'checkout.session.completed', created: 1950,
    data: { object: {
      id: 'cs_checkout_unpaid', customer: 'cus_checkout_unpaid', subscription: 'sub_checkout_unpaid', payment_status: 'unpaid',
    } },
  }), (url, init) => {
    if (url.endsWith('/subscriptions/sub_checkout_unpaid') && init.method === 'GET') {
      calls.push('read-subscription');
      return Response.json({ id: 'sub_checkout_unpaid', customer: 'cus_checkout_unpaid', status: 'incomplete' });
    }
    if (url.endsWith('/subscriptions/sub_checkout_unpaid') && init.method === 'DELETE') {
      calls.push('cancel-subscription');
      return Response.json({ id: 'sub_checkout_unpaid', status: 'canceled' });
    }
    throw new Error(`Unexpected outbound request: ${url}`);
  });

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
  const response = await withMockFetch(() => sendSignedStripeEvent(env, {
    id: 'evt_checkout_retry', type: 'checkout.session.completed', created: 2000,
    data: { object: {
      id: 'cs_checkout_retry', customer: 'cus_checkout_retry', subscription: 'sub_checkout_retry',
      payment_intent: 'pi_checkout_retry', payment_status: 'paid',
    } },
  }), (url, init) => {
    if (url.endsWith('/subscriptions/sub_checkout_retry') && init.method === 'GET') return Response.json({
      id: 'sub_checkout_retry', customer: 'cus_checkout_retry', metadata: { clerkId: 'user_checkout_retry' },
    });
    if (url.endsWith('/refunds')) {
      refundRequests.push({ url, init });
      return Response.json({ error: { code: 'rate_limit', message: 'Try again.' } }, { status: 429 });
    }
    throw new Error(`Unexpected outbound request: ${url}`);
  });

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
  const response = await withMockFetch(() => sendSignedStripeEvent(env, {
    id: 'evt_checkout_live', type: 'checkout.session.completed', created: 2100,
    data: { object: {
      id: 'cs_checkout_live', customer: 'cus_checkout_live', subscription: 'sub_checkout_live',
      payment_intent: 'pi_checkout_live', payment_status: 'paid',
    } },
  }), (url, init) => {
    if (url === 'https://api.clerk.com/v1/users/user_checkout_live') return Response.json({ id: 'user_checkout_live' });
    if (url.endsWith('/subscriptions/sub_checkout_live') && init.method === 'GET') return Response.json({
      id: 'sub_checkout_live', customer: 'cus_checkout_live', metadata: { clerkId: 'user_checkout_live' }, status: 'active',
    });
    if (url.endsWith('/subscriptions/sub_checkout_live') && init.method === 'DELETE') {
      calls.push('cancel');
      return Response.json({ id: 'sub_checkout_live', status: 'canceled' });
    }
    if (url.endsWith('/refunds')) {
      refunds.push({ url, init });
      return Response.json({ id: 're_checkout_live' });
    }
    throw new Error(`Unexpected outbound request: ${url}`);
  });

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
  const response = await withMockFetch(() => sendSignedStripeEvent(env, {
    id: 'evt_checkout_missing_id', type: 'checkout.session.completed', created: 2200,
    data: { object: {
      customer: 'cus_checkout_missing_id', subscription: 'sub_checkout_missing_id',
      payment_intent: 'pi_checkout_missing_id', payment_status: 'paid',
    } },
  }), (url, init) => {
    if (url.endsWith('/subscriptions/sub_checkout_missing_id')) {
      return Response.json({ error: { code: 'resource_missing', message: 'No such subscription.' } }, { status: 404 });
    }
    if (url.endsWith('/refunds')) {
      refundRequests.push({ url, init });
      return Response.json({ id: 're_checkout_missing_id' });
    }
    throw new Error(`Unexpected outbound request: ${url}`);
  });

  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(refundRequests.length, 1);
  assert.equal(refundRequests[0].init.headers['Idempotency-Key'], 'account-deletion-checkout-refund:pi_checkout_missing_id');
  assert.equal(db.billingCleanupQueue.has('cus_checkout_missing_id'), true);
});
