/**
 * Billing service: this module handles Stripe event interpretation,
 * entitlement persistence, and idempotent billing-side effects used by the
 * server routes. It owns provider integration and storage coordination while
 * route authentication and client presentation remain outside this boundary.
 */
'use strict';

const { randomUUID } = require('node:crypto');
const Stripe = require('stripe');
const rateLimit = require('express-rate-limit');
const { applyEntitlementWebhookEvent } = require('./billing-webhook-state');
const { registerBillingRoutes: registerBillingRoutesImpl } = require('./billingRoutes');
const { getAdminAuth, getAdminDb } = require('./firebase-admin');
const {
  getBillingReturnBaseUrl,
  getBillingRuntimeConfig,
  getPublicBillingConfig,
} = require('./billing-config');
const { recordBillingMetricEvent } = require('./metrics');
const { deleteStripeCustomer, isAccountDeletionBlocked, isStripeCustomerDeletionBlocked } = require('./account-lifecycle');
const { getStripeObjectId, refundDeletedAccountInvoice } = require('./billing-cleanup');
const {
  createSubscriptionEntitlementWrite,
  getCheckoutRefundTarget,
} = require('./billing-entitlement-builders');
const {
  createCheckoutMetadata,
  getCheckoutCustomerEmail,
  getCheckoutPriceId,
  isCheckoutAvailable,
  isPortalAvailable,
} = require('./billingRouteHelpers');
const { verifyRequestUser } = require('./billingRequestAuth');
const {
  buildCheckoutEntitlementWrite,
  resolveAuthoritativeSubscription,
  resolveInvoiceUid,
} = require('./billingWebhookResolvers');

const trial = require('./premium-trial');
const trialCheckout = require('./premium-trial-checkout');
const trialStore = require('./premium-trial-store');
const { LIVE_SUBSCRIPTION_MESSAGE, hasLiveSubscription } = require('./billing-subscription-status');

let stripeClient = null;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
/** Creates a standard billing rate-limit middleware with the given request cap. */
const createBillingRateLimitMiddleware = (max) =>
  rateLimit({
    windowMs: RATE_LIMIT_WINDOW_MS,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many billing requests right now. Please wait a moment and try again.' },
  });

const checkoutRateLimit = createBillingRateLimitMiddleware(5);
const portalRateLimit = createBillingRateLimitMiddleware(10);
const webhookRateLimit = createBillingRateLimitMiddleware(100);
const MAX_ERROR_MESSAGE_LENGTH = 500;

/** Returns a bounded, single-line diagnostic suitable for server logs. */
const getBillingErrorMessage = (error) => {
  const message = error instanceof Error ? error.message : 'Unknown billing error';
  return message.replace(/[\r\n]+/g, ' ').slice(0, MAX_ERROR_MESSAGE_LENGTH);
};

/** Sends a stable billing error response while retaining a request-linked diagnostic. */
const sendBillingError = ({ req, res, error, fallbackMessage, failureCode, statusCode = 500 }) => {
  const requestId = randomUUID();
  console.error('[billing] request:error', {
    requestId,
    failureCode,
    path: req.path,
    errorMessage: getBillingErrorMessage(error),
    providerCode: error?.code,
  });
  res
    .status(statusCode)
    .set('X-Request-ID', requestId)
    .json({ error: fallbackMessage, code: failureCode, requestId });
};

/** Returns the Stripe SDK client when the current deployment is configured for billing. */
const getStripeClient = () => {
  if (!process.env.STRIPE_SECRET_KEY) {
    return null;
  }

  if (!stripeClient) {
    stripeClient = new Stripe(process.env.STRIPE_SECRET_KEY);
  }

  return stripeClient;
};

/** Redacts identifiers in logs so server output stays useful without exposing full values. */
const redactIdentifier = (value) => {
  if (typeof value !== 'string' || value.length <= 4) {
    return value || null;
  }

  return `...${value.slice(-4)}`;
};

/** True when the user should retain premium access from Stripe state alone. */
const isStripePremiumStatus = (billingStatus) => billingStatus === 'active' || billingStatus === 'trialing';

