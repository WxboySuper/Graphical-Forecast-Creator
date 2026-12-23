import { createHash } from 'node:crypto';

/**
 * Independent restatement of what first-login migration should store in D1
 * for a given snapshot, written from cloudflare/beta-user-migration.mjs and
 * cloudflare/migrations. The rehearsal compares the real D1 rows against
 * this module. Where the two disagree, the rehearsal reports a mismatch
 * instead of adjusting either side to match.
 */

export function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value).sort().map((key) => [key, canonical(value[key])]),
    );
  }
  return value;
}

export function canonicalJson(value) {
  return JSON.stringify(canonical(value));
}

export const sha256 = (value) => createHash('sha256').update(value).digest('hex');

const isObject = (value) => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const stringOrNull = (value) => (typeof value === 'string' ? value : null);
const VOLATILE_ENTITLEMENT_KEYS = ['updatedAt', 'stripeSyncAttemptAt', 'lastStripeEventCreated'];
const STRIPE_INTERVAL_TO_PLAN = { year: 'annual', month: 'monthly' };

function withoutVolatileKeys(record) {
  if (!isObject(record)) return record;
  const copy = { ...record };
  for (const key of VOLATILE_ENTITLEMENT_KEYS) delete copy[key];
  return copy;
}

/** Replica of buildSnapshotEntitlement in beta-user-migration.mjs. */
export function expectedSnapshotEntitlement(entitlement, clerkId) {
  const betaOverrideActive = entitlement.betaOverrideActive === true;
  return {
    uid: clerkId,
    premiumActive: betaOverrideActive,
    betaOverrideActive,
    billingStatus: 'pending_verification',
    effectiveSource: betaOverrideActive ? 'beta_override' : 'none',
    stripeCustomerId: stringOrNull(entitlement.stripeCustomerId),
    stripeSubscriptionId: stringOrNull(entitlement.stripeSubscriptionId),
    planInterval: entitlement.planInterval === 'annual' || entitlement.planInterval === 'monthly'
      ? entitlement.planInterval
      : null,
    cancelAtPeriodEnd: entitlement.cancelAtPeriodEnd === true,
    currentPeriodEnd: stringOrNull(entitlement.currentPeriodEnd),
    pendingStripeSync: Boolean(entitlement.stripeCustomerId || entitlement.stripeSubscriptionId),
    migratedFromSnapshot: true,
  };
}

/**
 * Replica of the entitlement after a successful Stripe refresh for a
 * migrated pending user (buildMigratedStripeEntitlement in the Worker),
 * given the synthetic Stripe subscription the stub returns.
 */
export function expectedRefreshedEntitlement(snapshotEntitlement, person) {
  const base = expectedSnapshotEntitlement(snapshotEntitlement, person.clerkId);
  const intent = person.stripeIntent;
  const status = intent.status;
  const active = status === 'active' || status === 'trialing';
  const betaOverrideActive = base.betaOverrideActive;
  const stripeSource = active ? 'stripe' : 'none';
  return {
    ...base,
    premiumActive: betaOverrideActive || active,
    billingStatus: status,
    stripeSubscriptionId: intent.subscriptionId,
    cancelAtPeriodEnd: intent.cancelAtPeriodEnd,
    currentPeriodEnd: new Date(intent.currentPeriodEndSeconds * 1000).toISOString(),
    planInterval: (Object.hasOwn(STRIPE_INTERVAL_TO_PLAN, intent.interval) ? STRIPE_INTERVAL_TO_PLAN[intent.interval] : null) ?? base.planInterval,
    effectiveSource: betaOverrideActive ? 'beta_override' : stripeSource,
    pendingStripeSync: false,
    // The Worker stamps lastStripeEventCreated with the refresh attempt time
    // for the webhook order guard; it is wall-clock dependent like updatedAt.
  };
}

export function expectedEntitlement(person, snapshot) {
  const entitlement = snapshot?.userEntitlement;
  if (entitlement === null || entitlement === undefined) return null;
  if (!isObject(entitlement)) return { __invalid: 'SNAPSHOT_ENTITLEMENT_INVALID' };
  const base = expectedSnapshotEntitlement(entitlement, person.clerkId);
  if (!base.pendingStripeSync || !person.stripeIntent) return base;
  if (person.stripeIntent.status === 'missing') {
    // The refresh writes a stripeSyncAttemptAt marker, fails against Stripe,
    // and leaves the pending snapshot entitlement in place. The timestamp is
    // volatile and excluded from hashing by withoutVolatileKeys.
    return base;
  }
  return expectedRefreshedEntitlement(entitlement, person);
}

export function expectedProducts(snapshot, clerkId) {
  return (snapshot?.customProducts ?? []).map((product) => {
    const data = { ...(product.data ?? {}), userId: clerkId };
    const id = typeof data.id === 'string' && data.id ? data.id : product.id;
    return { ...data, id, version: 1 };
  });
}

