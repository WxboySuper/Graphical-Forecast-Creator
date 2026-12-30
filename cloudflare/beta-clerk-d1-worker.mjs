// @codescene(disable:"Lines of Code in a Single File", disable:"Number of Functions in a Single Module")
import { createUserEnsurer, forgetUserSnapshot, emailSnapshotKey } from './beta-user-migration.mjs';
import { isValidCloudCyclePayload } from '../server/cloud-cycle-payload.js';
import { LEGACY_CLOUD_CYCLE_WORKSPACE, getCloudCycleQuota, getCloudCycleWorkspace } from '../server/cloud-cycle-quota.js';
import { isFrozenWrite, isWriteFreezeEnabled, writeFreezeResponse } from './write-freeze.mjs';
import { resolveFlag } from '../server/lib/flags.js';
import { getFutureCancelAtUnix, getSubscriptionPeriodEndUnix } from '../server/billing-stripe-period.js';
import { BODY_LIMITS, MAX_CYCLE_BYTES, decodePathId, isObject, json, mapStripeInterval, parseJson, readBearer, readLimitedBody, timingSafeStringEqual, verifyStripeSignature } from './beta-worker-utils.mjs';
import { readAdminMetrics } from './beta-admin-metrics.mjs';
import { verifyWebhook } from '@clerk/backend/webhooks';
import { authenticate, clearAuthProfileCache } from './beta-worker-auth.mjs';
import { createDesktopSignInTicket } from './beta-desktop-sign-in.mjs';
import { captureBetaWorkerError, captureBetaWorkerRequest, handleAppHealthCheck, handleHealthCheck, handleSentryTunnel, scrubBetaWorkerText } from './beta-worker-observability.mjs';
import { purgeExpiredShareLinks, handlePublicShareLinkRequest, handleShareLinkRoutes } from './share-links.mjs';
import { betaApiRouteTags } from './beta-worker-route-tags.mjs';
import { RATE_LIMIT_BINDINGS, isRateLimited, rateLimitedResponse, routeRateLimitResponse } from './beta-worker-rate-limit.mjs';
import { formatErrorForLog } from './log-scrub.mjs';
import { serveGuardedAsset } from './asset-guard.mjs';
import { readBetterStackConfig, runTrackedOpsStateTeardown } from './tstm-status-sync.mjs';
import { runMesoscaleStatusSync } from './mesoscale-status-sync.mjs';
import tstmWorker, { TSTM_STATUS_SYNC_CRON, runTstmStatusSyncFromEnv, tstmCorsResponse } from './tstm-worker.mjs';
import { isHostedCustomProductsEnabled, isValidCustomProductCreate, isValidCustomProductRevision } from './custom-product-rules.mjs';
import { hasExactKeys, isBoundedText, isValidWorkflowOutlookVersion } from './firestore-rule-checks.mjs';
import { isValidCloudCycleDocument } from './cloud-cycle-rules.mjs';
import trial from '../server/premium-trial.js';
import trialCheckout from '../server/premium-trial-checkout.js';
import trialStore from '../server/premium-trial-store.js';
import billingSubscriptionStatus from '../server/billing-subscription-status.js';
import { stripeForm, queueTrialReminders } from './premium-trial.mjs';
import { deliverTrialReminders } from './premium-trial-delivery.mjs';

const { reserveTrial, findTrial, startTrialRecord, releaseTrialCheckout } = trialStore;
const { LIVE_SUBSCRIPTION_MESSAGE, hasLiveSubscription } = billingSubscriptionStatus;

/** Daily Stripe queue flush and D1 retention cleanup (unchanged pre–Auto-TSTM status sync). */
export const STRIPE_CLEANUP_CRON = '0 4 * * *';

const API_PREFIX = '/api';
export const STRIPE_PROCESSING_CLAIM_WINDOW_MS = 10 * 60 * 1000;
const MAX_CUSTOM_PRODUCTS = 20;
const MAX_USER_RECORDS = 200;
const MAX_WORKFLOW_RECORDS = 200;
const MAX_LIST_PAGE_SIZE = 10;
// Keep this synchronized with the per-user/day limit in 0001_beta_auth_data.sql.
const MAX_PRODUCT_METRIC_DAILY_EVENTS = 500;
export { MAX_PRODUCT_METRIC_DAILY_EVENTS };
const DEFAULT_MONTHLY_DISPLAY_PRICE = '$3/month';
const DEFAULT_ANNUAL_DISPLAY_PRICE = '$30/year';
const PRODUCT_METRIC_EVENT_TYPES = new Set(['account_signup', 'account_signin', 'cycle_saved', 'discussion_saved', 'verification_run', 'cloud_cycle_saved', 'cloud_cycle_loaded']);

async function findMigratedStripeSubscription(env, entitlement) {
  if (typeof entitlement.stripeSubscriptionId === 'string' && entitlement.stripeSubscriptionId.startsWith('sub_')) {
    return stripeRequest(env, `subscriptions/${encodeURIComponent(entitlement.stripeSubscriptionId)}`, null, { method: 'GET' });
  }
  if (typeof entitlement.stripeCustomerId !== 'string' || !entitlement.stripeCustomerId.startsWith('cus_')) return null;
  const result = await stripeRequest(env, `subscriptions?customer=${encodeURIComponent(entitlement.stripeCustomerId)}&status=all&limit=100`, null, { method: 'GET' });
  const subscriptions = Array.isArray(result?.data) ? result.data : [];
  return subscriptions.find((item) => !entitlement.stripeSubscriptionId || item.id === entitlement.stripeSubscriptionId) || null;
}

function buildMigratedStripeEntitlement({ entitlement, attempted, userId, subscription, attemptedAt }) {
  const status = stripeStatus(subscription, 'inactive');
  const active = hasActiveStripeStatus(status);
  const betaOverrideActive = hasBetaOverride(entitlement);
  return {
    ...attempted, uid: userId, premiumActive: betaOverrideActive || active,
    billingStatus: status, stripeSubscriptionId: getSubscriptionId(subscription, entitlement.stripeSubscriptionId),
    cancelAtPeriodEnd: hasCancelAtPeriodEnd(subscription), currentPeriodEnd: stripePeriodEnd(subscription),
    planInterval: stripePlanInterval(subscription, entitlement.planInterval),
    effectiveSource: resolveEffectiveSource(betaOverrideActive, active),
    pendingStripeSync: false, stripeSyncAttemptAt: undefined, updatedAt: attemptedAt,
    // Order marker for the webhook guard: this refresh just read current
    // Stripe state, so a redelivered event created before it must not win.
    lastStripeEventId: undefined, lastStripeEventType: undefined,
    lastStripeEventCreated: Math.floor(Date.parse(attemptedAt) / 1000),
  };
}

const stripeStatus = (subscription, fallback) => subscription?.status || fallback;
const hasActiveStripeStatus = (status) => ['active', 'trialing'].includes(status);
const ENDED_SUBSCRIPTION_STATUSES = new Set(['canceled', 'incomplete_expired']);
const hasBetaOverride = (entitlement) => entitlement.betaOverrideActive === true;
function resolveEffectiveSource(overrideActive, active) {
  if (overrideActive) return 'beta_override';
  if (active) return 'stripe';
  return 'none';
}

async function refreshMigratedStripeEntitlement(env, userId) {
  if (!env.STRIPE_SECRET_KEY) return;
  const entitlement = await readJsonRecord(env.DB, 'user_entitlements', userId);
  if (!entitlement?.pendingStripeSync) return;
  const lastAttempt = Date.parse(entitlement.stripeSyncAttemptAt || '');
  if (Number.isFinite(lastAttempt) && Date.now() - lastAttempt < 15 * 60 * 1000) return;
  const attemptedAt = new Date().toISOString();
  const attempted = { ...entitlement, stripeSyncAttemptAt: attemptedAt };
  await env.DB.prepare(`INSERT INTO user_entitlements (user_id, data_json, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`)
    .bind(userId, JSON.stringify(attempted), attemptedAt).run();
  await refreshMigratedStripeEntitlementFromStripe(env, userId, entitlement, attempted, attemptedAt);
}

async function refreshMigratedStripeEntitlementFromStripe(env, userId, entitlement, attempted, attemptedAt) {
  let stripeShowsActive = false;
  try {
    const subscription = await findMigratedStripeSubscription(env, entitlement);
    stripeShowsActive = hasActiveStripeStatus(stripeStatus(subscription, 'inactive'));
    const updated = buildMigratedStripeEntitlement({ entitlement, attempted, userId, subscription, attemptedAt });
    await env.DB.prepare(`INSERT INTO user_entitlements (user_id, data_json, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`)
      .bind(userId, JSON.stringify(updated), attemptedAt).run();
    if (stripeShowsActive && !updated.premiumActive) reportPaidEntitlementLoss(null, env, 'stripe-entitlement-refresh-non-premium');
  } catch (error) {
    console.warn('[beta-worker] migrated Stripe entitlement sync will retry', formatErrorForLog(error));
    if (stripeShowsActive) reportPaidEntitlementLoss(null, env, 'stripe-entitlement-refresh-failed');
  }
}

const ensureUser = createUserEnsurer(refreshMigratedStripeEntitlement);

const BODY_TOO_LARGE = Symbol('body-too-large');
const readBody = async (request, limit = MAX_CYCLE_BYTES) => {
  const bytes = await readLimitedBody(request, limit);
  if (bytes === null) return BODY_TOO_LARGE;
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
};