/** Builds the effective entitlement fields while preserving beta-override access. */
const computeEffectiveEntitlement = (payload) => {
  const betaOverrideActive = Boolean(payload.betaOverrideActive);
  const stripePremiumActive = isStripePremiumStatus(payload.billingStatus);
  const premiumActive = betaOverrideActive || stripePremiumActive;

  return {
    ...payload,
    premiumActive,
    effectiveSource: betaOverrideActive ? 'beta_override' : stripePremiumActive ? 'stripe' : 'none',
  };
};

/** Builds the baseline entitlement payload before incoming webhook fields are merged in. */
const createBaseEntitlementPayload = (uid, existingData) => ({
  uid: uid || existingData.uid || '',
  planInterval: null,
  billingStatus: 'inactive',
  stripeCustomerId: null,
  stripeSubscriptionId: null,
  cancelAtPeriodEnd: false,
  currentPeriodEnd: null,
  betaOverrideActive: Boolean(existingData.betaOverrideActive),
  ...existingData,
  updatedAt: new Date(),
});

/** Logs the skipped write case where no Firestore document target could be resolved. */
const logSkippedEntitlementWrite = ({ uid, stripeCustomerId, stripeSubscriptionId }) => {
  console.warn('[billing] writeEntitlement:skipped-no-doc-ref', {
    uid,
    stripeCustomerId: redactIdentifier(stripeCustomerId),
    stripeSubscriptionId: redactIdentifier(stripeSubscriptionId),
  });
};

/** Fetches one entitlement document by UID. */
const getEntitlementDocByUid = (uid) => {
  const db = getAdminDb();
  if (!db) {
    return null;
  }

  return db.collection('userEntitlements').doc(uid).get();
};

/** Finds an entitlement document using Stripe identifiers when the webhook payload lacks a UID. */
const findEntitlementDocByField = async (field, value) => {
  const db = getAdminDb();
  if (!db || !value) {
    return null;
  }

  const query = await db.collection('userEntitlements').where(field, '==', value).limit(1).get();
  return query.empty ? null : query.docs[0];
};

/** Finds an entitlement document using Stripe identifiers when the webhook payload lacks a UID. */
const findEntitlementDocByStripeIdentifiers = async ({ stripeCustomerId, stripeSubscriptionId }) => {
  return (
    await findEntitlementDocByField('stripeSubscriptionId', stripeSubscriptionId)
  ) || findEntitlementDocByField('stripeCustomerId', stripeCustomerId);
};

/** Reads the existing entitlement document so webhook updates preserve beta overrides. */
const createNewEntitlementTarget = (uid) => {
  const db = getAdminDb();
  if (!db || !uid) {
    return null;
  }

  return {
    ref: db.collection('userEntitlements').doc(uid),
    data: {},
  };
};

/** Prevents delayed Stripe events from recreating state for a deleted Firebase identity. */
const canWriteEntitlementForUid = async (
  uid,
  { adminAuth = getAdminAuth(), db = getAdminDb() } = {}
) => {
  if (!uid) return true;
  if (await isAccountDeletionBlocked(db, uid)) return false;
  if (!adminAuth) return true;
  try {
    await adminAuth.getUser(uid);
    return true;
  } catch (error) {
    if (error?.code === 'auth/user-not-found') return false;
    throw error;
  }
};

/** Reads the existing entitlement document so webhook updates preserve beta overrides. */
const getExistingEntitlementData = async (uid, stripeIds = {}) => {
  const directDoc = uid ? await getEntitlementDocByUid(uid) : null;
  if (directDoc?.exists) {
    return { ref: directDoc.ref, data: directDoc.data() || {} };
  }

  const stripeDoc = await findEntitlementDocByStripeIdentifiers(stripeIds);
  if (stripeDoc) {
    return { ref: stripeDoc.ref, data: stripeDoc.data() || {} };
  }

  return createNewEntitlementTarget(uid);
};