export function expectedCycles(snapshot, clerkId) {
  return (snapshot?.cloudCycles ?? []).map((cycle) => ({
    id: cycle.id,
    label: typeof cycle.label === 'string' ? cycle.label.trim() : cycle.label,
    cycleDate: cycle.cycleDate,
    metadata: { ...(isObject(cycle.metadata) ? cycle.metadata : {}), userId: clerkId },
    payloadJson: typeof cycle.payloadJson === 'string' ? cycle.payloadJson : JSON.stringify(cycle.payloadJson ?? {}),
  }));
}

export function expectedWorkflow(snapshot) {
  return (snapshot?.workflowAwareness ?? []).map((record) => ({ id: record.id, data: record.data }));
}

export function expectedSettings(snapshot) {
  const settings = snapshot?.userSettings;
  if (settings === null || settings === undefined) return null;
  if (!isObject(settings)) return { __invalid: 'SNAPSHOT_SETTINGS_INVALID' };
  const copy = { ...settings };
  delete copy.cloudCycles;
  return copy;
}

export function expectedMetrics(snapshot, clerkId) {
  const metrics = snapshot?.userMetrics;
  if (metrics === null || metrics === undefined) return null;
  if (!isObject(metrics)) return { __invalid: 'SNAPSHOT_METRICS_INVALID' };
  return { ...metrics, uid: clerkId };
}

export function checksumFor(records) {
  const entries = records.map((record) => canonicalJson(record)).sort();
  return sha256(entries.join('\n'));
}

export function expectedChecksums(person, snapshot) {
  const clerkId = person.clerkId;
  const settings = expectedSettings(snapshot);
  const metrics = expectedMetrics(snapshot, clerkId);
  const entitlement = expectedEntitlement(person, snapshot);
  const cycles = expectedCycles(snapshot, clerkId);
  const workflow = expectedWorkflow(snapshot);
  const products = expectedProducts(snapshot, clerkId);
  return {
    settingsHash: settings ? sha256(canonicalJson(settings)) : null,
    metricsHash: metrics ? sha256(canonicalJson(metrics)) : null,
    entitlementHash: entitlement ? sha256(canonicalJson(withoutVolatileKeys(entitlement))) : null,
    cyclesHash: checksumFor(cycles.map((cycle) => [
      cycle.id, cycle.label, cycle.cycleDate, canonicalJson(cycle.metadata), cycle.payloadJson,
    ])),
    workflowHash: checksumFor(workflow.map((record) => [record.id, canonicalJson(record.data)])),
    productsHash: checksumFor(products.map((product) => [
      product.id, canonicalJson(product),
    ])),
    counts: {
      cycles: cycles.length,
      workflow: workflow.length,
      products: products.length,
    },
  };
}

export function actualChecksums(rows, clerkId) {
  const parseErrors = [];
  const parse = (text, label) => {
    try { return JSON.parse(text); } catch {
      parseErrors.push(label);
      return { __parseError: String(text) };
    }
  };
  const settingsRow = rows.settings.get(clerkId);
  const metricsRow = rows.metrics.get(clerkId);
  const entitlementRow = rows.entitlements.get(clerkId);
  const cycles = [...rows.cloudCycles.values()].filter((row) => row.user_id === clerkId);
  const workflow = [...rows.workflowAwareness.values()].filter((row) => row.user_id === clerkId);
  const products = [...rows.customProducts.values()].filter((row) => row.user_id === clerkId);
  const entitlement = entitlementRow ? withoutVolatileKeys(parse(entitlementRow.data_json, 'user_entitlements.data_json')) : null;
  return {
    settingsHash: settingsRow ? sha256(canonicalJson(parse(settingsRow.data_json, 'user_settings.data_json'))) : null,
    metricsHash: metricsRow ? sha256(canonicalJson(parse(metricsRow.data_json, 'user_metrics.data_json'))) : null,
    entitlementHash: entitlement ? sha256(canonicalJson(entitlement)) : null,
    entitlement,
    cyclesHash: checksumFor(cycles.map((row) => [
      row.id, row.label, row.cycle_date,
      canonicalJson(parse(row.metadata_json, `cloud_cycles(${row.id}).metadata_json`)), row.payload_json,
    ])),
    workflowHash: checksumFor(workflow.map((row) => [
      row.cycle_id, canonicalJson(parse(row.data_json, `workflow_awareness(${row.cycle_id}).data_json`)),
    ])),
    productsHash: checksumFor(products.map((row) => {
      const data = parse(row.data_json, `custom_products(${row.product_id}).data_json`);
      return [row.product_id, canonicalJson(data)];
    })),
    counts: { cycles: cycles.length, workflow: workflow.length, products: products.length },
    parseErrors,
  };
}

export function droppedEntitlementFields(snapshot) {
  const entitlement = snapshot?.userEntitlement;
  if (!isObject(entitlement)) return [];
  const kept = new Set(Object.keys(expectedSnapshotEntitlement(entitlement, 'uid_placeholder')));
  return Object.keys(entitlement).filter((key) => !kept.has(key)).sort();
}