/** Builds fetch options for a Stripe API call, with an optional idempotency key header. */
const createStripeRequestOptions = (env, params, { method = 'POST', idempotencyKey = null } = {}) => ({
  method,
  headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, ...(params ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
    ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
  ...(params ? { body: new URLSearchParams(params) } : {}),
  signal: AbortSignal.timeout(8_000),
});

/** Builds an Error carrying the Stripe error code and type from a failed response body. */
const createStripeRequestError = (body) => {
  const error = new Error(body?.error?.message || 'Stripe request failed.');
  error.code = body?.error?.code;
  error.param = body?.error?.param;
  error.stripeType = body?.error?.type;
  return error;
};

/** Sends an authenticated Stripe API request and returns the parsed body, throwing with the Stripe code on failure. */
async function stripeRequest(env, endpoint, params, options = {}) {
  const response = await fetch(`https://api.stripe.com/v1/${endpoint}`, {
    ...createStripeRequestOptions(env, params, options),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw createStripeRequestError(body);
  return body;
}

async function handleAuthenticatedApi(context) {
  const handlers = [
    handleAccountBootstrapAndBilling,
    handleAccountSettingsAndMetrics,
    handleCloudCycleRoutes,
    handleWorkflowAwarenessRoutes,
    handleCustomProductRoutes,
    handleUserRecordRoutes,
    handleDesktopSignInRoutes,
    handleShareLinkRoutes,
  ];
  for (const handler of handlers) {
    const response = await handler(context);
    if (response) return response;
  }
  return json({ error: 'Not found.' }, 404);
}
async function handleAccountBootstrapAndBilling({ request, env, path, user }) {
  if (path === '/api/me/bootstrap' && request.method === 'GET') return bootstrapAccount(env, user);
  if (path === '/api/billing/checkout' && request.method === 'POST') return startBillingCheckout(request, env, user);
  if (path === '/api/billing/portal' && request.method === 'POST') return openBillingPortal(request, env, user);
  if (path === '/api/beta/claim' && request.method === 'POST') return claimBetaAccess(request, env, user);
  return null;
}

async function handleDesktopSignInRoutes({ request, env, path, user }) {
  if (path === '/api/desktop/sign-in-ticket' && request.method === 'POST') return createDesktopSignInTicket(env, user);
  return null;
}

const NO_SNAPSHOT_MIGRATION_WARNING = 'No saved GFC data was found for this sign-in email, so this account starts empty. If you saved data under a different email before, sign in with that email address (it needs to be verified) or contact support. Nothing was deleted or merged, and data saved under the old email is retained.';

async function bootstrapAccount(env, user) {
  return json({
    user: { id: user.clerk_id, email: user.email, displayName: user.display_name, betaAccess: Boolean(user.beta_access), migrationStatus: user.migration_status,
      // The old account id, so the app can find history this device saved under it.
      ...(user.legacy_uid && { legacyUid: user.legacy_uid }),
      migrationWarning: user.migration_status === 'no_match' ? NO_SNAPSHOT_MIGRATION_WARNING : null },
    settings: await readJsonRecord(env.DB, 'user_settings', user.clerk_id),
    entitlement: await readJsonRecord(env.DB, 'user_entitlements', user.clerk_id),
    metrics: await readJsonRecord(env.DB, 'user_metrics', user.clerk_id),
  });
}

function getStripeUnavailableError(env) {
  if (!env.STRIPE_SECRET_KEY) return json({ error: 'Billing is not available on this deployment.' }, 503);
  return null;
}

function getCheckoutPrice(plan, env) {
  if (plan === 'monthly') return env.STRIPE_PRICE_MONTHLY || null;
  if (plan === 'annual') return env.STRIPE_PRICE_ANNUAL_STANDARD || null;
  return null;
}

async function createCheckoutSession(env, params) {
  try {
    return await stripeRequest(env, 'checkout/sessions', params);
  } catch {
    return null;
  }
}

function checkoutSessionResponse(session) {
  if (!session) return json({ error: 'Unable to start checkout with Stripe.' }, 502);
  if (typeof session.url !== 'string' || !session.url) return json({ error: 'Stripe checkout session did not include a URL.' }, 502);
  return json({ url: session.url });
}

async function startBillingCheckout(request, env, user) {
  // Same 5-per-minute checkout limit as the VPS billing route, checked before any Stripe work.
  if (await isRateLimited(env, RATE_LIMIT_BINDINGS.billingCheckout, user.clerk_id)) {
    return rateLimitedResponse('Too many billing requests right now. Please wait a moment and try again.');
  }
  const stripeUnavailable = getStripeUnavailableError(env);
  if (stripeUnavailable) return stripeUnavailable;
  const body = await readBody(request, BODY_LIMITS.billing);
  if (body === BODY_TOO_LARGE) return json({ error: 'Request body is too large.' }, 413);
  const plan = body?.plan;
  const price = getCheckoutPrice(plan, env);
  if (!price) return json({ error: 'This billing plan is not available.' }, 400);
  if (!env.PUBLIC_ORIGIN) return json({ error: 'Billing is not configured.' }, 503);
  const entitlement = await readJsonRecord(env.DB, 'user_entitlements', user.clerk_id) || {};
  if (trial.trialChoice(env, body?.trial)) {
    return startTrialCheckout({ env, user, plan, price, entitlement, choice: body.trial });
  }
  if (hasLiveSubscription(entitlement)) return json({ error: LIVE_SUBSCRIPTION_MESSAGE }, 409);
  const params = buildCheckoutParams({ env, user, plan, price, entitlement });
  const session = await createCheckoutSession(env, params);
  return checkoutSessionResponse(session);
}

function buildCheckoutParams({ env, user, plan, price, entitlement }) {
  return {
    mode: 'subscription', 'line_items[0][price]': price, 'line_items[0][quantity]': '1', allow_promotion_codes: 'true',
    success_url: `${env.PUBLIC_ORIGIN}/account?checkout=success`, cancel_url: `${env.PUBLIC_ORIGIN}/pricing?checkout=cancelled`,
    ...(!entitlement.stripeCustomerId ? { customer_email: user.email } : {}),
    client_reference_id: user.clerk_id,
    'metadata[clerkId]': user.clerk_id, 'metadata[legacyUid]': user.legacy_uid || '', 'metadata[plan]': plan,
    'subscription_data[metadata][clerkId]': user.clerk_id, 'subscription_data[metadata][legacyUid]': user.legacy_uid || '',
    'subscription_data[metadata][plan]': plan,
    ...(entitlement.stripeCustomerId ? { customer: entitlement.stripeCustomerId } : {}),
  };
}

function trialStripe(env) {
  const get = (path) => stripeRequest(env, path, null, { method: 'GET' });
  const post = (path, params, idempotencyKey) => stripeRequest(env, path, stripeForm(params), { idempotencyKey });
  return {
    getSubscription: (id) => get(`subscriptions/${encodeURIComponent(id)}`),
    getInvoice: (id) => get(`invoices/${encodeURIComponent(id)}`),
    payInvoice: (id, paymentMethod, key) => post(`invoices/${encodeURIComponent(id)}/pay`, { payment_method: paymentMethod }, key),
    getSetupIntent: (id) => get(`setup_intents/${encodeURIComponent(id)}`),
    getCheckout: (id) => get(`checkout/sessions/${encodeURIComponent(id)}`),
    createCheckout: (params, key) => post('checkout/sessions', params, key),
    updateSubscription: (id, params, key) => post(`subscriptions/${encodeURIComponent(id)}`, params, key),
    resumeSubscription: (id, key) => post(`subscriptions/${encodeURIComponent(id)}/resume`, {}, key),
  };
}

// A subscription Stripe no longer has counts as none; other Stripe errors still fail the request.
async function getStoredSubscription(stripe, id) {
  return stripe.getSubscription(id).catch((error) => {
    if (error.code === 'resource_missing') return null;
    throw error;
  });
}

async function startTrialCheckout({ env, user, plan, price, entitlement, choice }) {
  const response = await fetchClerkUser(user.clerk_id, env);
  if (!response?.ok) return json({ error: 'Unable to check your verified email right now.' }, 503);
  const profile = await response.json();
  const primary = profile.email_addresses?.find((address) => address.id === profile.primary_email_address_id);
  const email = trial.normalizeTrialEmail(primary?.verification?.status === 'verified' ? primary.email_address : '');
  if (!email) return json({ error: trial.VERIFY }, 403);

  const accountId = user.legacy_uid ? `firebase:${user.legacy_uid}` : user.clerk_id;
  const stripe = trialStripe(env);
  const id = crypto.randomUUID();
  let record = await findTrial(env.DB, accountId, email);
  if (!record) {
    // Any subscription that has not ended (past_due, incomplete, paused, ...) blocks a second one.
    const subscription = entitlement.stripeSubscriptionId
      ? await getStoredSubscription(stripe, entitlement.stripeSubscriptionId) : null;
    if (subscription && !ENDED_SUBSCRIPTION_STATUSES.has(subscription.status) && subscription.status !== 'active') {
      return json({ error: 'Your current subscription needs attention. Open Manage Subscription to review it before starting a trial.' }, 409);
    }
    const existing = subscription?.status === 'active' ? subscription : null;
    if (existing && choice === 'with_card') {
      return json({ error: 'Start the trial on your current subscription. You can update your card in Manage Subscription.' }, 400);
    }
    const checkout = {
      mode: 'subscription', line_items: [{ price, quantity: 1 }],
      success_url: `${env.PUBLIC_ORIGIN}/account?checkout=success`,
      cancel_url: `${env.PUBLIC_ORIGIN}/pricing?checkout=cancelled`,
      // Card trials reuse the account's Stripe customer to keep its billing history. A no-card trial must not: that
      // customer may have a saved default card, which would be charged at trial end instead of pausing.
      ...(choice === 'with_card' && entitlement.stripeCustomerId ? { customer: entitlement.stripeCustomerId } : { customer_email: email }),
      client_reference_id: user.clerk_id,
      metadata: { clerkId: user.clerk_id, legacyUid: user.legacy_uid || '', plan },
    };
    const operation = trialCheckout.createTrialOperation({
      checkout, choice, id, now: Math.floor(Date.now() / 1000), subscription: existing,
    });
    await reserveTrial(env.DB, { id, accountId, email, operation });
    record = await findTrial(env.DB, accountId, email);
  }
  if (!record) return json({ error: 'Try starting your trial again.' }, 409);
  const result = await trialCheckout.executeTrialOperation({
    id, accountId, email, choice, stripe,
    record: {
      id: record.id, accountId: record.account_id, email: record.verified_email,
      startedSubscription: record.started_subscription, operation: JSON.parse(record.operation),
    },
    consume: (subscription) => startTrialRecord(env.DB, subscription),
    release: (session) => releaseTrialCheckout(env.DB, session),
  });
  return result.error ? json({ error: result.error }, result.status) : json(result);
}

async function openBillingPortal(request, env, user) {
  const body = await readBody(request, BODY_LIMITS.billing);
  if (body === BODY_TOO_LARGE) return json({ error: 'Request body is too large.' }, 413);
  if (!env.STRIPE_SECRET_KEY) return json({ error: 'Billing is not available on this deployment.' }, 503);
  if (!env.PUBLIC_ORIGIN) return json({ error: 'Billing is not configured.' }, 503);
  const entitlement = await readJsonRecord(env.DB, 'user_entitlements', user.clerk_id);
  if (!entitlement?.stripeCustomerId) return json({ error: 'No billing account is associated with this user.' }, 400);
  if (trial.premiumTrialEnabled(env) && body?.trialCard === true) {
    const stripe = trialStripe(env);
    const subscription = entitlement.stripeSubscriptionId
      ? await getStoredSubscription(stripe, entitlement.stripeSubscriptionId) : null;
    if (!trial.trialEndUnix(subscription) || !['trialing', 'paused'].includes(subscription.status)
      || subscription.customer !== entitlement.stripeCustomerId) {
      return json({ error: 'No trial is available for this billing account.' }, 400);
    }
    const session = await stripe.createCheckout(
      trial.trialCardSession(subscription, `${env.PUBLIC_ORIGIN}/account`),
    ).catch(() => null);
    return checkoutSessionResponse(session);
  }
  let portal;
  try { portal = await stripeRequest(env, 'billing_portal/sessions', { customer: entitlement.stripeCustomerId, return_url: `${env.PUBLIC_ORIGIN}/account` }); }
  catch { return json({ error: 'Unable to open the Stripe billing portal.' }, 502); }
  if (typeof portal?.url !== 'string' || !portal.url) return json({ error: 'Stripe billing portal session did not include a URL.' }, 502);
  return json({ url: portal.url });
}

function shouldClaimBetaAccess(user, env) {
  if (user.beta_access) return false;
  if (!env.BETA_INVITE_TOKEN) return false;
  return true;
}

async function isValidBetaInvite(body, env) {
  if (!body) return false;
  if (!(await timingSafeStringEqual(body.token, env.BETA_INVITE_TOKEN))) return false;
  if (env.BETA_INVITE_PATH && body.invitePath !== env.BETA_INVITE_PATH) return false;
  return true;
}

async function claimBetaAccess(request, env, user) {
  if (shouldClaimBetaAccess(user, env)) {
    const body = await readBody(request);
    if (body === BODY_TOO_LARGE) return json({ error: 'Request body is too large.' }, 413);
    if (!(await isValidBetaInvite(body, env))) return json({ error: 'Invalid invite.' }, 403);
    await env.DB.prepare('UPDATE users SET beta_access = 1, updated_at = ? WHERE clerk_id = ?').bind(new Date().toISOString(), user.clerk_id).run();
  }
  const updated = await env.DB.prepare('SELECT beta_access FROM users WHERE clerk_id = ?').bind(user.clerk_id).first();
  return json({ betaAccess: Boolean(updated?.beta_access) });
}

async function handleAccountSettingsAndMetrics({ request, env, url, path, user }) {
  const context = { request, env, url, user };
  return ACCOUNT_SETTINGS_ROUTES[`${request.method} ${path}`]?.(context) ?? null;
}

const ACCOUNT_SETTINGS_ROUTES = {
  'GET /api/user/settings': ({ env, user }) => readAccountRecord(env, 'user_settings', 'settings', user),
  'PUT /api/user/settings': ({ request, env, user }) => saveUserSettings(request, env, user),
  'GET /api/user/entitlement': ({ env, user }) => readAccountRecord(env, 'user_entitlements', 'entitlement', user),
  'GET /api/user/metrics': ({ env, user }) => readAccountRecord(env, 'user_metrics', 'metrics', user),
  'GET /api/admin/metrics': ({ url, env, user }) => readAdminMetrics(url, env, user),
  'POST /api/metrics/event': ({ request, env, user }) => recordProductMetric(request, env, user),
};

async function readAccountRecord(env, table, key, user) {
  return json({ [key]: await readJsonRecord(env.DB, table, user.clerk_id) });
}

// Mirrors hasValidClientSettingsKeys in firestore.rules (#2283). `cloudCycles` is deliberately absent:
// the rules refuse it on create and only allow its removal on update, and the PUT replaces the whole
// document, so a settings save that omits it removes the legacy value. The D1 migration strips it too.
const CLIENT_SETTINGS_KEYS = [
  'darkMode', 'baseMapStyle', 'stateBorders', 'counties',
  'ghostOutlooks', 'defaultForecasterName', 'forecastUiVariant',
  'monitorSettings', 'createdAt', 'updatedAt',
];

// Mirrors hasValidClientSettingsFields and isValidGhostOutlooks in firestore.rules (#2283).
const CLIENT_BASE_MAP_STYLES = ['osm', 'carto-light', 'esri-satellite', 'blank'];
const CLIENT_FORECAST_UI_VARIANTS = ['integrated', 'workspace_dock', 'floating_panels', 'tabbed_toolbar'];
const CLIENT_GHOST_OUTLOOK_KEYS = ['tornado', 'wind', 'hail', 'categorical', 'totalSevere', 'day4-8'];

function isValidGhostOutlooks(value) {
  return isObject(value) && hasExactKeys(value, CLIENT_GHOST_OUTLOOK_KEYS)
    && CLIENT_GHOST_OUTLOOK_KEYS.every((key) => typeof value[key] === 'boolean');
}

// Mirrors isValidMonitorSettings in firestore.rules (#2283). The Clerk client also sends the
// local-only `mesoscale` key after bootstrap (see readRemoteSettings), so it is accepted when well formed.
const MONITOR_SETTINGS_KEYS = [
  'radarMode', 'radarProduct', 'radarSite', 'radarOpacity',
  'satelliteProduct', 'satelliteOpacity', 'outlookSource', 'outlookType',
  'mapView', 'animationEnabled', 'animationSpeedMs', 'stormReportsEnabled',
  'stormReportsFilterTornado', 'stormReportsFilterWind', 'stormReportsFilterHail',
  'stormReportsMatchOutlookType', 'alertsEnabled', 'alertsOpacity',
  'alertsShowWatches', 'alertsShowWarnings', 'alertsShowAdvisories',
  'referenceLayers',
];

const isNumberInRange = (value, min, max) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const isUnitInterval = (value) => isNumberInRange(value, 0, 1);

function isValidMapView(view) {
  return isObject(view) && hasExactKeys(view, ['center', 'zoom'])
    && Array.isArray(view.center) && view.center.length === 2
    && isNumberInRange(view.center[0], -90, 90) && isNumberInRange(view.center[1], -180, 180)
    && isNumberInRange(view.zoom, 2, 14);
}

function isValidOutlookSource(source) {
  return isObject(source) && hasExactKeys(source, ['kind', 'id'])
    && ['current', 'local-cycle', 'cloud-cycle'].includes(source.kind)
    && typeof source.id === 'string' && [...source.id].length <= 128;
}

function isValidMesoscaleSettings(mesoscale) {
  return isObject(mesoscale) && hasExactKeys(mesoscale, ['model', 'layers'])
    && ['hrrr', 'rap', 'rrfs'].includes(mesoscale.model)
    && Array.isArray(mesoscale.layers)
    && mesoscale.layers.every((layer) => isObject(layer) && hasExactKeys(layer, ['id', 'opacity'])
      && typeof layer.id === 'string' && layer.id.trim().length > 0 && isUnitInterval(layer.opacity));
}

const isBoolean = (value) => typeof value === 'boolean';

function isValidRadarSettings(monitor) {
  return ['none', 'mrms-conus', 'site'].includes(monitor.radarMode)
    && ['bref-qcd', 'cref-qcd', 'sr-bref', 'sr-bvel'].includes(monitor.radarProduct)
    && typeof monitor.radarSite === 'string' && [...monitor.radarSite].length <= 4
    && isUnitInterval(monitor.radarOpacity);
}

function isValidSatelliteSettings(monitor) {
  return ['none', 'goes-visible', 'goes-longwave', 'goes-water-vapor', 'goes-shortwave'].includes(monitor.satelliteProduct)
    && isUnitInterval(monitor.satelliteOpacity);
}

function isValidOutlookSelection(monitor) {
  return isValidOutlookSource(monitor.outlookSource)
    && ['tornado', 'wind', 'hail', 'categorical'].includes(monitor.outlookType)
    && isValidMapView(monitor.mapView);
}

function isValidAnimationSettings(monitor) {
  return isBoolean(monitor.animationEnabled)
    && Number.isInteger(monitor.animationSpeedMs) && monitor.animationSpeedMs >= 150 && monitor.animationSpeedMs <= 2000;
}

function isValidStormReportSettings(monitor) {
  return isBoolean(monitor.stormReportsEnabled)
    && isBoolean(monitor.stormReportsFilterTornado)
    && isBoolean(monitor.stormReportsFilterWind)
    && isBoolean(monitor.stormReportsFilterHail)
    && isBoolean(monitor.stormReportsMatchOutlookType);
}

function isValidAlertSettings(monitor) {
  return isBoolean(monitor.alertsEnabled)
    && isUnitInterval(monitor.alertsOpacity)
    && isBoolean(monitor.alertsShowWatches)
    && isBoolean(monitor.alertsShowWarnings)
    && isBoolean(monitor.alertsShowAdvisories);
}

function isValidReferenceLayers(value) {
  return isObject(value) && hasExactKeys(value, ['spcMesoscaleDiscussionEnabled'])
    && isBoolean(value.spcMesoscaleDiscussionEnabled);
}

const MONITOR_SECTION_VALIDATORS = [
  isValidRadarSettings,
  isValidSatelliteSettings,
  isValidOutlookSelection,
  isValidAnimationSettings,
  isValidStormReportSettings,
  isValidAlertSettings,
  (monitor) => isValidReferenceLayers(monitor.referenceLayers),
  (monitor) => !Object.hasOwn(monitor, 'mesoscale') || isValidMesoscaleSettings(monitor.mesoscale),
];

function isValidMonitorSettings(monitor) {
  return isObject(monitor) && hasExactKeys(monitor, MONITOR_SETTINGS_KEYS, ['mesoscale'])
    && MONITOR_SECTION_VALIDATORS.every((isValid) => isValid(monitor));
}

// Mirrors the per-field checks in hasValidClientSettingsFields (#2283). Each key is checked only when present.
const CLIENT_FIELD_VALIDATORS = {
  darkMode: isBoolean,
  stateBorders: isBoolean,
  counties: isBoolean,
  ghostOutlooks: isValidGhostOutlooks,
  defaultForecasterName: (value) => typeof value === 'string' && [...value].length <= 200,
  forecastUiVariant: (value) => CLIENT_FORECAST_UI_VARIANTS.includes(value),
  monitorSettings: isValidMonitorSettings,
};

// `carto-dark` is refused for new writes; firestore.rules keeps it only while the stored value is already carto-dark and unchanged.
function isValidClientBaseMapStyle(value, allowLegacyBaseMapStyle) {
  return CLIENT_BASE_MAP_STYLES.includes(value) || (allowLegacyBaseMapStyle && value === 'carto-dark');
}

function hasValidClientSettingsFields(settings, allowLegacyBaseMapStyle = false) {
  const hasValidBaseMapStyle = !Object.hasOwn(settings, 'baseMapStyle')
    || isValidClientBaseMapStyle(settings.baseMapStyle, allowLegacyBaseMapStyle);
  return hasValidBaseMapStyle && Object.entries(CLIENT_FIELD_VALIDATORS)
    .every(([key, isValid]) => !Object.hasOwn(settings, key) || isValid(settings[key]));
}

// Only a save that writes `carto-dark` needs the stored document, so ordinary saves skip the extra read.
async function allowsLegacyBaseMapStyle(env, user, settings) {
  if (settings.baseMapStyle !== 'carto-dark') return false;
  const stored = await readJsonRecord(env.DB, 'user_settings', user.clerk_id);
  return stored?.baseMapStyle === 'carto-dark';
}

async function saveUserSettings(request, env, user) {
  const body = await readBody(request);
  if (body === BODY_TOO_LARGE) return json({ error: 'Request body is too large.' }, 413);
  if (!isObject(body?.settings)) return json({ error: 'Invalid settings.' }, 400);
  const allowLegacy = await allowsLegacyBaseMapStyle(env, user, body.settings);
  if (!Object.keys(body.settings).every((key) => CLIENT_SETTINGS_KEYS.includes(key))
    || !hasValidClientSettingsFields(body.settings, allowLegacy)) {
    return json({ error: 'Invalid settings.' }, 400);
  }
  const dataJson = JSON.stringify(body.settings);
  if (new TextEncoder().encode(dataJson).length > MAX_CYCLE_BYTES) return json({ error: 'Settings are too large.' }, 413);
  await env.DB.prepare(`INSERT INTO user_settings (user_id, data_json, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`)
    .bind(user.clerk_id, dataJson, new Date().toISOString()).run();
  return json({ success: true });
}

async function recordProductMetric(request, env, user) {
  const body = await readBody(request, BODY_LIMITS.metricsEvent);
  if (body === BODY_TOO_LARGE) return json({ error: 'Request body is too large.' }, 413);
  const metric = parseProductMetric(body);
  if (metric.error) return metric.error;
  try {
    await env.DB.prepare(`INSERT INTO product_metric_events (event_id, event_date, installation_id, event_type, user_id)
      VALUES (?, ?, ?, ?, ?)`)
      .bind(crypto.randomUUID(), metric.eventDate, metric.installationId, metric.event, user.clerk_id).run();
  } catch (error) {
    if (String(error?.message || '').includes('product_metric_daily_quota_reached')) return json({ error: 'Daily metrics event limit reached.' }, 429);
    throw error;
  }
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}

function parseProductMetric(body) {
  const installationId = typeof body?.installationId === 'string' ? body.installationId : '';
  if (!PRODUCT_METRIC_EVENT_TYPES.has(body?.event)) return { error: json({ error: 'Invalid product metric event.' }, 400) };
  if (installationId.length < 8) return { error: json({ error: 'Invalid product metric event.' }, 400) };
  if (installationId.length > 128) return { error: json({ error: 'Invalid product metric event.' }, 400) };
  return { installationId, event: body.event, eventDate: new Date().toISOString().slice(0, 10) };
}

async function listCloudCycles(env, user, url) {
  const page = Number(url.searchParams.get('page') || 0);
  if (!Number.isSafeInteger(page) || page < 0) return json({ error: 'Invalid page.' }, 400);
  const result = await env.DB.prepare(`SELECT id, user_id AS userId, label, cycle_date AS cycleDate, metadata_json, created_at AS createdAt, updated_at AS updatedAt
    FROM cloud_cycles WHERE user_id = ? ORDER BY updated_at DESC, id DESC LIMIT ${MAX_LIST_PAGE_SIZE} OFFSET ?`)
    .bind(user.clerk_id, page * MAX_LIST_PAGE_SIZE).all();
  const rows = result.results || [];
  return json({ cycles: rows.map((row) => {
    const stored = parseJson(row.metadata_json) || {};
    const metadata = { id: row.id, userId: row.userId, label: row.label, cycleDate: row.cycleDate,
      createdAt: row.createdAt, updatedAt: row.updatedAt, forecastDays: stored.forecastDays,
      totalOutlooks: stored.totalOutlooks, totalFeatures: stored.totalFeatures, isReadOnly: stored.isReadOnly,
      payloadHash: stored.payloadHash, workspaceId: stored.workspaceId, workflowMetadata: stored.workflowMetadata };
    return { id: row.id, userId: row.userId, label: row.label, cycleDate: row.cycleDate,
      createdAt: row.createdAt, updatedAt: row.updatedAt, workflowMetadata: stored.workflowMetadata, metadata };
  }), nextPage: rows.length === MAX_LIST_PAGE_SIZE ? page + 1 : null });
}

// Same SQL expression as the 0001/0006 quota trigger: a missing workspaceId is legacy Severe.
const CLOUD_CYCLE_WORKSPACE_SQL = `COALESCE(json_extract(metadata_json, '$.workspaceId'), '${LEGACY_CLOUD_CYCLE_WORKSPACE}')`;

// An update-only save (data.updateOnly) must match an existing row in the same workspace.
// A new save counts only against its own workspace's cap; an existing cycle cannot move workspaces.
// Migrated rows (migration_import = 1) count toward the cap too; only the snapshot import itself bypasses it.
async function writeCloudCycle(env, user, data) {
  const now = new Date().toISOString();
  const workspaceId = getCloudCycleWorkspace(data.metadata);
  try {
    return await env.DB.prepare(`INSERT INTO cloud_cycles
      (id, user_id, label, cycle_date, metadata_json, payload_json, payload_bytes, created_at, updated_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM cloud_cycles WHERE user_id = ? AND id = ? AND ${CLOUD_CYCLE_WORKSPACE_SQL} = ?)
        OR (? = 0 AND NOT EXISTS (SELECT 1 FROM cloud_cycles WHERE user_id = ? AND id = ?)
          AND (SELECT COUNT(*) FROM cloud_cycles WHERE user_id = ? AND ${CLOUD_CYCLE_WORKSPACE_SQL} = ?) < ?)
      ON CONFLICT(user_id, id) DO UPDATE SET label = excluded.label, cycle_date = excluded.cycle_date,
        metadata_json = json_set(excluded.metadata_json, '$.createdAt', COALESCE(json_extract(cloud_cycles.metadata_json, '$.createdAt'), json_extract(excluded.metadata_json, '$.createdAt'))),
        payload_json = excluded.payload_json, payload_bytes = excluded.payload_bytes, updated_at = excluded.updated_at`)
      .bind(data.id, user.clerk_id, data.label, data.cycleDate, JSON.stringify({ ...data.metadata, userId: user.clerk_id }),
        data.payloadJson, data.bytes, now, now,
        user.clerk_id, data.id, workspaceId,
        data.updateOnly ? 1 : 0,
        user.clerk_id, data.id,
        user.clerk_id, workspaceId, getCloudCycleQuota(workspaceId)).run();
  } catch (error) {
    const response = cloudCycleWriteError(error);
    if (response) return { response };
    throw error;
  }
}

function cloudCycleWriteError(error) {
  const message = String(error?.message || '');
  if (message.includes('cloud_cycle_quota_reached')) return json({ error: 'Cloud storage quota reached.' }, 409);
  if (message.includes('cloud_cycle_too_large') || message.includes('CHECK constraint failed')) return json({ error: 'Cloud cycle is too large.' }, 413);
  return null;
}

function parseCloudCycleInput(body, userId) {
  if (body === BODY_TOO_LARGE) return { response: json({ error: 'Request body is too large.' }, 413) };
  const data = normalizeCloudCycleInput(body);
  if (!hasValidCloudCycleFields(data, userId)) return invalidCloudCycleInput();
  if (!isJsonText(data.payloadJson)) return invalidCloudCycleInput();
  return { data };
}

function normalizeCloudCycleInput(body) {
  const payloadJson = typeof body?.payloadJson === 'string' ? body.payloadJson : '';
  return {
    id: normalizedString(body?.id), label: normalizedString(body?.label),
    cycleDate: typeof body?.cycleDate === 'string' ? body.cycleDate : '', payloadJson,
    bytes: new TextEncoder().encode(payloadJson).length, metadata: body?.metadata, updateOnly: body?.updateOnly === true,
  };
}

function normalizedString(value) { return typeof value === 'string' ? value.trim() : ''; }

// This Worker is the beta deployment, so the Winter payload follows the beta flag value.
const WINTER_WORKSPACE_ENABLED = resolveFlag('winterWorkspace', 'beta') === true;

function hasValidCloudCycleFields(data, userId) {
  return hasValidCloudCycleId(data.id) && hasValidCloudCycleLabel(data.label)
    && hasValidCloudCycleDate(data.cycleDate) && data.bytes <= MAX_CYCLE_BYTES && isObject(data.metadata)
    && getCloudCycleQuota(getCloudCycleWorkspace(data.metadata)) > 0
    && isValidCloudCycleDocument(data, userId)
    && isValidCloudCyclePayload({ payloadJson: data.payloadJson, metadata: data.metadata, winterEnabled: WINTER_WORKSPACE_ENABLED });
}

function hasValidCloudCycleId(id) { return Boolean(id && id.length <= 128 && !id.includes('/')); }
function hasValidCloudCycleLabel(label) { return Boolean(label && label.length <= 200); }
function hasValidCloudCycleDate(cycleDate) { return Boolean(cycleDate && cycleDate.length <= 32); }
function isJsonText(value) { try { JSON.parse(value); return true; } catch { return false; } }
function invalidCloudCycleInput() { return { response: json({ error: 'Invalid cloud cycle payload.' }, 400) }; }

async function requirePremiumCloudStorage(env, user) {
  const entitlement = await readJsonRecord(env.DB, 'user_entitlements', user.clerk_id);
  return entitlement?.premiumActive === true ? null : json({ error: 'Premium cloud storage is required.' }, 403);
}

async function requirePremiumCustomProducts(env, user) {
  const entitlement = await readJsonRecord(env.DB, 'user_entitlements', user.clerk_id);
  return entitlement?.premiumActive === true ? null : json({ error: 'Premium is required to create or edit custom products.' }, 403);
}

// Zero changes means no row matched: an existing cycle is in another workspace, otherwise it is missing or over its cap.
async function cloudCycleSaveResult(env, user, id, saved, updateOnly) {
  if (saved.response) return saved.response;
  if (saved.meta.changes) return json({ success: true, data: id });
  const existing = await env.DB.prepare('SELECT 1 AS found FROM cloud_cycles WHERE user_id = ? AND id = ?').bind(user.clerk_id, id).first();
  if (existing) return json({ error: 'Cloud cycle belongs to another workspace.' }, 409);
  return updateOnly
    ? json({ error: 'Cloud cycle not found.' }, 404)
    : json({ error: 'Cloud storage quota reached.' }, 409);
}

async function saveCloudCycle(request, env, user) {
  // Same 30-per-minute save limit as the VPS cloud-cycle route. It runs before the body is read, as the VPS does.
  if (await isRateLimited(env, RATE_LIMIT_BINDINGS.cloudCycleSave, user.clerk_id)) {
    return rateLimitedResponse('Too many cloud cycle saves right now. Please wait a moment and try again.');
  }
  const input = parseCloudCycleInput(await readBody(request, BODY_LIMITS.cloudCycleSave), user.clerk_id);
  if (input.response) return input.response;
  const accessError = await requirePremiumCloudStorage(env, user);
  if (accessError) return accessError;
  const saved = await writeCloudCycle(env, user, input.data);
  return cloudCycleSaveResult(env, user, input.data.id, saved, input.data.updateOnly);
}

async function readCloudCycle(env, id, user) {
  const row = await env.DB.prepare('SELECT * FROM cloud_cycles WHERE id = ? AND user_id = ?').bind(id, user.clerk_id).first();
  if (!row) return json({ error: 'Cloud cycle not found.' }, 404);
  return json({ cycle: { id: row.id, userId: row.user_id, label: row.label, cycleDate: row.cycle_date,
    createdAt: row.created_at, updatedAt: row.updated_at, metadata: parseJson(row.metadata_json), payload: parseJson(row.payload_json) } });
}

async function updateCloudCycleLabel(request, env, id, user) {
  const body = await readBody(request);
  if (body === BODY_TOO_LARGE) return json({ error: 'Request body is too large.' }, 413);
  const label = typeof body?.label === 'string' ? body.label.trim() : '';
  if (!label || label.length > 200) return json({ error: 'Invalid label.' }, 400);
  const updatedAt = new Date().toISOString();
  const result = await env.DB.prepare(`UPDATE cloud_cycles SET label = ?, updated_at = ?,
    metadata_json = json_set(metadata_json, '$.label', ?, '$.updatedAt', ?) WHERE id = ? AND user_id = ?`)
    .bind(label, updatedAt, label, updatedAt, id, user.clerk_id).run();
  return result.meta.changes ? json({ success: true }) : json({ error: 'Cloud cycle not found.' }, 404);
}

async function handleCloudCycleById({ request, env, path, user }) {
  const match = path.match(/^\/api\/cloud-cycles\/([^/]+)$/);
  if (!match) return null;
  const id = decodePathId(match[1]);
  if (!id || id.includes('/')) return json({ error: 'Invalid cloud cycle ID.' }, 400);
  if (request.method === 'GET') return readCloudCycle(env, id, user);
  if (request.method === 'PATCH') {
    // Rename is a write: lapsed premium keeps read and delete, but not rename.
    const accessError = await requirePremiumCloudStorage(env, user);
    if (accessError) return accessError;
    return updateCloudCycleLabel(request, env, id, user);
  }
  if (request.method === 'DELETE') {
    const result = await env.DB.prepare('DELETE FROM cloud_cycles WHERE id = ? AND user_id = ?').bind(id, user.clerk_id).run();
    return result.meta.changes ? json({ success: true }) : json({ error: 'Cloud cycle not found.' }, 404);
  }
  return null;
}

async function handleCloudCycleRoutes(context) {
  const { request, env, path, user, url } = context;
  if (path === '/api/cloud-cycles' && request.method === 'GET') return listCloudCycles(env, user, url);
  if (path === '/api/cloud-cycles' && request.method === 'POST') return saveCloudCycle(request, env, user);
  return handleCloudCycleById(context);
}

async function listWorkflowAwareness(env, url, user) {
  const requestedUserId = url.searchParams.get('userId');
  if (requestedUserId && requestedUserId !== user.clerk_id) return json({ error: 'Account does not match session.' }, 403);
  const page = Number(url.searchParams.get('page') || 0);
  if (!Number.isSafeInteger(page) || page < 0) return json({ error: 'Invalid page.' }, 400);
  const result = await env.DB.prepare(`SELECT cycle_id AS id, data_json FROM workflow_awareness
    WHERE user_id = ? ORDER BY cycle_id LIMIT ${MAX_LIST_PAGE_SIZE} OFFSET ?`)
    .bind(user.clerk_id, page * MAX_LIST_PAGE_SIZE).all();
  const rows = result.results || [];
  return json({ records: rows.map((row) => parseJson(row.data_json)).filter(Boolean),
    nextPage: rows.length === MAX_LIST_PAGE_SIZE ? page + 1 : null });
}

async function saveWorkflowAwareness(request, env, user) {
  const input = parseWorkflowAwarenessInput(await readBody(request));
  if (input.response) return input.response;
  const { cycleId, dataJson } = input;
  const quotaResponse = await checkWorkflowAwarenessQuota(env, user.clerk_id, cycleId);
  if (quotaResponse) return quotaResponse;
  return persistWorkflowAwareness(env, user.clerk_id, cycleId, dataJson);
}

// Mirrors isValidWorkflowAwarenessDocument in firestore.rules (#2282).
const WORKFLOW_RECORD_KEYS = ['consentVersion', 'schemaVersion', 'metadata'];
const WORKFLOW_METADATA_KEYS = ['cycleId', 'workflowId', 'cycleDate', 'status', 'outlookVersions', 'createdAt', 'updatedAt'];

const WORKFLOW_CYCLE_STATUSES = ['in-progress', 'completed', 'completed-with-omissions'];

function isValidWorkflowMetadataFields(metadata) {
  return isBoundedText(metadata.cycleId, 128)
    && isBoundedText(metadata.workflowId, 128)
    && isBoundedText(metadata.cycleDate, 32)
    && WORKFLOW_CYCLE_STATUSES.includes(metadata.status)
    && Array.isArray(metadata.outlookVersions) && metadata.outlookVersions.length <= 32
    && metadata.outlookVersions.every(isValidWorkflowOutlookVersion)
    && isBoundedText(metadata.createdAt, 64)
    && isBoundedText(metadata.updatedAt, 64);
}

function isValidWorkflowRecordEnvelope(record) {
  return isObject(record) && hasExactKeys(record, WORKFLOW_RECORD_KEYS)
    && record.consentVersion === 1 && record.schemaVersion === 1
    && isObject(record.metadata) && hasExactKeys(record.metadata, WORKFLOW_METADATA_KEYS)
    && isValidWorkflowMetadataFields(record.metadata);
}

function invalidWorkflowRecord() { return { response: json({ error: 'Invalid workflow record.' }, 400) }; }

function readWorkflowRecordCycleId(body) {
  const metadata = body?.record?.metadata;
  if (!isObject(metadata) || typeof metadata.cycleId !== 'string') return null;
  const cycleId = metadata.cycleId.trim();
  return cycleId && !cycleId.includes('/') ? cycleId : null;
}

function parseWorkflowAwarenessInput(body) {
  if (body === BODY_TOO_LARGE) return { response: json({ error: 'Request body is too large.' }, 413) };
  const cycleId = readWorkflowRecordCycleId(body);
  if (!cycleId) return invalidWorkflowRecord();
  body.record.metadata.cycleId = cycleId;
  if (!isValidWorkflowRecordEnvelope(body.record)) return invalidWorkflowRecord();
  const dataJson = JSON.stringify(body.record);
  if (new TextEncoder().encode(dataJson).length > MAX_CYCLE_BYTES) return { response: json({ error: 'Workflow record is too large.' }, 413) };
  return { cycleId, dataJson };
}

async function checkWorkflowAwarenessQuota(env, userId, cycleId) {
  const existingCount = await env.DB.prepare('SELECT COUNT(*) AS count FROM workflow_awareness WHERE user_id = ? AND migration_import = 0').bind(userId).first();
  if (Number(existingCount?.count || 0) >= MAX_WORKFLOW_RECORDS) {
    const existing = await env.DB.prepare('SELECT 1 AS found FROM workflow_awareness WHERE user_id = ? AND cycle_id = ?')
      .bind(userId, cycleId).first();
    if (!existing) return json({ error: 'Workflow record quota reached.' }, 409);
  }
  return null;
}

async function persistWorkflowAwareness(env, userId, cycleId, dataJson) {
  try {
    await env.DB.prepare(`INSERT INTO workflow_awareness (user_id, cycle_id, data_json) VALUES (?, ?, ?)
      ON CONFLICT(user_id, cycle_id) DO UPDATE SET data_json = excluded.data_json`)
      .bind(userId, cycleId, dataJson).run();
  } catch (error) {
    if (String(error?.message || '').includes('workflow_awareness_quota_reached')) return json({ error: 'Workflow record quota reached.' }, 409);
    throw error;
  }
  return json({ success: true });
}

async function handleWorkflowDelete(env, path, user) {
  const awarenessMatch = path.match(/^\/api\/workflow-awareness\/([^/]+)$/);
  const cycleId = awarenessMatch ? decodePathId(awarenessMatch[1]) : null;
  if (hasInvalidWorkflowDeleteCycleId(awarenessMatch, cycleId)) return json({ error: 'Invalid cycle ID.' }, 400);
  const query = workflowDeleteQuery(env.DB, user.clerk_id, cycleId);
  await query.run();
  return json({ success: true });
}

function hasInvalidWorkflowDeleteCycleId(awarenessMatch, cycleId) {
  if (!awarenessMatch) return false;
  if (!cycleId) return true;
  return cycleId.includes('/');
}

function workflowDeleteQuery(db, userId, cycleId) {
  if (cycleId === null) return db.prepare('DELETE FROM workflow_awareness WHERE user_id = ?').bind(userId);
  return db.prepare('DELETE FROM workflow_awareness WHERE user_id = ? AND cycle_id = ?').bind(userId, cycleId);
}

async function handleWorkflowAwarenessRoutes(context) {
  const routes = {
    'GET /api/workflow-awareness': () => listWorkflowAwareness(context.env, context.url, context.user),
    'PUT /api/workflow-awareness': () => saveWorkflowAwareness(context.request, context.env, context.user),
    'DELETE /api/workflow-awareness': () => handleWorkflowDelete(context.env, context.path, context.user),
  };
  const match = context.path === '/api/workflow-awareness' || /^\/api\/workflow-awareness\/[^/]+$/.test(context.path);
  if (context.request.method === 'DELETE' && match) return routes['DELETE /api/workflow-awareness']();
  return routes[`${context.request.method} ${context.path}`]?.() ?? null;
}

async function listCustomProducts(env, url, user) {
  const page = Number(url.searchParams.get('page') || 0);
  if (!Number.isSafeInteger(page) || page < 0) return json({ error: 'Invalid page.' }, 400);
  const result = await env.DB.prepare(`SELECT data_json FROM custom_products WHERE user_id = ? ORDER BY slot_id LIMIT ${MAX_LIST_PAGE_SIZE} OFFSET ?`)
    .bind(user.clerk_id, page * MAX_LIST_PAGE_SIZE).all();
  const rows = result.results || [];
  return json({ products: rows.map((row) => parseJson(row.data_json)).filter(Boolean),
    nextPage: rows.length === MAX_LIST_PAGE_SIZE ? page + 1 : null });
}

async function reserveCustomProductSlot(env, userId, product, dataJson) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await insertCustomProductSlot(env, userId, product.id, dataJson);
    } catch (error) {
      const failure = await classifyCustomProductSlotFailure({ db: env.DB, error, userId, productId: product.id, attempt });
      if (failure) return failure;
    }
  }
}