/** Writes the merged entitlement payload into Firestore once for the verified webhook event. */
const writeEntitlement = async ({ uid, stripeCustomerId, stripeSubscriptionId, payload }, event) => {
  console.log('[billing] writeEntitlement:start', {
    uid,
    stripeCustomerId: redactIdentifier(stripeCustomerId),
    stripeSubscriptionId: redactIdentifier(stripeSubscriptionId),
    billingStatus: payload?.billingStatus,
    planInterval: payload?.planInterval,
  });

  const existing = await getExistingEntitlementData(uid, { stripeCustomerId, stripeSubscriptionId });
  if (!existing) {
    logSkippedEntitlementWrite({ uid, stripeCustomerId, stripeSubscriptionId });
    return { applied: false, reason: 'missing-target' };
  }

  const targetUid = uid || existing.data.uid;
  if (!(await canWriteEntitlementForUid(targetUid))) {
    console.warn('[billing] writeEntitlement:skipped-deleted-user', { uid: targetUid });
    return { applied: false, reason: 'deleted-user' };
  }

  const result = await applyEntitlementWebhookEvent({
    db: getAdminDb(),
    entitlementRef: existing.ref,
    event,
    buildNextPayload: (currentData) =>
      computeEffectiveEntitlement({
        ...createBaseEntitlementPayload(uid, currentData),
        ...payload,
      }),
  });

  if (!result.applied) {
    console.log('[billing] writeEntitlement:skipped', { eventId: event.id, reason: result.reason });
    return result;
  }

  console.log('[billing] writeEntitlement:success', {
    uid: result.nextPayload.uid,
    premiumActive: result.nextPayload.premiumActive,
    effectiveSource: result.nextPayload.effectiveSource,
    billingStatus: result.nextPayload.billingStatus,
  });
  return result;
};

function trialStripe(stripe) {
  return {
    getSubscription: (id) => stripe.subscriptions.retrieve(id),
    getInvoice: (id) => stripe.invoices.retrieve(id),
    payInvoice: (id, paymentMethod, idempotencyKey) => stripe.invoices.pay(id, { payment_method: paymentMethod }, { idempotencyKey }),
    getSetupIntent: (id) => stripe.setupIntents.retrieve(id),
    getCheckout: (id) => stripe.checkout.sessions.retrieve(id),
    createCheckout: (params, idempotencyKey) => stripe.checkout.sessions.create(params, idempotencyKey ? { idempotencyKey } : {}),
    updateSubscription: (id, params, idempotencyKey) => stripe.subscriptions.update(id, params, { idempotencyKey }),
    resumeSubscription: (id, idempotencyKey) => stripe.subscriptions.resume(id, {}, { idempotencyKey }),
  };
}

// A subscription Stripe no longer has counts as none; other Stripe errors still fail the request.
async function getStoredSubscription(adapter, id) {
  return adapter.getSubscription(id).catch((error) => {
    if (error.code === 'resource_missing') return null;
    throw error;
  });
}

async function startTrialCheckout({ res, stripe, decodedToken, choice, checkout }) {
  const profile = await getAdminAuth().getUser(decodedToken.uid);
  const email = trial.normalizeTrialEmail(profile.emailVerified === true ? profile.email : '');
  if (!email) return res.status(403).json({ error: trial.VERIFY });
  const accountId = `firebase:${decodedToken.uid}`;
  const db = trialStore.getLegacyTrialDatabase();
  const id = randomUUID();
  const adapter = trialStripe(stripe);
  const entitlement = (await getEntitlementDocByUid(decodedToken.uid))?.data();
  const current = entitlement?.stripeSubscriptionId
    ? await getStoredSubscription(adapter, entitlement.stripeSubscriptionId) : null;
  // Any subscription that has not ended (past_due, incomplete, paused, ...) blocks a second one.
  if (current && !['canceled', 'incomplete_expired', 'active'].includes(current.status)) {
    return res.status(409).json({ error: 'Your current subscription needs attention. Open Manage Subscription to review it before starting a trial.' });
  }
  const subscription = current?.status === 'active' ? current : null;
  if (subscription && choice === 'with_card') {
    return res.status(400).json({ error: 'Start the trial on your current subscription. You can update your card in Manage Subscription.' });
  }
  const operation = trialCheckout.createTrialOperation({
    checkout: { ...checkout, customer_email: email, allow_promotion_codes: false },
    choice, id, now: Math.floor(Date.now() / 1000), subscription,
  });
  await trialStore.reserveTrial(db, { id, accountId, email, operation });
  const pending = await trialStore.findTrial(db, accountId, email);
  if (!pending) return res.status(409).json({ error: 'Try starting your trial again.' });
  const record = {
    id: pending.id, accountId: pending.account_id, email: pending.verified_email,
    startedSubscription: pending.started_subscription, operation: JSON.parse(pending.operation),
  };
  const result = await trialCheckout.executeTrialOperation({
    record, id, accountId, email, choice, stripe: adapter,
    consume: (value) => trialStore.startTrialRecord(db, value),
    release: (value) => trialStore.releaseTrialCheckout(db, value),
  });
  return result.error ? res.status(result.status).json({ error: result.error }) : res.json(result);
}

/** Creates the plan-specific Stripe checkout session for the verified user. */
const handleCheckout = async (req, res, stripe = getStripeClient()) => {
  const billingConfig = getBillingRuntimeConfig();
  if (!isCheckoutAvailable(stripe, billingConfig)) {
    res.status(503).json({ error: 'Billing is not available on this deployment yet.' });
    return;
  }

  const decodedToken = await verifyRequestUser(req, res);
  if (!decodedToken) {
    return;
  }

  if (await isAccountDeletionBlocked(getAdminDb(), decodedToken.uid)) {
    res.status(409).json({ error: 'Account deletion is already in progress or complete.' });
    return;
  }

  const plan = req.body?.plan;
  const priceId = getCheckoutPriceId(plan, billingConfig);
  if (!priceId) {
    res.status(400).json({ error: 'Invalid billing plan selected.' });
    return;
  }

  const baseUrl = getBillingReturnBaseUrl(req);
  const metadata = createCheckoutMetadata(decodedToken.uid, plan);
  const checkout = {
    mode: 'subscription',
    line_items: [{ price: priceId, quantity: 1 }],
    allow_promotion_codes: true,
    success_url: `${baseUrl}/account?checkout=success`,
    cancel_url: `${baseUrl}/account?checkout=cancelled`,
    ...(getCheckoutCustomerEmail(decodedToken) ? { customer_email: getCheckoutCustomerEmail(decodedToken) } : {}),
    metadata,
    subscription_data: {
      metadata,
    },
  };
  if (trial.trialChoice(process.env, req.body?.trial)) {
    return startTrialCheckout({ res, stripe, decodedToken, choice: req.body.trial, checkout });
  }
  const entitlement = (await getEntitlementDocByUid(decodedToken.uid))?.data();
  if (hasLiveSubscription(entitlement)) {
    res.status(409).json({ error: LIVE_SUBSCRIPTION_MESSAGE });
    return;
  }
  const session = await stripe.checkout.sessions.create(checkout);
  res.json({ url: session.url });
};

/** Opens the Stripe billing portal for a user who already has a customer record. */
const handleBillingPortal = async (req, res) => {
  const billingConfig = getBillingRuntimeConfig();
  const stripe = getStripeClient();
  if (!isPortalAvailable(stripe, billingConfig)) {
    res.status(503).json({ error: 'Billing is not available on this deployment yet.' });
    return;
  }

  const decodedToken = await verifyRequestUser(req, res);
  if (!decodedToken) {
    return;
  }

  const entitlementDoc = await getEntitlementDocByUid(decodedToken.uid);
  const entitlementData = entitlementDoc?.data() || {};
  if (!entitlementData.stripeCustomerId) {
    res.status(400).json({ error: 'No Stripe customer is attached to this account yet.' });
    return;
  }

  if (trial.premiumTrialEnabled(process.env) && req.body?.trialCard === true) {
    const adapter = trialStripe(stripe);
    const subscription = entitlementData.stripeSubscriptionId
      ? await adapter.getSubscription(entitlementData.stripeSubscriptionId) : null;
    if (!trial.trialEndUnix(subscription) || !['trialing', 'paused'].includes(subscription.status)
      || subscription.customer !== entitlementData.stripeCustomerId) {
      return res.status(400).json({ error: 'No trial is available for this billing account.' });
    }
    const session = await adapter.createCheckout(trial.trialCardSession(
      subscription, `${getBillingReturnBaseUrl(req)}/account`,
    ));
    return res.json({ url: session.url });
  }
  const portal = await stripe.billingPortal.sessions.create({
    customer: entitlementData.stripeCustomerId,
    return_url: `${getBillingReturnBaseUrl(req)}/account`,
  });

  res.json({ url: portal.url });
};