async function insertCustomProductSlot(env, userId, productId, dataJson) {
  const slots = customProductSlotValues();
  const result = await env.DB.prepare(`WITH slots(slot_id) AS (VALUES ${slots})
    INSERT INTO custom_products (user_id, slot_id, product_id, data_json)
    SELECT ?, slots.slot_id, ?, ? FROM slots
    WHERE NOT EXISTS (SELECT 1 FROM custom_products WHERE user_id = ? AND slot_id = slots.slot_id)
      AND (SELECT COUNT(*) FROM custom_products WHERE user_id = ? AND migration_import = 0) < ?
    ORDER BY CASE WHEN slots.slot_id LIKE 'product-%' THEN 0 ELSE 1 END, slots.slot_id LIMIT 1`)
    .bind(userId, productId, dataJson, userId, userId, MAX_CUSTOM_PRODUCTS).run();
  return result.meta.changes ? null : json({ error: 'Custom product limit reached.' }, 409);
}

function customProductSlotValues() {
  return [...Array.from({ length: MAX_CUSTOM_PRODUCTS }, (_, index) => `('product-${String(index + 1).padStart(2, '0')}')`),
    ...Array.from({ length: MAX_CUSTOM_PRODUCTS }, (_, index) => `('active-${String(index + 1).padStart(2, '0')}')`)].join(', ');
}

async function classifyCustomProductSlotFailure({ db, error, userId, productId, attempt }) {
  const message = String(error?.message || '');
  if (message.includes('custom_product_quota_reached')) return json({ error: 'Custom product limit reached.' }, 409);
  if (!message.includes('UNIQUE constraint failed')) throw error;
  const duplicate = await db.prepare('SELECT 1 AS found FROM custom_products WHERE user_id = ? AND product_id = ?').bind(userId, productId).first();
  if (duplicate) return json({ error: 'Custom product already exists.' }, 409);
  return attempt ? json({ error: 'Custom product limit reached. Refresh and try again.' }, 409) : null;
}

async function createCustomProduct(request, env, user) {
  if (!isHostedCustomProductsEnabled(env)) return hostedCustomProductsDisabled();
  const denied = await requirePremiumCustomProducts(env, user);
  if (denied) return denied;
  const input = parseNewCustomProduct(await readBody(request), user.clerk_id);
  if (input.response) return input.response;
  const failure = await reserveCustomProductSlot(env, user.clerk_id, input.product, input.dataJson);
  return failure || json({ success: true, product: input.product });
}

function parseNewCustomProduct(body, userId) {
  if (body === BODY_TOO_LARGE) return { response: json({ error: 'Request body is too large.' }, 413) };
  const product = body?.product;
  const result = normalizeNewCustomProduct(product, userId);
  if (result.response) return result;
  return hasValidPayloadSize(result.dataJson) ? result : oversizedCustomProduct();
}

function normalizeNewCustomProduct(product, userId) {
  if (!isObject(product)) return invalidCustomProduct();
  const productId = typeof product.id === 'string' ? product.id.trim() : '';
  if (productId.includes('/') || !isNewProductOwner(product, userId)) return invalidCustomProduct();
  product.id = productId;
  if (!isValidCustomProductCreate(product, userId)) return invalidCustomProduct();
  return { product, dataJson: JSON.stringify(product) };
}

function hostedCustomProductsDisabled() {
  return json({ error: 'Hosted custom products are not enabled on this deployment.' }, 503);
}

function invalidCustomProduct() { return { response: json({ error: 'Invalid custom product.' }, 400) }; }

function isNewProductOwner(product, userId) { return product?.userId === userId && product?.version === 1 && product?.builtIn !== true; }
function hasValidPayloadSize(dataJson) { return new TextEncoder().encode(dataJson).length <= MAX_CYCLE_BYTES; }
function oversizedCustomProduct() { return { response: json({ error: 'Custom product is too large.' }, 413) }; }

async function patchCustomProduct({ request, env, user, productId, currentRow, current }) {
  if (!isHostedCustomProductsEnabled(env)) return hostedCustomProductsDisabled();
  const denied = await requirePremiumCustomProducts(env, user);
  if (denied) return denied;
  const body = await readBody(request);
  if (body === BODY_TOO_LARGE) return json({ error: 'Request body is too large.' }, 413);
  const input = parseCustomProductPatch(body, productId, user.clerk_id, current);
  if (input.response) return input.response;
  const { product, dataJson } = input;
  const result = await env.DB.prepare(`UPDATE custom_products SET data_json = ? WHERE user_id = ? AND slot_id = ? AND product_id = ? AND json_extract(data_json, '$.version') = ?`)
    .bind(dataJson, user.clerk_id, currentRow.slot_id, productId, current.version).run();
  return result.meta.changes ? json({ success: true, product }) : json({ error: 'This product changed in another session. Refresh and try again.' }, 409);
}

function parseCustomProductPatch(body, productId, userId, current) {
  const product = body?.product;
  if (!isObject(body)) return invalidCustomProduct();
  if (!matchesProductIdentity(product, productId, userId) || !hasValidProductPatchVersion(product, body.expectedVersion)) {
    return invalidCustomProduct();
  }
  if (!isCurrentProductVersion(product, body.expectedVersion, current.version)) return changedProductResponse();
  if (!isValidCustomProductRevision(product, current, userId)) return invalidCustomProduct();
  const dataJson = JSON.stringify(product);
  return hasValidPayloadSize(dataJson) ? { product, dataJson } : oversizedCustomProduct();
}

function matchesProductIdentity(product, productId, userId) {
  return isObject(product) && product.id === productId && product.userId === userId && product.builtIn !== true;
}

function hasValidProductPatchVersion(product, expectedVersion) {
  return Number.isInteger(expectedVersion) && Number.isInteger(product.version) && product.version === expectedVersion + 1;
}

function isCurrentProductVersion(product, expectedVersion, currentVersion) {
  return expectedVersion === currentVersion && product.version === currentVersion + 1;
}

function changedProductResponse() {
  return { response: json({ error: 'This product changed in another session. Refresh and try again.' }, 409) };
}

async function deleteCustomProduct({ request, env, user, productId, currentRow, current }) {
  const input = await readExpectedProductVersion(request, current.version);
  if (input.response) return input.response;
  const result = await env.DB.prepare(`DELETE FROM custom_products WHERE user_id = ? AND slot_id = ? AND product_id = ?
    AND json_extract(data_json, '$.version') = ?`).bind(user.clerk_id, currentRow.slot_id, productId, input.version).run();
  return result.meta.changes ? json({ success: true }) : json({ error: 'This product changed in another session. Refresh and try again.' }, 409);
}

async function readExpectedProductVersion(request, currentVersion) {
  const ifMatch = request.headers.get('If-Match')?.trim() || '';
  const body = ifMatch ? null : await readBody(request);
  if (body === BODY_TOO_LARGE) return { response: json({ error: 'Request body is too large.' }, 413) };
  const version = versionFromIfMatch(ifMatch, body?.expectedVersion, currentVersion);
  if (!Number.isInteger(version) || version !== currentVersion) return { response: json({ error: 'This product changed in another session. Refresh and try again.' }, 409) };
  return { version };
}

function versionFromIfMatch(ifMatch, bodyVersion, currentVersion) {
  if (!ifMatch) return bodyVersion;
  if (ifMatch === '*') return currentVersion;
  const headerVersions = [...ifMatch.matchAll(/(?:^|,\s*)(?:W\/)?"?(\d+)"?(?=\s*(?:,|$))/g)].map((match) => Number(match[1]));
  return headerVersions.includes(currentVersion) ? currentVersion : NaN;
}

async function updateCustomProduct({ request, env, path, user }) {
  const match = path.match(/^\/api\/custom-products\/([^/]+)$/);
  if (!match) return null;
  if (request.method !== 'PATCH' && request.method !== 'DELETE') return json({ error: 'Method not allowed.' }, 405);
  const productId = decodePathId(match[1]);
  if (!productId || productId.includes('/')) return json({ error: 'Invalid custom product ID.' }, 400);
  const currentRow = await env.DB.prepare('SELECT slot_id, data_json FROM custom_products WHERE user_id = ? AND product_id = ?').bind(user.clerk_id, productId).first();
  if (!currentRow) return json({ error: 'Custom product not found.' }, 404);
  const current = parseJson(currentRow.data_json) || {};
  const operation = { request, env, user, productId, currentRow, current };
  if (request.method === 'PATCH') return patchCustomProduct(operation);
  return deleteCustomProduct(operation);
}

async function handleCustomProductRoutes(context) {
  const { request, env, url, path, user } = context;
  if (path === '/api/custom-products' && request.method === 'GET') return listCustomProducts(env, url, user);
  if (path === '/api/custom-products' && request.method === 'POST') return createCustomProduct(request, env, user);
  return updateCustomProduct(context);
}

async function handleUserRecordRoutes({ request, env, url, path, user }) {
  const context = parseUserRecordContext({ request, env, url, path, user });
  if (!context) return null;
  if (context.error) return context.error;
  return dispatchUserRecordRoute(context);
}

function parseUserRecordContext({ request, env, url, path, user }) {
  const match = path.match(/^\/api\/(forecasts|discussions|verifications)(?:\/([^/]+))?$/);
  if (!match) return null;
  const recordType = { forecasts: 'forecast', discussions: 'discussion', verifications: 'verification' }[match[1]];
  const recordId = match[2] ? decodePathId(match[2]) : '';
  if (recordId === null || recordId.includes('/')) return { error: json({ error: 'Invalid record ID.' }, 400) };
  return { request, env, url, user, recordType, recordId };
}