/** Returns the UID only when this Checkout belongs to an account blocked from writes. */
const getBlockedCheckoutUid = async (session, canWrite) => {
  const uid = session.client_reference_id || session.metadata?.uid || '';
  if (!uid) return null;
  return (await canWrite(uid)) ? null : uid;
};

/** Retrieves the expanded first invoice for a subscription-mode Checkout session. */
const getCheckoutSubscription = async (stripe, session) => {
  const subscriptionId = getStripeObjectId(session.subscription);
  if (!subscriptionId) return null;
  try {
    return await stripe.subscriptions.retrieve(subscriptionId, { expand: ['latest_invoice'] });
  } catch (error) {
    if (error?.code === 'resource_missing') return null;
    throw error;
  }
};

/** Resolves a refundable payment using both legacy invoice fields and the current payments API. */
const resolveCheckoutRefundTarget = async (stripe, session, subscription) => {
  const embeddedTarget = getCheckoutRefundTarget(session, subscription);
  if (embeddedTarget) return embeddedTarget;

  const invoiceId = getStripeObjectId(subscription?.latest_invoice);
  if (!invoiceId || !stripe.invoicePayments?.list) return null;
  const invoicePayments = await stripe.invoicePayments.list({ invoice: invoiceId, limit: 10 });
  return getCheckoutRefundTarget(session, {
    latest_invoice: { payments: { data: invoicePayments.data || [] } },
  });
};

/** Prevents a paid late Checkout from being cleaned up without its required refund. */
const ensurePaidCheckoutHasRefundTarget = (session, refundTarget) => {
  if (session.payment_status !== 'paid' || refundTarget) return;
  throw new Error(`Unable to identify payment for deleted-account Checkout session ${session.id}.`);
};

/** Creates the refund only when Checkout actually produced a refundable payment. */
const refundBlockedCheckout = async (stripe, session, refundTarget) => {
  if (!refundTarget) return;
  await stripe.refunds.create(refundTarget, {
    idempotencyKey: `account-deletion-checkout-refund:${session.id}`,
  });
};

/**
 * Refunds a Checkout payment that completed after account deletion, then removes
 * the newly created Stripe customer. Throwing keeps the webhook retryable.
 */
const cleanupBlockedCheckoutSession = async (
  session,
  { stripe = getStripeClient(), canWrite = canWriteEntitlementForUid } = {}
) => {
  const uid = await getBlockedCheckoutUid(session, canWrite);
  if (!uid) return false;
  if (!stripe) throw new Error('Stripe is not configured for late Checkout cleanup.');

  // An unpaid Checkout still creates a Stripe customer and subscription, so the
  // customer must be deleted even though there is no payment to refund.
  if (session.payment_status !== 'unpaid') {
    const subscription = await getCheckoutSubscription(stripe, session);
    const refundTarget = await resolveCheckoutRefundTarget(stripe, session, subscription);
    ensurePaidCheckoutHasRefundTarget(session, refundTarget);
    await refundBlockedCheckout(stripe, session, refundTarget);
  }

  await deleteStripeCustomer({ stripe, customerId: getStripeObjectId(session.customer) });
  console.warn('[billing] checkout:refunded-deleted-user', {
    uid,
    sessionId: redactIdentifier(session.id),
  });
  return true;
};

/** Records billing metric events with safe error handling. */
const recordBillingMetricEventSafely = async (eventType) => {
  try {
    await recordBillingMetricEvent(eventType);
  } catch (error) {
    console.warn('[billing] metrics:nonfatal', {
      eventType,
      error: error instanceof Error ? error.message : 'Unknown billing metrics failure',
    });
  }
};