async function dispatchUserRecordRoute(context) {
  const { request, recordId } = context;
  const operation = recordId ? { GET: readUserRecord, DELETE: deleteUserRecord }[request.method] : { GET: listUserRecords, PUT: saveUserRecord }[request.method];
  return operation ? operation(context) : null;
}

async function listUserRecords({ env, url, user, recordType }) {
  const page = Number(url.searchParams.get('page') || 0);
  if (!Number.isSafeInteger(page) || page < 0) return json({ error: 'Invalid page.' }, 400);
  const rows = await env.DB.prepare(`SELECT record_id, data_json, created_at, updated_at FROM user_records
    WHERE user_id = ? AND record_type = ? ORDER BY updated_at DESC, record_id DESC LIMIT ${MAX_LIST_PAGE_SIZE} OFFSET ?`)
    .bind(user.clerk_id, recordType, page * MAX_LIST_PAGE_SIZE).all();
  const results = rows.results || [];
  return json({ records: results.map((row) => ({ id: row.record_id, data: parseJson(row.data_json), createdAt: row.created_at, updatedAt: row.updated_at })),
    nextPage: results.length === MAX_LIST_PAGE_SIZE ? page + 1 : null });
}

async function saveUserRecord({ request, env, user, recordType }) {
  const body = await readBody(request);
  if (body === BODY_TOO_LARGE) return json({ error: 'Request body is too large.' }, 413);
  const parsed = parseRecordWrite(body);
  if (parsed.error) return parsed.error;
  const { id, dataJson } = parsed;
  const now = new Date().toISOString();
  let result;
  try {
    result = await env.DB.prepare(`INSERT INTO user_records (user_id, record_type, record_id, data_json, created_at, updated_at)
      SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM user_records WHERE user_id = ? AND record_type = ? AND record_id = ?)
        OR (SELECT COUNT(*) FROM user_records WHERE user_id = ? AND record_type = ?) < ?
      ON CONFLICT(user_id, record_type, record_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`)
      .bind(user.clerk_id, recordType, id, dataJson, now, now, user.clerk_id, recordType, id, user.clerk_id, recordType, MAX_USER_RECORDS).run();
  } catch (error) {
    if (String(error?.message || '').includes('user_record_quota_reached')) return json({ error: 'Record quota reached.' }, 409);
    throw error;
  }
  if (!result.meta.changes) return json({ error: 'Record quota reached.' }, 409);
  return json({ success: true, id });
}

function parseRecordWrite(body) {
  const id = typeof body?.id === 'string' ? body.id.trim() : '';
  if (!id) return { error: json({ error: 'Invalid record.' }, 400) };
  if (id.length > 128) return { error: json({ error: 'Invalid record.' }, 400) };
  if (id.includes('/')) return { error: json({ error: 'Invalid record.' }, 400) };
  if (!isObject(body?.data)) return { error: json({ error: 'Invalid record.' }, 400) };
  const dataJson = JSON.stringify(body.data);
  if (new TextEncoder().encode(dataJson).length > MAX_CYCLE_BYTES) return { error: json({ error: 'Record is too large.' }, 413) };
  return { id, dataJson };
}

async function readUserRecord({ env, user, recordType, recordId }) {
  const row = await env.DB.prepare('SELECT record_id, data_json, created_at, updated_at FROM user_records WHERE user_id = ? AND record_type = ? AND record_id = ?')
    .bind(user.clerk_id, recordType, recordId).first();
  return row ? json({ record: { id: row.record_id, data: parseJson(row.data_json), createdAt: row.created_at, updatedAt: row.updated_at } }) : json({ error: 'Record not found.' }, 404);
}

async function deleteUserRecord({ env, user, recordType, recordId }) {
  await env.DB.prepare('DELETE FROM user_records WHERE user_id = ? AND record_type = ? AND record_id = ?')
    .bind(user.clerk_id, recordType, recordId).run();
  return json({ success: true });
}

async function claimStripeEvent(db, eventId) {
  const claim = await db.prepare('INSERT OR IGNORE INTO stripe_events (event_id, processed_at, status) VALUES (?, ?, ?)')
    .bind(eventId, new Date().toISOString(), 'processing').run();
  if (claim.meta.changes !== 0) return null;
  const prior = await db.prepare('SELECT status, processed_at FROM stripe_events WHERE event_id = ?').bind(eventId).first();
  return recoverStripeEventClaim(db, eventId, prior);
}

const stripeInProgressResponse = () => json({ received: false, error: 'Webhook delivery is already being processed.' }, 503);

async function recoverStripeEventClaim(db, eventId, prior) {
  if (prior?.status === 'completed') return json({ received: true, duplicate: true });
  const age = Date.now() - Date.parse(prior?.processed_at || '');
  if (prior?.status !== 'processing' || age <= STRIPE_PROCESSING_CLAIM_WINDOW_MS) return stripeInProgressResponse();
  const refreshed = await db.prepare(`UPDATE stripe_events SET processed_at = ? WHERE event_id = ? AND status = ? AND processed_at = ?`)
    .bind(new Date().toISOString(), eventId, 'processing', prior.processed_at).run();
  return refreshed.meta.changes ? null : stripeInProgressResponse();
}

async function lookupStripeOwner(db, query, value) {
  return value ? db.prepare(query).bind(value).first() : null;
}

/** Resolves the D1 user for a Stripe event by Clerk ID, legacy uid, then known Stripe customer ID, in that order. */
async function resolveStripeOwner(db, metadata, object, subscription) {
  const clerkId = metadata.clerkId || object.client_reference_id || '';
  const legacyUid = metadata.legacyUid || metadata.uid || '';
  const customerId = [subscription?.customer, object?.customer].find((value) => typeof value === 'string' && value) || '';
  const owner = await findStripeOwner(db, [
    ['SELECT clerk_id FROM users WHERE clerk_id = ?', clerkId],
    ['SELECT clerk_id FROM users WHERE legacy_uid = ?', legacyUid],
    [`SELECT user_id AS clerk_id FROM user_entitlements WHERE json_extract(data_json, '$.stripeCustomerId') = ?`, customerId],
  ]);
  return { owner, clerkId, legacyUid };
}

async function findStripeOwner(db, candidates) {
  for (const [query, value] of candidates) {
    const owner = await lookupStripeOwner(db, query, value);
    if (owner) return owner;
  }
  return null;
}

function buildStripeEntitlement({ ownerId, prior, subscription, object, event }) {
  const status = stripeStatus(subscription, checkoutFallbackStatus(event.type));
  const active = hasActiveStripeStatus(status);
  const betaOverrideActive = hasBetaOverride(prior);
  return {
    ...prior, uid: ownerId, stripeCustomerId: firstNonEmptyString(subscription?.customer, object?.customer, prior.stripeCustomerId),
    stripeSubscriptionId: getSubscriptionId(subscription, object?.subscription), billingStatus: status,
    premiumActive: betaOverrideActive || active, effectiveSource: resolveEffectiveSource(betaOverrideActive, active),
    trialEnd: trial.trialEndUnix(subscription) ? new Date(subscription.trial_end * 1000).toISOString() : undefined,
    cancelAtPeriodEnd: hasCancelAtPeriodEnd(subscription), currentPeriodEnd: stripePeriodEnd(subscription),
    planInterval: stripePlanInterval(subscription, prior.planInterval),
    // The webhook already carries authoritative Stripe state, so a migrated
    // pending marker must not trigger a redundant lookup on the next sign-in.
    pendingStripeSync: false, stripeSyncAttemptAt: undefined,
    lastStripeEventId: event.id, lastStripeEventType: event.type, lastStripeEventCreated: Number(event.created) || 0,
    updatedAt: new Date().toISOString(),
  };
}

// Billing portal cancellations can set cancel_at with cancel_at_period_end false.
// A cancel_at that has already passed no longer schedules anything.

/** When access ends: a scheduled cancel date, else the billing period end (on the item since Stripe API 2025-03-31). */
function stripePeriodEnd(subscription) {
  const seconds = getFutureCancelAtUnix(subscription) ?? getSubscriptionPeriodEndUnix(subscription);
  if (!seconds) return null;
  return new Date(seconds * 1000).toISOString();
}

function hasCancelAtPeriodEnd(subscription) {
  return Boolean(subscription?.cancel_at_period_end) || (getFutureCancelAtUnix(subscription) !== null);
}
function getSubscriptionId(subscription, fallback) { return firstNonEmptyString(subscription?.id, fallback); }
function stripePlanInterval(subscription, fallback) { return mapStripeInterval(subscription) || fallback || null; }

function firstNonEmptyString(...values) {
  for (const value of values) if (typeof value === 'string' && value) return value;
  return null;
}

const checkoutFallbackStatus = (eventType) => eventType === 'checkout.session.completed' ? 'active' : 'inactive';
function stripeMetricTransition(wasActive, isActive) {
  if (!wasActive && isActive) return 'upgrades';
  if (wasActive && !isActive) return 'cancellations';
  return null;
}

async function saveStripeEntitlementBatch(db, statements, eventId, metricType) {
  try {
    await db.batch(statements);
  } catch (error) {
    if (!isStripeMetricQuotaError(error, metricType)) throw error;
    console.warn('[beta-worker] Stripe billing metric dropped by daily quota', eventId);
    await db.batch(statements.slice(0, 1));
  }
}

function isStripeMetricQuotaError(error, metricType) {
  if (!metricType) return false;
  return String(error?.message || '').includes('product_metric_daily_quota_reached');
}

// Applies only when the event is not older than the last applied one, in one atomic statement (mirrors server/billing-webhook-state.js).
const STRIPE_EVENT_ORDER_GUARD = `WHERE COALESCE(json_extract(user_entitlements.data_json, '$.lastStripeEventCreated'), 0) < json_extract(excluded.data_json, '$.lastStripeEventCreated')
      OR (COALESCE(json_extract(user_entitlements.data_json, '$.lastStripeEventCreated'), 0) = json_extract(excluded.data_json, '$.lastStripeEventCreated')
        AND NOT (json_extract(user_entitlements.data_json, '$.lastStripeEventType') = 'customer.subscription.deleted'
          AND json_extract(excluded.data_json, '$.lastStripeEventType') != 'customer.subscription.deleted'))`;

async function writeStripeEntitlement(db, { event, ownerId, prior, subscription, object }) {
  const entitlement = buildStripeEntitlement({ ownerId, prior, subscription, object, event });
  const statements = [db.prepare(`INSERT INTO user_entitlements (user_id, data_json, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at
    ${STRIPE_EVENT_ORDER_GUARD}`)
    .bind(ownerId, JSON.stringify(entitlement), entitlement.updatedAt)];
  const metricType = stripeMetricTransition(prior.premiumActive, entitlement.premiumActive);
  if (metricType) {
    // Records the transition only when this event is the one that was applied.
    statements.push(db.prepare(`INSERT OR IGNORE INTO product_metric_events (event_id, event_date, installation_id, event_type, user_id)
      SELECT ?, ?, ?, ?, ? WHERE (SELECT json_extract(data_json, '$.lastStripeEventId') FROM user_entitlements WHERE user_id = ?) = ?`)
      .bind(`stripe:${event.id}:${metricType === 'upgrades' ? 'upgrade' : 'cancellation'}`, entitlement.updatedAt.slice(0, 10), event.id, metricType, ownerId, ownerId, event.id));
  }
  await saveStripeEntitlementBatch(db, statements, event.id, metricType);
  return entitlement;
}

/** Routes invoice events to the invoice handler and all other events to subscription handling. */
async function processStripeEvent(event, object, env) {
  if (event.type === 'checkout.session.expired' && object.metadata?.gfcTrial) {
    await releaseTrialCheckout(env.DB, object);
    return null;
  }
  if (event.type === 'checkout.session.completed' && object.metadata?.gfcTrialCard) {
    await trial.applyTrialCard(object, trialStripe(env));
    return null;
  }
  if (event.type === 'invoice.paid' || event.type === 'invoice.payment_failed') {
    return processStripeInvoiceEvent(event, object, env);
  }
  return processStripeSubscriptionEvent(event, object, env);
}

/** Returns the ID string for a Stripe reference given as a string or expanded object, else null. */
function stripeObjectId(value) {
  if (typeof value === 'string' && value) return value;
  return typeof value?.id === 'string' && value.id ? value.id : null;
}

/** Returns the subscription reference carried by an invoice, in direct or parent-details shape. */
function getInvoiceSubscriptionRef(invoice) {
  return invoice.subscription || invoice.parent?.subscription_details?.subscription || null;
}

/** Resolves the current subscription for an invoice, treating a subscription deleted at Stripe as absent. */
async function resolveInvoiceSubscription(env, invoice) {
  const reference = getInvoiceSubscriptionRef(invoice);
  if (!reference) return null;
  const subscriptionId = stripeObjectId(reference);
  if (!subscriptionId) return isObject(reference) ? reference : null;
  try {
    return await stripeRequest(env, `subscriptions/${encodeURIComponent(subscriptionId)}`, null, { method: 'GET' });
  } catch (error) {
    // A late event can reference a subscription deleted with the account.
    if (error?.code === 'resource_missing') return null;
    throw error;
  }
}

/** Builds account identifiers from the strongest metadata source available on an invoice. */
function invoiceAccountMetadata(invoice, subscription) {
  const sources = [subscription?.metadata, invoiceParentMetadata(invoice), invoice.metadata];
  return {
    clerkId: firstMetadataString(sources, 'clerkId'),
    legacyUid: firstMetadataString(sources, 'legacyUid') || firstMetadataString(sources, 'uid'),
  };
}

/** Returns subscription-details metadata from an invoice parent object, or an empty object. */
function invoiceParentMetadata(invoice) {
  return invoice.parent?.subscription_details?.metadata || invoice.subscription_details?.metadata || {};
}

/** Returns the first non-empty string value for a key across metadata sources. */
function firstMetadataString(sources, key) {
  for (const source of sources) {
    if (typeof source?.[key] === 'string' && source[key]) return source[key];
  }
  return '';
}

/** Persists the deleted-account tombstone so deleted evidence survives the cleanup queue flush. */
function recordDeletedBillingTombstone(db, customerId, { clerkId, legacyUid }) {
  return db.prepare(`INSERT INTO deleted_account_billing (stripe_customer_id, clerk_id, legacy_uid, deleted_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(stripe_customer_id) DO UPDATE SET clerk_id = excluded.clerk_id, legacy_uid = excluded.legacy_uid, deleted_at = excluded.deleted_at`)
    .bind(customerId, clerkId || null, legacyUid || null, new Date().toISOString()).run();
}

/** Finds a deleted-account tombstone by Stripe customer ID, the billing identity a new account cannot reuse. */
function findDeletedBillingByCustomer(db, customerId) {
  return db.prepare('SELECT stripe_customer_id, clerk_id, legacy_uid FROM deleted_account_billing WHERE stripe_customer_id = ? LIMIT 1')
    .bind(customerId).first();
}

/** Finds a deleted-account tombstone by Clerk ID or legacy uid. Used only when an invoice carries no customer ID. */
function findDeletedBillingByAccountIds(db, clerkId, legacyUid) {
  const conditions = [];
  const params = [];
  if (clerkId) { conditions.push('clerk_id = ?'); params.push(clerkId); }
  if (legacyUid) { conditions.push('legacy_uid = ?'); params.push(legacyUid); }
  if (!conditions.length) return null;
  return db.prepare(`SELECT stripe_customer_id, clerk_id, legacy_uid FROM deleted_account_billing WHERE ${conditions.join(' OR ')} LIMIT 1`)
    .bind(...params).first();
}