/** Applies checkout completion using current subscription state when available. */
const handleCheckoutSessionCompleted = async (event, stripe) => {
  const session = event.data.object;
  if (session.metadata?.gfcTrialCard) {
    await trial.applyTrialCard(session, trialStripe(stripe));
    return;
  }
  let trialSubscription;
  if (session.metadata?.gfcTrial) {
    trialSubscription = await resolveAuthoritativeSubscription(stripe, event);
    if (!trialSubscription?.status) throw new Error('Trial subscription status is unavailable.');
    await trialStore.startTrialRecord(trialStore.getLegacyTrialDatabase(), trialSubscription);
  }
  const cleanupDeps = { stripe: stripe || getStripeClient(), canWrite: canWriteEntitlementForUid, redactIdentifier };
  if (await cleanupBlockedCheckoutSession(session, cleanupDeps)) return;
  const entitlementWrite = trialSubscription
    ? createSubscriptionEntitlementWrite(trialSubscription)
    : await buildCheckoutEntitlementWrite(stripe, event, session);
  const result = await writeEntitlement(entitlementWrite, event);
  if (!result?.applied && await cleanupBlockedCheckoutSession(session, cleanupDeps)) return;
  if (result?.applied) await recordBillingMetricEventSafely('premium_upgrade');
};

/** Applies the subscription lifecycle event to the entitlement document. */
const handleSubscriptionEvent = async (event) => {
  if (trial.trialEndUnix(event.data.object)) {
    await trialStore.startTrialRecord(trialStore.getLegacyTrialDatabase(), event.data.object);
  } else if (['customer.subscription.paused', 'customer.subscription.resumed'].includes(event.type)) {
    return;
  }
  const result = await writeEntitlement(createSubscriptionEntitlementWrite(event.data.object), event);
  if (!result?.applied) {
    console.warn('[billing] subscription-event:skipped-deleted-user', {
      subscriptionId: redactIdentifier(event.data.object.id),
      eventType: event.type,
    });
  }
  if (event.type === 'customer.subscription.deleted') {
    await recordBillingMetricEventSafely('premium_cancellation');
  }
};

/** Checks whether an invoice belongs to a deleted account. */
const isInvoiceForDeletedAccount = (subscription, invoice, customerId) => {
  const uid = resolveInvoiceUid(subscription, invoice);
  return uid
    ? isAccountDeletionBlocked(getAdminDb(), uid)
    : isStripeCustomerDeletionBlocked(getAdminDb(), customerId);
};

/** Refunds a late invoice payment when its account deletion has started or finished. */
const refundInvoiceForDeletedAccount = async (invoice, stripe) => {
  const customerId = getStripeObjectId(invoice.customer);
  await refundDeletedAccountInvoice(invoice, { stripe: stripe || getStripeClient(), customerId });
};

/** Applies invoice notifications from the current authoritative subscription state. */
const handleInvoiceEvent = async (event, stripe) => {
  const subscription = await resolveAuthoritativeSubscription(stripe, event);
  const invoice = event.data.object;
  const invoiceCustomerId = getStripeObjectId(invoice.customer);
  if (!subscription) {
    // The subscription no longer exists (for example account deletion removed it
    // before a delayed payment event arrived). That payment still needs a refund.
    if (await isInvoiceForDeletedAccount(null, invoice, invoiceCustomerId)) {
      await refundInvoiceForDeletedAccount(invoice, stripe);
      return;
    }
    console.warn('[billing] invoice:skipped-no-subscription', { eventId: event.id, eventType: event.type });
    return;
  }
  const result = await writeEntitlement(createSubscriptionEntitlementWrite(subscription), event);
  const shouldRefund = result?.reason === 'deleted-user' ||
    (result?.reason === 'missing-target' && await isInvoiceForDeletedAccount(subscription, invoice, invoiceCustomerId));
  if (shouldRefund) {
    await refundInvoiceForDeletedAccount(invoice, stripe);
  }
};

const webhookHandlers = {
  'checkout.session.completed': handleCheckoutSessionCompleted,
  'checkout.session.expired': (event) => event.data.object.metadata?.gfcTrial
    ? trialStore.releaseTrialCheckout(trialStore.getLegacyTrialDatabase(), event.data.object) : undefined,
  'customer.subscription.paused': handleSubscriptionEvent,
  'customer.subscription.resumed': handleSubscriptionEvent,
  'customer.subscription.updated': handleSubscriptionEvent,
  'customer.subscription.deleted': handleSubscriptionEvent,
  'invoice.paid': handleInvoiceEvent,
  'invoice.payment_failed': handleInvoiceEvent,
};

/** Returns the event handler for a Stripe webhook type, if the app cares about it. */
const getWebhookHandler = (eventType) => webhookHandlers[eventType] || null;

/** Handles checkout completion and subscription lifecycle events from Stripe. */
const handleWebhookEvent = async (event, stripe) => {
  console.log('[billing] webhook:event', event.type);

  const handler = getWebhookHandler(event.type);
  if (!handler) {
    console.log('[billing] webhook:ignored', event.type);
    return;
  }

  await handler(event, stripe);
};

/** Writes the public billing config response used by the client. */
const handleBillingConfig = (_req, res) => {
  const publicConfig = getPublicBillingConfig();
  res.json({
    billingEnabled: publicConfig.billingEnabled,
    checkoutEnabled: publicConfig.checkoutEnabled,
    annualPromoActive: publicConfig.annualPromoActive,
    monthlyDisplayPrice: publicConfig.monthlyDisplayPrice,
    annualDisplayPrice: publicConfig.annualDisplayPrice,
    ...(publicConfig.premiumTrialEnabled ? { premiumTrialEnabled: true } : {}),
  });
};

/** Handles webhook requests once Stripe availability has been confirmed. */
const processWebhookRequest = async (req, res, stripe, webhookSecret) => {
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], webhookSecret);
  } catch (error) {
    sendBillingError({
      req,
      res,
      error,
      fallbackMessage: 'Invalid Stripe webhook payload.',
      failureCode: 'billing_webhook_invalid',
      statusCode: 400,
    });
    return;
  }

  // Failures after signature verification are server-side problems. Answering
  // 5xx keeps Stripe retrying and stops blaming the sender for an outage.
  try {
    await handleWebhookEvent(event, stripe);
    res.status(200).json({ received: true });
  } catch (error) {
    sendBillingError({
      req,
      res,
      error,
      fallbackMessage: 'Stripe webhook processing failed.',
      failureCode: 'billing_webhook_processing_failed',
      statusCode: 500,
    });
  }
};

/** Rejects webhook requests when Stripe is not fully configured. */
const handleBillingWebhook = async (req, res) => {
  const stripe = getStripeClient();
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !webhookSecret) {
    res.status(503).json({ error: 'Stripe webhooks are not configured on this deployment.' });
    return;
  }

  await processWebhookRequest(req, res, stripe, webhookSecret);
};

/** Generic wrapper for billing JSON routes with shared error handling. */
const wrapBillingJsonRoute = ({ handler, fallbackMessage, failureCode }) => async (req, res) => {
  try {
    await handler(req, res);
  } catch (error) {
    sendBillingError({ req, res, error, fallbackMessage, failureCode });
  }
};

/** Registers the billing endpoints on the existing hosted-service Express app. */
const registerBillingRoutes = (app, express) => {
  registerBillingRoutesImpl({
    app,
    express,
    webhookRateLimit,
    checkoutRateLimit,
    portalRateLimit,
    handleBillingConfig,
    handleBillingWebhook,
    handleCheckout,
    handleBillingPortal,
    wrapBillingJsonRoute,
  });
};

module.exports = {
  canWriteEntitlementForUid,
  cleanupBlockedCheckoutSession,
  getCheckoutRefundTarget,
  registerBillingRoutes,
  wrapBillingJsonRoute,
  __testing: {
    handleCheckout,
    handleWebhookEvent,
    processWebhookRequest,
    resolveAuthoritativeSubscription,
  },
};