/**
 * True when internal records prove this billing account was deleted or is being deleted.
 * When a customer ID is present it must match, so a re-registered account with a new
 * customer is never treated as the deleted account on a shared Clerk or legacy ID.
 */
async function findDeletedBillingEvidence(db, { customerId, clerkId, legacyUid }) {
  if (customerId) {
    if (await findDeletedBillingByCustomer(db, customerId)) return true;
    const queued = await db.prepare('SELECT stripe_customer_id FROM billing_cleanup_queue WHERE stripe_customer_id = ?')
      .bind(customerId).first();
    return Boolean(queued);
  }
  return Boolean(await findDeletedBillingByAccountIds(db, clerkId, legacyUid));
}

/**
 * True when Clerk reports the account no longer exists. Transient failures
 * (network, 429, 5xx) throw so the delivery stays retryable. Other errors
 * log and return false, so a Clerk misconfiguration cannot block the D1
 * owner path; tombstone and queue evidence was already checked before this.
 */
/** Fetches a Clerk user by ID, returning null when the request itself fails. */
function fetchClerkUser(clerkId, env) {
  return fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(clerkId)}`, {
    headers: { Authorization: `Bearer ${env.CLERK_SECRET_KEY}` }, signal: AbortSignal.timeout(3_000),
  }).catch(() => null);
}

/** True for Clerk statuses that are worth retrying: rate limited or server errors. */
function isTransientClerkStatus(status) {
  if (status === 429) return true;
  return status >= 500;
}

/** True when Clerk reports the account no longer exists; transient failures throw, other errors return false. */
async function isClerkUserDeleted(clerkId, env) {
  if (!clerkId || !env.CLERK_SECRET_KEY) return false;
  const clerkUser = await fetchClerkUser(clerkId, env);
  if (!clerkUser) throw new Error('Clerk user lookup is temporarily unavailable.');
  if (clerkUser.status === 404) return true;
  if (isTransientClerkStatus(clerkUser.status)) throw new Error('Clerk user lookup is temporarily unavailable.');
  if (!clerkUser.ok) {
    console.warn('[beta-worker] Clerk user lookup returned a non-transient error', clerkUser.status);
    return false;
  }
  return false;
}

/** Resolves a refundable payment intent from legacy fields, the expanded payments list, or the Invoice Payments API. */
async function resolveInvoicePaymentIntentId(env, invoice) {
  return stripeObjectId(invoice.payment_intent)
    || paymentIntentFromInvoicePayments(invoice)
    || await paymentIntentFromInvoicePaymentsList(env, invoice);
}

/** Returns the first payment intent ID in an invoice payments expansion, if any. */
function paymentIntentFromInvoicePayments(invoice) {
  const payments = Array.isArray(invoice.payments?.data) ? invoice.payments.data : [];
  return payments.map((payment) => stripeObjectId(payment?.payment?.payment_intent)).find(Boolean) || null;
}

/** Lists the first payment intent ID for an invoice through the Invoice Payments API. */
async function paymentIntentFromInvoicePaymentsList(env, invoice) {
  const invoiceId = stripeObjectId(invoice.id);
  if (!invoiceId) return null;
  const result = await stripeRequest(env, `invoice_payments?invoice=${encodeURIComponent(invoiceId)}&limit=10`, null, { method: 'GET' });
  const payments = Array.isArray(result?.data) ? result.data : [];
  return payments.map((payment) => stripeObjectId(payment?.payment?.payment_intent)).find(Boolean) || null;
}

/**
 * Refunds a late paid invoice for a deleted account and queues its customer for deletion.
 * Throws when no payment intent can be resolved, so Stripe redelivers instead of the
 * payment being silently kept on an acknowledged event.
 */
async function refundDeletedAccountInvoice(env, invoice, customerId, accountIds) {
  const paymentIntentId = await resolveInvoicePaymentIntentId(env, invoice);
  if (!paymentIntentId) throw new Error('Deleted-account invoice payment intent is not available yet.');
  await createDeletedAccountRefund(env, paymentIntentId,
    `account-deletion-invoice-refund:${stripeObjectId(invoice.id) || paymentIntentId}`);
  await queueDeletedBillingCustomer(env.DB, customerId, accountIds);
}

/** Queues a deleted Stripe customer and preserves the account tombstone used by late billing events. */
async function queueDeletedBillingCustomer(db, customerId, accountIds) {
  if (!customerId) return;
  await db.prepare('INSERT OR IGNORE INTO billing_cleanup_queue (stripe_customer_id, created_at) VALUES (?, ?)')
    .bind(customerId, new Date().toISOString()).run();
  await recordDeletedBillingTombstone(db, customerId, accountIds);
}

/** Treat Stripe's fully-refunded response as success when the same payment arrives on another event path. */
async function createDeletedAccountRefund(env, paymentIntentId, idempotencyKey) {
  try {
    await stripeRequest(env, 'refunds', { payment_intent: paymentIntentId }, { idempotencyKey });
  } catch (error) {
    if (error?.code === 'charge_already_refunded') return;
    throw error;
  }
}

/** Refunds only paid invoices. A failed invoice took no money, so there is nothing to give back. */
async function refundDeletedInvoiceIfPaid(event, env, invoice, deletedAccount) {
  if (event.type !== 'invoice.paid') return;
  await refundDeletedAccountInvoice(env, invoice, deletedAccount.customerId, deletedAccount);
}

/**
 * Mirrors the VPS invoice handler: refresh the entitlement from the current
 * subscription, and refund a late paid invoice when the account is deleted
 * or being deleted. The Clerk-deleted check runs before the live-owner path
 * so an invoice paid in the gap before Clerk's deletion webhook cleans up D1
 * still refunds. Unknown accounts stay retryable, never linked by guess.
 */
async function processStripeInvoiceEvent(event, object, env) {
  const invoice = object;
  const subscription = await resolveInvoiceSubscription(env, invoice);
  const metadata = invoiceAccountMetadata(invoice, subscription);
  const customerId = stripeObjectId(subscription?.customer) || stripeObjectId(invoice.customer);
  const deletedAccount = { customerId, clerkId: metadata.clerkId, legacyUid: metadata.legacyUid };
  if (await findDeletedBillingEvidence(env.DB, deletedAccount)) {
    await refundDeletedInvoiceIfPaid(event, env, invoice, deletedAccount);
    return null;
  }
  if (await isClerkUserDeleted(metadata.clerkId, env)) {
    await refundDeletedInvoiceIfPaid(event, env, invoice, deletedAccount);
    return null;
  }
  const identity = await resolveStripeOwner(env.DB, metadata, invoice, subscription);
  if (identity.owner) {
    // A null subscription means it is gone at Stripe; the write then records
    // the inactive fallback instead of acking with stale premium preserved.
    await updateStripeEntitlementForOwner({ event, owner: identity.owner, subscription, object: invoice, db: env.DB, env });
    return null;
  }
  console.warn('[beta-worker] Stripe invoice event has no known or deleted billing account; returning 503 for retry');
  return json({ received: false, error: 'Billing account is not known yet.' }, 503);
}

/** True for a completed Checkout session that carries a subscription. */
const isCheckoutSubscriptionEvent = (event, object) =>
  event.type === 'checkout.session.completed' && Boolean(object.subscription);

/** True for subscription lifecycle events and completed Checkout sessions. */
const isStripeSubscriptionEvent = (event, isCheckout) =>
  event.type.startsWith('customer.subscription.') || isCheckout;

/** Applies a subscription or Checkout event to its owner entitlement, or reports why it cannot yet. */
async function processStripeSubscriptionEvent(event, object, env) {
  const isCheckout = isCheckoutSubscriptionEvent(event, object);
  if (!isStripeSubscriptionEvent(event, isCheckout)) return null;
  const { subscription, lookupError } = await readStripeSubscriptionForEvent(event, object, env, isCheckout);
  await startTrialRecord(env.DB, subscription);
  const identity = await resolveStripeOwner(env.DB, subscription?.metadata || object.metadata || {}, object, subscription);
  if (await cleanupDeletedCheckoutIfNeeded({ isCheckout, session: object, subscription, identity, env })) return null;
  if (lookupError) throw lookupError;
  if (identity.owner) {
    await updateStripeEntitlementForOwner({ event, owner: identity.owner, subscription, object, db: env.DB, env });
    return null;
  }
  return handleStripeOwnerNotFound(identity, env);
}

/** Cleans up a Checkout only when account deletion has been established. */
async function cleanupDeletedCheckoutIfNeeded({ isCheckout, session, subscription, identity, env }) {
  if (!isCheckout) return false;
  const deletedAccount = await findDeletedCheckoutAccount(session, subscription, identity, env);
  if (!deletedAccount) return false;
  await cleanupDeletedCheckoutSession(session, subscription, deletedAccount, env);
  return true;
}

/** Keeps missing-subscription Checkouts retryable unless deletion evidence makes cleanup possible. */
async function readStripeSubscriptionForEvent(event, object, env, isCheckout) {
  try {
    return { subscription: await readStripeSubscription(event, object, env, isCheckout), lookupError: null };
  } catch (error) {
    if (isCheckout && error?.code === 'resource_missing') return { subscription: null, lookupError: error };
    throw error;
  }
}

/** Returns deletion evidence for a Checkout's exact customer and account identifiers, or null. */
async function findDeletedCheckoutAccount(session, subscription, identity, env) {
  const customerId = stripeObjectId(subscription?.customer) || stripeObjectId(session.customer);
  const clerkId = identity.clerkId || firstMetadataString([session.metadata], 'clerkId');
  const legacyUid = identity.legacyUid || firstMetadataString([session.metadata], 'legacyUid') || firstMetadataString([session.metadata], 'uid');
  const account = { customerId, clerkId, legacyUid };
  const deleted = await findDeletedBillingEvidence(env.DB, account)
    || await isClerkUserDeleted(clerkId, env);
  return deleted ? account : null;
}

/** Refunds a paid Checkout, then queues its Stripe customer for deletion. */
async function cleanupDeletedCheckoutSession(session, subscription, account, env) {
  if (!account.customerId) throw new Error('Deleted-account Stripe customer is not available yet.');
  if (session.payment_status === 'paid') {
    const paymentIntentId = await resolveCheckoutPaymentIntentId(env, session, subscription);
    if (!paymentIntentId) throw new Error('Deleted-account Checkout payment intent is not available yet.');
    await createDeletedAccountRefund(env, paymentIntentId,
      `account-deletion-checkout-refund:${stripeObjectId(session.id) || paymentIntentId}`);
  }
  await cancelDeletedCheckoutSubscription(env, session, subscription);
  await queueDeletedBillingCustomer(env.DB, account.customerId, account);
}

/** Immediately ends the subscription while customer deletion waits for the scheduled cleanup. */
async function cancelDeletedCheckoutSubscription(env, session, subscription) {
  const subscriptionId = stripeObjectId(session.subscription) || stripeObjectId(subscription?.id);
  if (!subscriptionId || isTerminalStripeSubscription(subscription)) return;
  await cancelStripeSubscriptionIgnoringMissing(env, subscriptionId);
}

/** Identifies subscription statuses that already prevent future billing. */
const isTerminalStripeSubscription = (subscription) =>
  ['canceled', 'incomplete_expired'].includes(subscription?.status);

/** Cancels a Stripe subscription, accepting that it may already have been removed. */
async function cancelStripeSubscriptionIgnoringMissing(env, subscriptionId) {
  try {
    await stripeRequest(env, `subscriptions/${encodeURIComponent(subscriptionId)}`, null, { method: 'DELETE' });
  } catch (error) {
    if (error?.code !== 'resource_missing') throw error;
  }
}

/** Resolves the Checkout payment from the session before consulting subscription invoice state. */
async function resolveCheckoutPaymentIntentId(env, session, subscription) {
  const sessionPaymentIntent = stripeObjectId(session.payment_intent);
  if (sessionPaymentIntent) return sessionPaymentIntent;
  const checkoutInvoiceId = stripeObjectId(session.invoice);
  if (checkoutInvoiceId) {
    const checkoutInvoice = isObject(session.invoice) ? session.invoice
      : await stripeRequest(env, `invoices/${encodeURIComponent(checkoutInvoiceId)}`, null, { method: 'GET' });
    return resolveInvoicePaymentIntentId(env, checkoutInvoice);
  }
  const latestInvoiceRef = subscription?.latest_invoice;
  const latestInvoiceId = stripeObjectId(latestInvoiceRef);
  const invoice = isObject(latestInvoiceRef) ? latestInvoiceRef
    : latestInvoiceId ? await stripeRequest(env, `invoices/${encodeURIComponent(latestInvoiceId)}`, null, { method: 'GET' }) : null;
  return invoice ? resolveInvoicePaymentIntentId(env, invoice) : null;
}

const readStripeSubscription = (event, object, env, isCheckout) => {
  if (!isCheckout) return Promise.resolve(object);
  return stripeRequest(env, `subscriptions/${encodeURIComponent(object.subscription)}`, null, { method: 'GET' });
};

async function updateStripeEntitlementForOwner({ event, owner, subscription, object, db, env }) {
  const prior = await readJsonRecord(db, 'user_entitlements', owner.clerk_id) || {};
  const stripeShowsActive = hasActiveStripeStatus(stripeStatus(subscription, 'inactive'));
  try {
    const entitlement = await writeStripeEntitlement(db, { event, ownerId: owner.clerk_id, prior, subscription, object });
    if (stripeShowsActive && !entitlement?.premiumActive) reportPaidEntitlementLoss(null, env, 'stripe-entitlement-webhook-non-premium');
  } catch (error) {
    if (stripeShowsActive) reportPaidEntitlementLoss(null, env, 'stripe-entitlement-webhook-write-failed');
    throw error;
  }
  await queuePausedTrialReminderBestEffort({ db, env, owner, subscription });
}

/** Queues the paused-trial reminder after the entitlement is saved. Reminder failures are reported and never fail the Stripe webhook. */
async function queuePausedTrialReminderBestEffort({ db, env, owner, subscription }) {
  if (!trial.premiumTrialEnabled(env) || !env.PUBLIC_ORIGIN || !trial.trialEndUnix(subscription)
    || subscription.status !== 'paused') return;
  try {
    const current = await readJsonRecord(db, 'user_entitlements', owner.clerk_id);
    if (current?.billingStatus === 'paused' && current.stripeSubscriptionId === subscription.id) {
      await trialStore.queuePausedTrialReminder(db, subscription, `${env.PUBLIC_ORIGIN}/account`);
    }
  } catch (error) {
    console.error('[beta-worker] paused trial reminder queue failed', formatErrorForLog(error));
    reportWorkerError(null, env, error, 'paused-trial-reminder-queue-failed');
  }
}

async function handleStripeOwnerNotFound(identity, env) {
  if (!identity.clerkId && !identity.legacyUid) {
    // No account metadata and no known customer. The owner may simply not be
    // provisioned yet (for example a migrated customer), so keep the event
    // retryable instead of acknowledging it and losing it for good.
    console.warn('[beta-worker] Stripe event has no account metadata and no known customer; returning 503 for retry');
    return json({ received: false, error: 'Billing account is not known yet.' }, 503);
  }
  const clerkResult = await readClerkStripeOwner(identity, env);
  if (clerkResult) return clerkResult;
  return json({ received: false, error: 'Billing user is not provisioned yet.' }, 503);
}

async function readClerkStripeOwner(identity, env) {
  if (!identity.clerkId || !env.CLERK_SECRET_KEY) return null;
  const clerkUser = await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(identity.clerkId)}`, {
    headers: { Authorization: `Bearer ${env.CLERK_SECRET_KEY}` }, signal: AbortSignal.timeout(3_000),
  });
  if (clerkUser.status === 404) return json({ received: true, ignored: 'deleted-account' });
  if (clerkUser.status === 429 || clerkUser.status >= 500) throw new Error('Clerk user lookup is temporarily unavailable.');
  if (!clerkUser.ok) return json({ received: false, error: 'Clerk user lookup failed.' }, 500);
  return null;
}

async function readStripeWebhookEvent(request, env) {
  if (!env.DB) return { response: json({ error: 'Beta database is unavailable.' }, 503) };
  if (!env.STRIPE_WEBHOOK_SECRET) return { response: json({ error: 'Billing webhook is not configured.' }, 503) };
  const rawBytes = await readLimitedBody(request, MAX_CYCLE_BYTES);
  if (rawBytes === null) return { response: json({ error: 'Webhook payload is too large.' }, 413) };
  const raw = new TextDecoder().decode(rawBytes);
  return parseVerifiedStripeEvent(raw, request.headers.get('Stripe-Signature'), env.STRIPE_WEBHOOK_SECRET);
}

async function parseVerifiedStripeEvent(raw, signature, secret) {
  const verified = await verifyStripeSignature(raw, signature, secret);
  if (!verified) return { response: json({ error: 'Invalid Stripe signature.' }, 400), badSignature: true };
  const event = parseStripeEvent(raw);
  if (!isValidStripeEvent(event)) {
    return { response: json({ error: 'Invalid webhook payload.' }, 400) };
  }
  return { event, object: event.data?.object || {} };
}

function isValidStripeEvent(event) {
  if (!isObject(event)) return false;
  if (typeof event.id !== 'string') return false;
  if (!event.id) return false;
  return typeof event.type === 'string';
}

const parseStripeEvent = (raw) => {
  try { return JSON.parse(raw); } catch { return null; }
};

async function handleStripeWebhook(request, env, ctx) {
  const parsed = await readStripeWebhookEvent(request, env);
  if (parsed.badSignature) {
    await reportWorkerError(ctx, env, new Error('Invalid Stripe webhook signature.'), 'stripe-webhook-signature-invalid', ['gfc-beta-worker', 'stripe-webhook', 'invalid-signature']);
  }
  if (parsed.response) return parsed.response;
  const { event, object } = parsed;
  if (isUnconfiguredCheckoutSubscription(event, object, env)) {
    return json({ error: 'Billing is not configured.' }, 503);
  }
  const claimResponse = await claimStripeEvent(env.DB, event.id);
  if (claimResponse) return claimResponse;
  try {
    const response = await processStripeEvent(event, object, env);
    if (response) {
      if (response.status < 500) await env.DB.prepare('UPDATE stripe_events SET status = ?, processed_at = ? WHERE event_id = ?')
          .bind('completed', new Date().toISOString(), event.id).run();
      return response;
    }
    await env.DB.prepare('UPDATE stripe_events SET status = ?, processed_at = ? WHERE event_id = ?')
      .bind('completed', new Date().toISOString(), event.id).run();
    return json({ received: true });
  } catch (error) {
    await reportWorkerError(ctx, env, error, 'stripe-webhook-processing-failed', ['gfc-beta-worker', 'stripe-webhook', 'processing-failed']);
    try { await env.DB.prepare('DELETE FROM stripe_events WHERE event_id = ?').bind(event.id).run(); } catch { /* keep the original processing failure response */ }
    return json({ error: 'The beta API request failed.' }, 500);
  }
}

const isUnconfiguredCheckoutSubscription = (event, object, env) =>
  event.type === 'checkout.session.completed' && Boolean(object.subscription) && !env.STRIPE_SECRET_KEY;

const TSTM_CAPABILITY_KEY = 'TSTM_GENERATION_ENABLED';
const TSTM_ROUTES = new Set(['/api/tstm/latest', '/api/tstm/status']);

/** Fail-closed Auto-TSTM status for beta: needs the deployment switch, the R2 binding, and no emergency override. */
function getBetaTstmCapability(env) {
  const emergencyDisabled = String(env?.EMERGENCY_DISABLED_CAPABILITIES || '')
    .split(',').map((value) => value.trim()).includes(TSTM_CAPABILITY_KEY);
  if (emergencyDisabled) return { available: false, reason: 'emergency_disabled' };
  const bucketReady = Boolean(env?.TSTM_BUCKET && typeof env.TSTM_BUCKET.get === 'function');
  const available = env?.TSTM_GENERATION_ENABLED === 'true' && bucketReady;
  return { available, reason: available ? 'available' : 'deployment_disabled' };
}

/** Builds the public capabilities payload, with Auto-TSTM as the only entry beta reports. */
const getCapabilityStatus = (env) => json({
  capabilities: { [TSTM_CAPABILITY_KEY]: getBetaTstmCapability(env) },
});

/**
 * Serves cached Auto-TSTM guidance from R2 through tstm-worker.mjs.
 * The capability gate runs first, then the per-IP read limit, both before any storage read, as server/tstm.js orders
 * them. A disabled deployment answers 404 without spending the read budget. A limiter refusal carries the CORS
 * headers a data answer would, so an allowed browser origin can read it.
 */
async function handleTstmRequest(request, env, ctx, path) {
  if (!getBetaTstmCapability(env).available) {
    return json({ error: 'Auto-TSTM is not enabled on this deployment.' }, 404);
  }
  const limited = await routeRateLimitResponse(request, env, path);
  if (limited) return tstmCorsResponse(limited, request, env);
  return tstmWorker.fetch(request, env, ctx);
}

const PUBLIC_API_ROUTES = {
  'GET /api/health': ({ env, request }) => handleHealthCheck(request, env),
  'GET /api/app-health': ({ env, request }) => handleAppHealthCheck(request, env),
  // Health bypasses the capability gate so monitors always receive the structured contract.
  'GET /api/tstm/health': ({ request, env, ctx }) => tstmWorker.fetch(request, env, ctx),
  'GET /api/billing/config': ({ env }) => getBillingConfig(env),
  'GET /api/capabilities/status': ({ env }) => getCapabilityStatus(env),
  'POST /api/sentry-tunnel': ({ request, env }) => handleSentryTunnel(request, env),
  'POST /api/billing/webhook': ({ request, env, ctx }) => handleStripeWebhook(request, env, ctx),
};

function getBillingConfig(env) {
  const checkoutEnabled = Boolean(env.PUBLIC_ORIGIN && env.STRIPE_SECRET_KEY && (env.STRIPE_PRICE_MONTHLY || env.STRIPE_PRICE_ANNUAL_STANDARD));
  return json({ billingEnabled: Boolean(env.STRIPE_SECRET_KEY), checkoutEnabled, annualPromoActive: false,
    ...(trial.premiumTrialEnabled(env) ? { premiumTrialEnabled: true } : {}),
    monthlyDisplayPrice: env.MONTHLY_DISPLAY_PRICE || DEFAULT_MONTHLY_DISPLAY_PRICE,
    annualDisplayPrice: env.ANNUAL_DISPLAY_PRICE || DEFAULT_ANNUAL_DISPLAY_PRICE });
}

async function handlePublicApi(request, env, path, ctx) {
  return PUBLIC_API_ROUTES[`${request.method} ${path}`]?.({ request, env, ctx }) ?? null;
}

async function handleApi(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;
  const earlyResponse = await handlePreAuthApi(request, env, path, ctx);
  if (earlyResponse) return earlyResponse;
  const identity = await authenticate(request, env, {
    explainUnverifiedEmail: path === '/api/billing/checkout' && request.method === 'POST' && trial.premiumTrialEnabled(env),
  });
  if (identity?.emailVerificationRequired) return json({ error: trial.VERIFY }, 403);
  if (!identity) {
    if (readBearer(request)) {
      void reportWorkerError(ctx, env, new Error('Presented Clerk token was invalid or unverifiable.'), 'sign-in-token-rejected', ['gfc-beta-worker', 'sign-in', 'token-rejected']);
    }
    return json({ error: 'A verified Clerk session is required.' }, 401);
  }

  const user = await ensureUserForRequest(identity, env, ctx);
  if (user instanceof Response) return user;
  return handleAuthenticatedApi({ request, env, url, path, user });
}

async function handlePreAuthApi(request, env, path, ctx) {
  // Auto-TSTM orders its capability gate before its read limit, as server/tstm.js does (see handleTstmRequest).
  if (TSTM_ROUTES.has(path)) return handleTstmRequest(request, env, ctx, path);
  // Other per-IP limits run first, before auth and any D1 or Stripe work, as the VPS limiters do.
  const limited = await routeRateLimitResponse(request, env, path);
  if (limited) return limited;
  if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
  const publicResponse = await handlePublicApi(request, env, path, ctx);
  if (publicResponse) return publicResponse;
  // Before the write freeze and sign-in: a shared link stays readable, and an off feature answers 404.
  const shareResponse = await handlePublicShareLinkRequest(request, env, path);
  if (shareResponse) return shareResponse;
  if (isWriteFreezeEnabled(env)) return writeFreezeResponse();
  return null;
}

async function ensureUserForRequest(identity, env, ctx) {
  try { return await ensureUser(identity, env); }
  catch (error) { return migrationErrorResponse(error, env, ctx); }
}

async function migrationErrorResponse(error, env, ctx) {
  const mapped = snapshotConfigurationError(error) || linkedEmailError(error) || snapshotIdentityError(error) || snapshotQuotaError(error) || snapshotDataError(error);
  if (mapped) {
    void reportWorkerError(ctx, env, error, 'migration-refused', migrationFingerprint(error));
    return mapped;
  }
  console.error('[beta-worker] migration failed', formatErrorForLog(error));
  void reportWorkerError(ctx, env, error, 'migration-failed', ['gfc-beta-worker', 'account-migration', 'failed']);
  return json({ error: 'Account data could not be migrated. Please retry later.' }, 503);
}

function migrationFingerprint(error) {
  const message = error?.message || '';
  const fixedFingerprints = {
    EMAIL_ALREADY_LINKED: 'email-already-linked',
    SNAPSHOT_IDENTITY_MISMATCH: 'identity-mismatch',
    LEGACY_UID_ALREADY_LINKED: 'legacy-uid-already-linked',
    SNAPSHOT_MIGRATION_CONFLICT: 'conflict',
  };
  const reason = error?.code === 'SNAPSHOT_CONFIG_MISSING'
    ? 'snapshot-config-missing'
    : fixedFingerprints[message]
      || (/^SNAPSHOT_(CYCLE|WORKFLOW|PRODUCT)_QUOTA_EXCEEDED$|^SNAPSHOT_MIGRATION_TOO_LARGE$/.test(message) ? 'quota-exceeded' : 'snapshot-data-refused');
  return ['gfc-beta-worker', 'account-migration', reason];
}

function snapshotConfigurationError(error) {
  return error?.code === 'SNAPSHOT_CONFIG_MISSING' ? json({ error: 'Beta snapshot storage is temporarily unavailable.' }, 503) : null;
}

function linkedEmailError(error) {
  return error?.message === 'EMAIL_ALREADY_LINKED' ? json({ error: 'This email is already linked to another beta account.' }, 409) : null;
}

function snapshotQuotaError(error) {
  const quotaExceeded = /^SNAPSHOT_(CYCLE|WORKFLOW|PRODUCT)_QUOTA_EXCEEDED$|^SNAPSHOT_MIGRATION_TOO_LARGE$/.test(error?.message || '');
  return quotaExceeded ? json({ error: 'Your saved beta data exceeds the automatic migration limits. The Firestore snapshot is retained; contact support before retrying migration.' }, 409) : null;
}

/** Maps a snapshot identity refusal to a 409 that says nothing was imported. */
function snapshotIdentityError(error) {
  if (error?.message === 'SNAPSHOT_IDENTITY_MISMATCH') {
    return json({ error: 'The saved beta data stored for this email does not match your sign-in, so nothing was imported. The snapshot is retained; contact support before retrying.' }, 409);
  }
  if (error?.message === 'LEGACY_UID_ALREADY_LINKED') {
    return json({ error: 'The saved beta data stored for this email is linked to a different sign-in, so nothing was imported. The snapshot is retained; contact support before retrying.' }, 409);
  }
  if (error?.message === 'SNAPSHOT_MIGRATION_CONFLICT') {
    return json({ error: 'Another sign-in claimed this account data at the same time, so nothing was imported. Try again in a moment; if it keeps happening, contact support.' }, 409);
  }
  return null;
}

function snapshotDataError(error) {
  return /^SNAPSHOT_/.test(error?.message || '') ? json({ error: 'Your saved beta data could not be migrated automatically. The Firestore snapshot is retained; contact support before retrying.' }, 409) : null;
}

const JSON_RECORD_TABLES = new Set(['user_settings', 'user_entitlements', 'user_metrics']);
async function readJsonRecord(db, table, userId) {
  if (!JSON_RECORD_TABLES.has(table)) throw new Error('Invalid user data table.');
  const row = await db.prepare(`SELECT data_json FROM ${table} WHERE user_id = ?`).bind(userId).first();
  return row ? parseJson(row.data_json) : null;
}

/** Deletes one queued Stripe customer, which ends its subscriptions; a failure is left queued for the cron. */
async function cleanUpStripeCustomer(env, ctx, row) {
  try {
    await stripeRequest(env, `customers/${encodeURIComponent(row.stripe_customer_id)}`, null, { method: 'DELETE' });
    await env.DB.prepare('DELETE FROM billing_cleanup_queue WHERE stripe_customer_id = ?').bind(row.stripe_customer_id).run();
  } catch (error) {
    if (error?.code === 'resource_missing') {
      await env.DB.prepare('DELETE FROM billing_cleanup_queue WHERE stripe_customer_id = ?').bind(row.stripe_customer_id).run();
      return;
    }
    console.error('[beta-worker] Stripe deletion will retry', formatErrorForLog(error));
    await reportWorkerError(ctx, env, error, 'stripe-cleanup-failed');
    const retryDelayHours = Math.min(24, 2 ** Math.min(Number(row.attempts) || 0, 5));
    const nextAttemptAt = new Date(Date.now() + retryDelayHours * 60 * 60 * 1000).toISOString();
    await env.DB.prepare('UPDATE billing_cleanup_queue SET attempts = attempts + 1, last_error = ?, next_attempt_at = ? WHERE stripe_customer_id = ?')
      .bind('Stripe customer deletion failed.', nextAttemptAt, row.stripe_customer_id).run();
  }
}

async function flushStripeCleanupQueue(env, ctx) {
  if (!env.DB || !env.STRIPE_SECRET_KEY) return;
  const rows = await env.DB.prepare(`SELECT stripe_customer_id, attempts FROM billing_cleanup_queue
    WHERE next_attempt_at <= ? ORDER BY created_at LIMIT 50`).bind(new Date().toISOString()).all();
  const pending = rows.results || [];
  for (let offset = 0; offset < pending.length; offset += 5) {
    await Promise.allSettled(pending.slice(offset, offset + 5).map((row) => cleanUpStripeCustomer(env, ctx, row)));
  }
}

/** Deletes all D1 rows for a Clerk user in one batch, queueing Stripe customer deletion and writing the deleted-account tombstone. */
async function deleteBetaUserData(userId, env) {
  const entitlement = await readJsonRecord(env.DB, 'user_entitlements', userId);
  const deletedUser = await env.DB.prepare('SELECT clerk_id, legacy_uid, email FROM users WHERE clerk_id = ?').bind(userId).first();
  const statements = [];
  if (typeof entitlement?.stripeCustomerId === 'string' && entitlement.stripeCustomerId) {
    const now = new Date().toISOString();
    statements.push(env.DB.prepare('INSERT OR IGNORE INTO billing_cleanup_queue (stripe_customer_id, created_at) VALUES (?, ?)')
      .bind(entitlement.stripeCustomerId, now));
    // Retained after the queue flushes so a late paid invoice can still be
    // matched to this deleted account and refunded.
    statements.push(env.DB.prepare(`INSERT INTO deleted_account_billing (stripe_customer_id, clerk_id, legacy_uid, deleted_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(stripe_customer_id) DO UPDATE SET clerk_id = excluded.clerk_id, legacy_uid = excluded.legacy_uid, deleted_at = excluded.deleted_at`)
      .bind(entitlement.stripeCustomerId, userId, deletedUser?.legacy_uid || null, now));
  }
  if (deletedUser) statements.push(...await forgetUserSnapshot(env, deletedUser));
  statements.push(
    env.DB.prepare('DELETE FROM cloud_cycles WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM workflow_awareness WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM custom_products WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM user_records WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM share_links WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM share_link_reports WHERE reporter_user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM user_settings WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM user_entitlements WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM user_metrics WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM product_metric_events WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM users WHERE clerk_id = ?').bind(userId),
  );
  await env.DB.batch(statements);
  return typeof entitlement?.stripeCustomerId === 'string' ? entitlement.stripeCustomerId : '';
}

async function handleClerkWebhook(request, env, ctx) {
  if (!env.CLERK_WEBHOOK_SIGNING_SECRET) return json({ error: 'Clerk webhook is not configured.' }, 503);
  let event;
  try { event = await verifyWebhook(request, { signingSecret: env.CLERK_WEBHOOK_SIGNING_SECRET }); }
  catch (error) {
    console.warn('[beta-worker] Clerk webhook signature rejected', error instanceof Error ? error.message : 'verification failed');
    return json({ error: 'Invalid Clerk webhook signature.' }, 400);
  }
  if (event.type === 'user.deleted') return handleClerkUserDeleted(event.data?.id, env, ctx);
  if (event.type === 'user.updated' && typeof event.data?.id === 'string') clearAuthProfileCache(event.data.id);
  return json({ received: true });
}

/** Cleans up only this account's customer, so older queued rows cannot push it out. The daily cron retries failures. */
async function startDeletedCustomerCleanup(env, ctx, stripeCustomerId) {
  if (!stripeCustomerId || !env.STRIPE_SECRET_KEY) return;
  const cleanup = cleanUpStripeCustomer(env, ctx, { stripe_customer_id: stripeCustomerId, attempts: 0 })
    .catch((error) => reportWorkerError(ctx, env, error, 'stripe-cleanup-failed'));
  if (ctx?.waitUntil) ctx.waitUntil(cleanup);
  else await cleanup;
}

async function handleClerkUserDeleted(userId, env, ctx) {
  if (typeof userId !== 'string') return json({ received: true });
  clearAuthProfileCache(userId);
  if (!env.DB) return json({ error: 'Beta database is unavailable.' }, 503);
  let stripeCustomerId;
  try { stripeCustomerId = await deleteBetaUserData(userId, env); }
  catch (error) {
    console.error('[beta-worker] Clerk deletion cleanup failed', error instanceof Error ? error.message : 'cleanup failed');
    await reportWorkerError(ctx, env, error, 'clerk-deletion-cleanup-failed');
    return json({ error: 'Clerk account cleanup failed.' }, 500);
  }
  await startDeletedCustomerCleanup(env, ctx, stripeCustomerId);
  return json({ received: true });
}

/** Sends a failure to Sentry via waitUntil when a Worker context is available and fire-and-forget otherwise, so the response never waits on Sentry. Never throws. */
function reportWorkerError(ctx, env, error, source, fingerprint) {
  try {
    const delivery = Promise.resolve(captureBetaWorkerError(env, error, source, fingerprint)).catch(() => false);
    if (ctx && typeof ctx.waitUntil === 'function') {
      try {
        ctx.waitUntil(delivery);
        return Promise.resolve();
      } catch {
        delivery.catch(() => {});
        return Promise.resolve(false);
      }
    }
    delivery.catch(() => {});
    return Promise.resolve(false);
  } catch {
    return Promise.resolve(false);
  }
}

function reportPaidEntitlementLoss(ctx, env, source) {
  return reportWorkerError(ctx, env, new Error('Active Stripe subscription did not result in premium entitlement.'), source,
    ['gfc-beta-worker', 'billing', 'paid-entitlement-missing']);
}

/** Logs a scrubbed scheduled failure and reports it without letting reporting reject the handler. */
async function reportScheduledFailure(ctx, env, source, message, error) {
  console.error(message, formatErrorForLog(error));
  try {
    await reportWorkerError(ctx, env, error, source);
  } catch (reportError) {
    console.error('[beta-worker] scheduled error reporting failed', formatErrorForLog(reportError));
  }
}

async function workerErrorResponse(error, env, ctx) {
  console.error('[beta-worker] request failed', formatErrorForLog(error));
  await reportWorkerError(ctx, env, error, 'request-failed');
  return authenticationError(error) || snapshotQuotaError(error) || requestTimeoutError(error) || json({ error: 'The beta API request failed.' }, 500);
}

function authenticationError(error) {
  const unavailable = error?.code === 'CLERK_PROFILE_UNAVAILABLE' || error?.code === 'CLERK_CONFIG_MISSING';
  return unavailable ? json({ error: 'Authentication service is temporarily unavailable. Retry shortly.' }, 503) : null;
}

function requestTimeoutError(error) {
  const timedOut = error?.name === 'AbortError' || error?.name === 'TimeoutError';
  return timedOut ? json({ error: 'The beta API request timed out while contacting a billing provider.' }, 504) : null;
}

const TSTM_STATUS_SYNC_LOCK_NAME = 'betterstack-status-sync';
const TSTM_STATUS_SYNC_LOCK_LEASE_MS = 5 * 60 * 1000;

/** Acquires the cross-instance D1 lease that serializes cron and publish-triggered status syncs. */
async function acquireTstmStatusSyncLock(env, lockName) {
  const db = env?.DB;
  if (!db || typeof db.prepare !== 'function') throw new Error('TSTM status sync lease requires the D1 binding');
  const owner = crypto.randomUUID();
  const now = Date.now();
  const result = await db.prepare(
    `INSERT INTO tstm_status_sync_locks (lock_name, owner, expires_at) VALUES (?, ?, ?)
     ON CONFLICT(lock_name) DO UPDATE SET owner = excluded.owner, expires_at = excluded.expires_at
     WHERE expires_at <= ?`,
  ).bind(lockName, owner, now + TSTM_STATUS_SYNC_LOCK_LEASE_MS, now).run();
  return result?.meta?.changes === 1 ? owner : null;
}

async function releaseTstmStatusSyncLock(env, owner, lockName) {
  await env.DB.prepare('DELETE FROM tstm_status_sync_locks WHERE lock_name = ? AND owner = ?')
    .bind(lockName, owner)
    .run();
}

/** Releases the lease, logging rather than failing the run when D1 refuses. */
async function releaseTstmStatusSyncLockSafely(env, owner, label, lockName = TSTM_STATUS_SYNC_LOCK_NAME) {
  try {
    await releaseTstmStatusSyncLock(env, owner, lockName);
  } catch (error) {
    console.error(`[beta-worker] ${label} status sync lease release failed`, formatErrorForLog(error));
  }
}

/** Takes the status sync lease if it can. `busy` means another run holds it. */
async function claimTstmStatusSyncLease(env, label, lockName = TSTM_STATUS_SYNC_LOCK_NAME) {
  // Unconfigured deployments have nothing to sync and must not touch D1.
  if (!readBetterStackConfig(env)) return { owner: null, busy: false };
  try {
    const owner = await acquireTstmStatusSyncLock(env, lockName);
    return { owner, busy: !owner };
  } catch (error) {
    // The lease only prevents duplicates; a D1 problem must not stop status reporting.
    console.warn(`[beta-worker] ${label} status sync running without a lease`, formatErrorForLog(error));
    return { owner: null, busy: false };
  }
}

/** Closes tracked Better Stack state on deployments where Auto-TSTM is disabled. */
async function runDisabledTstmTeardown(env, ctx, sourcePrefix, disabledReason) {
  const label = sourcePrefix === 'triggered' ? 'triggered TSTM' : 'TSTM';
  const reason = scrubBetaWorkerText(disabledReason ?? 'unspecified');
  const lease = await claimTstmStatusSyncLease(env, label);
  if (lease.busy) {
    console.info(`[beta-worker] ${label} status teardown skipped: another sync is running`);
    return { ran: false, failed: false };
  }
  try {
    await runTrackedOpsStateTeardown({ env });
  } catch (error) {
    await reportScheduledFailure(
      ctx,
      env,
      `${sourcePrefix}-tstm-status-teardown-failed`,
      `[beta-worker] ${label} status teardown failed`,
      error,
    );
    console.error(`[beta-worker] ${label} status sync skipped; tracked-state teardown failed`, reason);
    return { ran: false, failed: true };
  } finally {
    if (lease.owner) await releaseTstmStatusSyncLockSafely(env, lease.owner, label);
  }
  console.info(`[beta-worker] ${label} status sync skipped after tracked-state teardown`, reason);
  return { ran: false, failed: false };
}

/**
 * Runs the beta Auto-TSTM status task for either the cron backup or the authenticated publish trigger.
 * @returns {Promise<{ ran: boolean, failed: boolean }>}
 */
async function runTstmStatusSyncTask(env, ctx, sourcePrefix) {
  const label = sourcePrefix === 'triggered' ? 'triggered TSTM' : 'TSTM';
  const capability = getBetaTstmCapability(env);
  if (!capability.available) return runDisabledTstmTeardown(env, ctx, sourcePrefix, capability.reason);
  let lockOwner = null;
  try {
    const lease = await claimTstmStatusSyncLease(env, label);
    lockOwner = lease.owner;
    if (lease.busy) {
      console.info(`[beta-worker] ${label} status sync skipped: another sync is running`);
      return { ran: false, failed: false };
    }
    const ran = await runTstmStatusSyncFromEnv(env);
    return { ran, failed: false };
  } catch (error) {
    await reportScheduledFailure(
      ctx,
      env,
      `${sourcePrefix}-tstm-status-sync-failed`,
      `[beta-worker] ${label} status sync failed`,
      error,
    );
    return { ran: false, failed: true };
  } finally {
    if (lockOwner) {
      await releaseTstmStatusSyncLockSafely(env, lockOwner, label);
    }
  }
}

/** Mirrors late mesoscale data onto the status page. A failure is reported and never stops the other jobs. */
async function runMesoscaleStatusSyncTask(env, ctx) {
  const lockName = 'mesoscale-status-sync';
  // The lease stops an overlapping cron and publish trigger from opening duplicate notices.
  const lease = await claimTstmStatusSyncLease(env, 'mesoscale', lockName);
  if (lease.busy) return;
  try {
    await runMesoscaleStatusSync({ env });
  } catch (error) {
    await reportScheduledFailure(ctx, env, 'mesoscale-status-sync-failed', '[beta-worker] mesoscale status sync failed', error);
  } finally {
    if (lease.owner) await releaseTstmStatusSyncLockSafely(env, lease.owner, 'mesoscale', lockName);
  }
}

/** Handles the bearer-authenticated publish trigger for the Auto-TSTM status sync. Fails closed when unset. */
async function handleTstmStatusSyncTrigger(request, env, ctx) {
  if (request.method !== 'POST') return json({ ok: false }, 405, { Allow: 'POST' });
  const secret = String(env?.OPS_HEARTBEAT_SECRET || '').trim();
  const presented = readBearer(request).trim();
  if (!secret || !(await timingSafeStringEqual(presented, secret))) return json({ ok: false }, 403);
  await runMesoscaleStatusSyncTask(env, ctx);
  const result = await runTstmStatusSyncTask(env, ctx, 'triggered');
  if (result.failed) return json({ ok: false }, 500);
  return result.ran ? json({ ok: true }) : json({ ok: true, skipped: true });
}

/** Routes a beta API request to the internal trigger, Clerk webhook handler, or the D1-backed API. */
async function handleBetaApiRequest(request, env, url, ctx) {
  // Webhooks and the internal trigger write without going through handleApi.
  if (isFrozenWrite(env, request, url.pathname)) return writeFreezeResponse();
  if (url.pathname === '/api/internal/tstm-status-sync') return handleTstmStatusSyncTrigger(request, env, ctx);
  if (url.pathname === '/api/webhooks/clerk' && request.method === 'POST') return handleClerkWebhook(request, env, ctx);
  try { return await handleApi(request, env, ctx); }
  catch (error) { return workerErrorResponse(error, env, ctx); }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!(url.pathname === API_PREFIX || url.pathname.startsWith(`${API_PREFIX}/`))) {
      return serveGuardedAsset(request, env, url.pathname);
    }
    const started = performance.now();
    const response = await handleBetaApiRequest(request, env, url, ctx);
    const durationMs = Math.round((performance.now() - started) * 100) / 100;
    try {
      const routeTags = betaApiRouteTags(request.method, url.pathname);
      const reporting = Promise.resolve(captureBetaWorkerRequest(env, response.status, durationMs, routeTags)).catch(() => false);
      if (typeof ctx?.waitUntil === 'function') {
        try { ctx.waitUntil(reporting); } catch { reporting.catch(() => {}); }
      } else reporting.catch(() => {});
    } catch { /* telemetry must never affect the API response */ }
    return response;
  },
  async scheduled(controller, env, ctx) {
    if (isWriteFreezeEnabled(env)) {
      console.warn('[beta-worker] scheduled job skipped: GFC_WRITE_FREEZE is on');
      return;
    }
    const cron = controller?.cron;
    if (cron === TSTM_STATUS_SYNC_CRON) {
      await runMesoscaleStatusSyncTask(env, ctx);
      await runTstmStatusSyncTask(env, ctx, 'scheduled');
      return;
    }
    if (cron && cron !== STRIPE_CLEANUP_CRON) {
      await reportScheduledFailure(ctx, env, 'scheduled-unknown-cron', '[beta-worker] unknown scheduled cron', new Error(`unknown scheduled cron: ${cron}`));
      return;
    }
    await runShareLinkPurge(env, ctx);
    try { await flushStripeCleanupQueue(env, ctx); }
    catch (error) {
      await reportScheduledFailure(ctx, env, 'scheduled-stripe-cleanup-failed', '[beta-worker] Stripe cleanup queue failed', error);
    }
    if (!env.DB) return;
    if (trial.premiumTrialEnabled(env) && env.PUBLIC_ORIGIN) {
      try { await queueTrialReminders(env.DB, `${env.PUBLIC_ORIGIN}/account`); }
      catch (error) {
        await reportScheduledFailure(ctx, env, 'scheduled-trial-reminders-failed', '[beta-worker] Premium trial reminder queue failed', error);
      }
      try { await deliverTrialReminders(env.DB, env); }
      catch (error) {
        await reportScheduledFailure(ctx, env, 'scheduled-trial-reminder-delivery-failed', '[beta-worker] Premium trial reminder delivery failed', error);
      }
    }
    try {
      await env.DB.prepare("DELETE FROM product_metric_events WHERE event_date < date('now', '-90 days')").run();
      await env.DB.prepare("DELETE FROM stripe_events WHERE processed_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-90 days')").run();
    } catch (error) {
      await reportScheduledFailure(ctx, env, 'scheduled-retention-cleanup-failed', '[beta-worker] retention cleanup failed', error);
    }
  },
};

export const __test = { stripeEventOrderGuard: STRIPE_EVENT_ORDER_GUARD, authenticate, emailSnapshotKey, deleteBetaUserData, handleClerkUserDeleted, reportPaidEntitlementLoss, clearAuthCache: () => clearAuthProfileCache() };

async function runShareLinkPurge(env, ctx) {
  if (!env.DB) return;
  try {
    await purgeExpiredShareLinks(env.DB);
  } catch (error) {
    await reportScheduledFailure(ctx, env, 'scheduled-share-link-purge-failed', '[beta-worker] share link purge failed', error);
  }
}
