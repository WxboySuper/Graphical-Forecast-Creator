import { MAX_CYCLE_BYTES, isObject, normalizeEmail, sha256Hex } from './beta-worker-utils.mjs';
import { isValidSnapshotManifest } from './beta-snapshot-manifest.mjs';

const MAX_CUSTOM_PRODUCTS = 20;
const MAX_WORKFLOW_RECORDS = 200;
const MAX_MIGRATED_CLOUD_CYCLES = 300;
const MAX_MIGRATED_WORKFLOW_RECORDS = MAX_WORKFLOW_RECORDS;
const MAX_MIGRATED_CUSTOM_PRODUCTS = 48;
const MAX_MIGRATION_BYTES = 20_000_000;
/** Returns the plan interval only when it is a known monthly or annual value. */
const normalizePlanInterval = (value) => value === 'annual' || value === 'monthly' ? value : null;
/** Returns the sha256 hash for the snapshot stored under a normalized email address. */
const emailSnapshotHash = (email) => sha256Hex(normalizeEmail(email));
/** Returns the R2 key for the snapshot stored under a normalized email address. */
const emailSnapshotKey = async (email) => {
  return `by-email/${await emailSnapshotHash(email)}.json`;
};

/** Queues the snapshot settings write, excluding legacy cloud cycles handled separately. */
function appendSnapshotSettings({ snapshot, user, env, now, statements, accountForMigrationBytes }) {
  const settings = snapshot.userSettings;
  if (settings === null || settings === undefined) return;
  if (!isObject(settings)) throw new Error('SNAPSHOT_SETTINGS_INVALID');
  const settingsWithoutLegacyCycles = { ...settings };
  delete settingsWithoutLegacyCycles.cloudCycles;
  accountForMigrationBytes(settingsWithoutLegacyCycles);
  statements.push(env.DB.prepare(`INSERT INTO user_settings (user_id, data_json, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET data_json = json_patch(excluded.data_json, user_settings.data_json), updated_at = excluded.updated_at`)
    .bind(user.clerkId, JSON.stringify(settingsWithoutLegacyCycles), now));
}

const ENTITLEMENT_UPSERT_SQL = `INSERT INTO user_entitlements (user_id, data_json, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET data_json = json_patch(
          json_patch(excluded.data_json, user_entitlements.data_json),
          json_object(
            'stripeCustomerId', COALESCE(json_extract(user_entitlements.data_json, '$.stripeCustomerId'), json_extract(excluded.data_json, '$.stripeCustomerId')),
            'stripeSubscriptionId', COALESCE(json_extract(user_entitlements.data_json, '$.stripeSubscriptionId'), json_extract(excluded.data_json, '$.stripeSubscriptionId')),
            'pendingStripeSync', CASE WHEN json_extract(user_entitlements.data_json, '$.pendingStripeSync') = 1 OR json_extract(excluded.data_json, '$.pendingStripeSync') = 1 THEN json('true') ELSE json('false') END
          )
        ), updated_at = excluded.updated_at`;

/** Returns the value when it is a string, else null. */
const stringOrNull = (value) => (typeof value === 'string' ? value : null);

/** Builds the pending-verification entitlement for a snapshot; Stripe re-verifies paid access, beta overrides carry over. */
function buildSnapshotEntitlement(entitlement, userId) {
  const betaOverrideActive = entitlement.betaOverrideActive === true;
  return {
    uid: userId,
    premiumActive: betaOverrideActive,
    betaOverrideActive,
    billingStatus: 'pending_verification',
    effectiveSource: betaOverrideActive ? 'beta_override' : 'none',
    stripeCustomerId: stringOrNull(entitlement.stripeCustomerId),
    stripeSubscriptionId: stringOrNull(entitlement.stripeSubscriptionId),
    planInterval: normalizePlanInterval(entitlement.planInterval),
    cancelAtPeriodEnd: entitlement.cancelAtPeriodEnd === true,
    currentPeriodEnd: stringOrNull(entitlement.currentPeriodEnd),
    pendingStripeSync: Boolean(entitlement.stripeCustomerId || entitlement.stripeSubscriptionId),
    migratedFromSnapshot: true,
  };
}

/** Queues the pending-verification entitlement write built from the snapshot. */
function appendSnapshotEntitlement({ snapshot, user, env, now, statements, accountForMigrationBytes }) {
  const entitlement = snapshot.userEntitlement;
  if (entitlement === null || entitlement === undefined) return;
  if (!isObject(entitlement)) throw new Error('SNAPSHOT_ENTITLEMENT_INVALID');
  accountForMigrationBytes(entitlement);
  statements.push(env.DB.prepare(ENTITLEMENT_UPSERT_SQL)
    .bind(user.clerkId, JSON.stringify(buildSnapshotEntitlement(entitlement, user.clerkId)), now));
}

/** Queues the snapshot metrics write with the uid rewritten to the Clerk ID. */
function appendSnapshotMetrics({ snapshot, user, env, now, statements, accountForMigrationBytes }) {
  const metrics = snapshot.userMetrics;
  if (metrics === null || metrics === undefined) return;
  if (!isObject(metrics)) throw new Error('SNAPSHOT_METRICS_INVALID');
  accountForMigrationBytes(metrics);
  statements.push(env.DB.prepare(`INSERT INTO user_metrics (user_id, data_json, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET data_json = json_patch(excluded.data_json, user_metrics.data_json), updated_at = excluded.updated_at`)
    .bind(user.clerkId, JSON.stringify({ ...metrics, uid: user.clerkId }), now));
}

/** Queues settings, entitlement, and metrics writes for a snapshot. */
function appendSnapshotAccountDocuments(context) {
  appendSnapshotSettings(context);
  appendSnapshotEntitlement(context);
  appendSnapshotMetrics(context);
}

/** Validates one snapshot cycle and returns it with normalized labels and payload size. */
function validateSnapshotCycle(cycle) {
  assertCycleObject(cycle);
  assertCycleId(cycle.id);
  const { label, cycleDate } = readCycleLabels(cycle);
  assertCycleMetadata(cycle.metadata);
  const payloadJson = serializeCyclePayload(cycle.payloadJson);
  const payloadBytes = new TextEncoder().encode(payloadJson).length;
  const now = new Date().toISOString();
  if (payloadBytes > MAX_CYCLE_BYTES) throw new Error('SNAPSHOT_CYCLE_TOO_LARGE');
  assertJsonPayload(payloadJson);
  return {
    ...cycle, label, cycleDate, payloadJson, payloadBytes,
    createdAt: normalizeSnapshotTimestamp(cycle.createdAt, new Date(0).toISOString()),
    updatedAt: normalizeSnapshotTimestamp(cycle.updatedAt, now),
  };
}

/** Returns the value when it parses as a date, else the fallback. */
function normalizeSnapshotTimestamp(value, fallback) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return fallback;
  return value;
}

/** Throws unless the cycle is a plain object. */
function assertCycleObject(cycle) {
  if (!isObject(cycle)) throw new Error('SNAPSHOT_CYCLE_INVALID');
}

/** Throws unless the cycle ID passes snapshot ID validation. */
function assertCycleId(id) {
  assertSnapshotId(id, 'SNAPSHOT_CYCLE_ID_INVALID');
}

const SNAPSHOT_ID_VALIDATORS = [
  (id) => typeof id === 'string',
  (id) => id.length > 0 && id.length <= 128,
  (id) => !id.includes('/'),
];

/** Throws with the given code unless the ID passes every snapshot ID validator. */
function assertSnapshotId(id, code) {
  if (!SNAPSHOT_ID_VALIDATORS.every((validate) => validate(id))) throw new Error(code);
}

/** Reads and validates the label and cycle date from a snapshot cycle. */
function readCycleLabels(cycle) {
  const label = typeof cycle.label === 'string' ? cycle.label.trim() : '';
  const cycleDate = typeof cycle.cycleDate === 'string' ? cycle.cycleDate : '';
  if (!label || label.length > 200) throw new Error('SNAPSHOT_CYCLE_INVALID');
  if (!cycleDate || cycleDate.length > 32) throw new Error('SNAPSHOT_CYCLE_INVALID');
  return { label, cycleDate };
}

/** Throws unless cycle metadata is absent or a plain object. */
function assertCycleMetadata(metadata) {
  if (metadata === undefined || metadata === null) return;
  if (!isObject(metadata)) throw new Error('SNAPSHOT_CYCLE_METADATA_INVALID');
}

/** Serializes a cycle payload value to its JSON string form. */
function serializeCyclePayload(payload) {
  return typeof payload === 'string' ? payload : JSON.stringify(payload ?? {});
}

/** Throws unless the payload text parses as JSON. */
function assertJsonPayload(payloadJson) {
  try { JSON.parse(payloadJson); } catch { throw new Error('SNAPSHOT_CYCLE_INVALID'); }
}

/** Validates and queues one migrated cloud cycle row. */
function appendSnapshotCycle(cycle, context) {
  const validated = validateSnapshotCycle(cycle);
  const { user, env, now, statements, accountForMigrationBytes } = context;
  accountForMigrationBytes(validated.payloadJson);
  const metadataJson = JSON.stringify({ ...(validated.metadata || {}), userId: user.clerkId });
  accountForMigrationBytes(metadataJson);
  statements.push(env.DB.prepare(`INSERT OR IGNORE INTO cloud_cycles
          (id, user_id, label, cycle_date, metadata_json, payload_json, payload_bytes, migration_import, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`)
    .bind(validated.id, user.clerkId, validated.label, validated.cycleDate, metadataJson,
      validated.payloadJson, validated.payloadBytes, validated.createdAt || now, validated.updatedAt || now));
}

/** Queues migrated cloud cycle rows for every snapshot cycle. */
function appendSnapshotCycles(cloudCycles, context) {
  for (const cycle of cloudCycles) appendSnapshotCycle(cycle, context);
}

/** Validates and queues one migrated workflow awareness row. */
function appendSnapshotWorkflow(record, context) {
  validateWorkflowRecord(record);
  const workflowJson = serializeWorkflowData(record.data);
  if (new TextEncoder().encode(workflowJson).length > MAX_CYCLE_BYTES) throw new Error('SNAPSHOT_WORKFLOW_TOO_LARGE');
  context.accountForMigrationBytes(workflowJson);
  context.statements.push(context.env.DB.prepare('INSERT OR IGNORE INTO workflow_awareness (user_id, cycle_id, data_json, migration_import) VALUES (?, ?, ?, 1)')
    .bind(context.user.clerkId, record.id, workflowJson));
}

/** Validates one snapshot workflow record shape and ID. */
function validateWorkflowRecord(record) {
  assertWorkflowRecordObject(record);
  assertWorkflowRecordData(record.data);
  assertWorkflowRecordId(record.id);
}

/** Throws unless the workflow record is a plain object. */
function assertWorkflowRecordObject(record) {
  if (!isObject(record)) throw new Error('SNAPSHOT_WORKFLOW_INVALID');
}

/** Throws unless workflow record data is a plain object. */
function assertWorkflowRecordData(data) {
  if (!isObject(data)) throw new Error('SNAPSHOT_WORKFLOW_INVALID');
}

/** Throws unless the workflow record ID passes snapshot ID validation. */
function assertWorkflowRecordId(id) {
  assertSnapshotId(id, 'SNAPSHOT_WORKFLOW_ID_INVALID');
}

/** Serializes workflow record data to JSON. */
function serializeWorkflowData(data) {
  return JSON.stringify(data);
}

/** Queues migrated workflow rows for every snapshot record. */
function appendSnapshotWorkflows(workflowAwareness, context) {
  for (const record of workflowAwareness) appendSnapshotWorkflow(record, context);
}

/** Normalizes one snapshot product into its migrated D1 shape and JSON. */
function normalizeSnapshotProduct(product, userId) {
  assertProductObject(product);
  const migrated = { ...(product.data || {}), userId };
  const id = typeof migrated.id === 'string' && migrated.id ? migrated.id : product.id;
  assertProductId(id);
  assertNotBuiltIn(migrated);
  migrated.id = id;
  migrated.version = 1;
  const dataJson = JSON.stringify(migrated);
  if (new TextEncoder().encode(dataJson).length > MAX_CYCLE_BYTES) throw new Error('SNAPSHOT_PRODUCT_TOO_LARGE');
  return { id, migrated, dataJson };
}

/** Throws unless the product and its data, when present, are plain objects. */
function assertProductObject(product) {
  if (!isObject(product)) throw new Error('SNAPSHOT_PRODUCT_INVALID');
  if (product.data === undefined || product.data === null) return;
  if (!isObject(product.data)) throw new Error('SNAPSHOT_PRODUCT_INVALID');
}

/** Throws unless the product ID passes snapshot ID validation. */
function assertProductId(id) {
  assertSnapshotId(id, 'SNAPSHOT_PRODUCT_ID_INVALID');
}

/** Throws when a snapshot product claims to be built in. */
function assertNotBuiltIn(product) {
  if (product.builtIn === true) throw new Error('SNAPSHOT_PRODUCT_INVALID');
}

/** Returns the first free standard slot, or a legacy slot name when standard slots are full. */
function findProductSlot(index, occupied) {
  const slot = Array.from({ length: MAX_CUSTOM_PRODUCTS }, (_, n) => `product-${String(n + 1).padStart(2, '0')}`).find((id) => !occupied.has(id));
  if (slot) return slot;
  let suffix = 0;
  let candidate = `legacy-${index + 1}`;
  while (occupied.has(candidate)) candidate = `legacy-${index + 1}-${++suffix}`;
  return candidate;
}

/** Queues one migrated custom product unless the account already has that product ID. */
function appendSnapshotProduct(product, index, context, state) {
  const { id, migrated, dataJson } = normalizeSnapshotProduct(product, context.user.clerkId);
  if (state.existingIds.has(id)) {
    return;
  }
  context.accountForMigrationBytes(dataJson);
  const slotId = findProductSlot(index, state.occupiedSlots);
  state.occupiedSlots.add(slotId);
  state.existingIds.set(id, true);
  context.statements.push(context.env.DB.prepare('INSERT OR IGNORE INTO custom_products (user_id, slot_id, product_id, data_json, migration_import) VALUES (?, ?, ?, ?, 1)')
    .bind(context.user.clerkId, slotId, id, JSON.stringify(migrated)));
}

/** Queues migrated custom products around slots already present in D1. */
async function appendSnapshotProducts(customProducts, context) {
  const rows = (await context.env.DB.prepare('SELECT slot_id, product_id, migration_import FROM custom_products WHERE user_id = ?')
    .bind(context.user.clerkId).all()).results || [];
  const state = {
    occupiedSlots: new Set(rows.map((row) => row.slot_id)),
    existingIds: new Map(rows.map((row) => [row.product_id, row.migration_import === 1])),
  };
  // Sequential on purpose: appendSnapshotProduct mutates the shared slot state.
  for (const [index, product] of customProducts.entries()) appendSnapshotProduct(product, index, context, state);
}

/** Reads the three snapshot collections, treating missing collections as empty and rejecting non-arrays. */
function readSnapshotCollections(snapshot) {
  /** Reads one collection by key, treating a missing collection as empty. */
  const read = (key) => {
    const value = snapshot[key];
    if (value === null || value === undefined) return [];
    if (!Array.isArray(value)) throw new Error(`SNAPSHOT_${key.toUpperCase()}_INVALID`);
    return value;
  };
  return {
    cloudCycles: read('cloudCycles'),
    workflowAwareness: read('workflowAwareness'),
    customProducts: read('customProducts'),
  };
}

/** Throws when two records in a collection share the same non-empty ID. */
function assertUniqueSnapshotIds(records, readId, code) {
  const ids = new Set();
  for (const record of records) {
    const id = readId(record);
    if (typeof id !== 'string' || !id) continue;
    if (ids.has(id)) throw new Error(code);
    ids.add(id);
  }
}

/** Validates snapshot collection uniqueness and size limits. */
function validateSnapshotCollections({ cloudCycles, workflowAwareness, customProducts }) {
  validateUniqueCollections({ cloudCycles, workflowAwareness, customProducts });
  validateCollectionLimits({ cloudCycles, workflowAwareness, customProducts });
}

/** Validates ID uniqueness across cycles, workflow records, and products. */
function validateUniqueCollections({ cloudCycles, workflowAwareness, customProducts }) {
  assertUniqueSnapshotIds(cloudCycles, (record) => record?.id, 'SNAPSHOT_CYCLE_DUPLICATE_ID');
  assertUniqueSnapshotIds(workflowAwareness, (record) => record?.id, 'SNAPSHOT_WORKFLOW_DUPLICATE_ID');
  assertUniqueSnapshotIds(customProducts, (record) => record?.data?.id || record?.id, 'SNAPSHOT_PRODUCT_DUPLICATE_ID');
}

/** Throws when a snapshot collection exceeds its migration limit. */
function validateCollectionLimits({ cloudCycles, workflowAwareness, customProducts }) {
  const limits = [
    [cloudCycles, MAX_MIGRATED_CLOUD_CYCLES, 'SNAPSHOT_CYCLE_QUOTA_EXCEEDED'],
    [workflowAwareness, MAX_MIGRATED_WORKFLOW_RECORDS, 'SNAPSHOT_WORKFLOW_QUOTA_EXCEEDED'],
    [customProducts, MAX_MIGRATED_CUSTOM_PRODUCTS, 'SNAPSHOT_PRODUCT_QUOTA_EXCEEDED'],
  ];
  for (const [records, limit, error] of limits) if (records.length > limit) throw new Error(error);
}

/** Returns a counter that throws once migrated bytes exceed the snapshot ceiling. */
function createMigrationByteCounter() {
  let bytes = 0;
  return (value) => {
    bytes += new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value)).length;
    if (bytes > MAX_MIGRATION_BYTES) throw new Error('SNAPSHOT_MIGRATION_TOO_LARGE');
  };
}

/** Builds all D1 statements for a snapshot migration without executing them. */
async function buildSnapshotStatements({ user, env, snapshot, now, collections }) {
  const accountForMigrationBytes = createMigrationByteCounter();
  const statements = [];
  const context = { snapshot, user, env, now, statements, accountForMigrationBytes };
  appendSnapshotAccountDocuments(context);
  appendSnapshotCycles(collections.cloudCycles, context);
  appendSnapshotWorkflows(collections.workflowAwareness, context);
  await appendSnapshotProducts(collections.customProducts, context);
  return statements;
}

/** Marks the user migrating, then writes statements in batches of 50. */
async function executeSnapshotMigration(db, user, now, statements) {
  statements.push(db.prepare('UPDATE users SET migration_status = ?, migrated_at = ?, updated_at = ? WHERE clerk_id = ?')
    .bind('complete', now, now, user.clerkId));
  await db.prepare("UPDATE users SET migration_status = 'migrating', updated_at = ? WHERE clerk_id = ?")
    .bind(now, user.clerkId).run();
  // D1 batches are atomic individually; imported-row writes use INSERT OR IGNORE / merge semantics,
  // so a later sign-in can safely retry after a batch failure before the final status update runs.
  for (let offset = 0; offset < statements.length; offset += 50) await db.batch(statements.slice(offset, offset + 50));
}

/** Records migration failure on the user row, logging instead of throwing on write errors. */
async function markSnapshotMigrationFailed(db, user) {
  try {
    await db.prepare('UPDATE users SET migration_status = ?, updated_at = ? WHERE clerk_id = ?')
      .bind('failed', new Date().toISOString(), user.clerkId).run();
  } catch (error) {
    console.error('[beta-worker] failed to record snapshot migration error', error);
  }
}

/** Validates and applies a snapshot, marking the user failed and rethrowing on any error. */
async function applySnapshotMigration(user, env, snapshot, now) {
  if (!snapshot) return;
  try {
    const collections = readSnapshotCollections(snapshot);
    validateSnapshotCollections(collections);
    const statements = await buildSnapshotStatements({ user, env, snapshot, now, collections });
    await executeSnapshotMigration(env.DB, user, now, statements);
  } catch (error) {
    await markSnapshotMigrationFailed(env.DB, user);
    throw error;
  }
}

/** Returns the D1 user row for a Clerk ID, if present. */
function findClerkUser(db, clerkId) {
  return db.prepare('SELECT * FROM users WHERE clerk_id = ?').bind(clerkId).first();
}

/** Throws when the normalized email belongs to a different Clerk account. */
async function assertEmailAvailable(db, user) {
  const email = normalizeEmail(user.email);
  const owner = await db.prepare('SELECT clerk_id FROM users WHERE email = ?').bind(email).first();
  if (owner && owner.clerk_id !== user.clerkId) throw new Error('EMAIL_ALREADY_LINKED');
}

/** Updates email, verified flag, and display name for an existing Clerk user. */
async function updateClerkProfile(db, user) {
  try {
    await db.prepare('UPDATE users SET email = ?, email_verified = 1, display_name = ?, updated_at = ? WHERE clerk_id = ?')
      .bind(normalizeEmail(user.email), user.displayName, new Date().toISOString(), user.clerkId).run();
  } catch (error) {
    const message = String(error?.message || '');
    if (isEmailUniqueViolation(error, message)) throw new Error('EMAIL_ALREADY_LINKED');
    throw error;
  }
}

/** True when an error is the users.email unique constraint, by D1 code or message. */
function isEmailUniqueViolation(error, message) {
  const code = error?.code || error?.cause?.code;
  return code === 'SQLITE_CONSTRAINT_UNIQUE'
    || code === 'SQLITE_CONSTRAINT'
    || /UNIQUE constraint failed:\s*users\.email\b/i.test(message);
}

/** Fetches and parses the snapshot for a verified email, verifying its manifest and stored identity. */
async function readUserSnapshot(env, email) {
  requireSnapshotBinding(env);
  const emailHash = await emailSnapshotHash(email);
  const object = await env.FIRESTORE_SNAPSHOT.get(`by-email/${emailHash}.json`);
  if (!object) return null;
  const snapshot = await parseSnapshotObject(object);
  await validateSnapshotManifest(env, emailHash);
  validateSnapshotIdentity(snapshot, email);
  return snapshot;
}

/**
 * Statements recording a deleted account, so its migration snapshot is never imported again. The snapshot
 * object stays: the beta deploy verifies that every object in the manifest is still there. The legacy uid
 * covers an account whose email changed after it was imported.
 */
export async function forgetUserSnapshot(env, { email, legacy_uid: legacyUid }) {
  const keys = [email && `email:${await emailSnapshotHash(email)}`, legacyUid && `uid:${legacyUid}`].filter(Boolean);
  const now = new Date().toISOString();
  return keys.map((key) => env.DB.prepare('INSERT OR IGNORE INTO deleted_snapshots (snapshot_key, deleted_at) VALUES (?, ?)')
    .bind(key, now));
}

/** True when an account with this identity was deleted. */
async function isSnapshotForgotten(db, key) {
  return Boolean(await db.prepare('SELECT snapshot_key FROM deleted_snapshots WHERE snapshot_key = ?').bind(key).first());
}

/** The snapshot for a sign-in email, unless it belongs to a deleted account. */
async function readImportableSnapshot(env, email) {
  if (await isSnapshotForgotten(env.DB, `email:${await emailSnapshotHash(email)}`)) return null;
  const snapshot = await readUserSnapshot(env, email);
  if (snapshot && await isSnapshotForgotten(env.DB, `uid:${snapshot.uid}`)) return null;
  return snapshot;
}

/** Throws unless the snapshot manifest is complete and lists the sign-in email hash. */
async function validateSnapshotManifest(env, emailHash) {
  const manifest = await readSnapshotManifest(env);
  if (!isRuntimeSnapshotManifest(manifest)) throw new Error('SNAPSHOT_MANIFEST_INVALID');
  if (!manifest.userSnapshotEmailHashes.includes(emailHash)) throw new Error('SNAPSHOT_IDENTITY_MISMATCH');
}

/** Reads and parses the R2 snapshot manifest object. */
async function readSnapshotManifest(env) {
  const object = await env.FIRESTORE_SNAPSHOT.get('manifest.json');
  if (!object) throw new Error('SNAPSHOT_MANIFEST_INVALID');
  try {
    const manifest = await object.json();
    if (isObject(manifest)) return manifest;
  } catch { /* handled as invalid manifest below */ }
  throw new Error('SNAPSHOT_MANIFEST_INVALID');
}

/** True when the manifest has a project id and passes the shared complete-manifest rules. */
function isRuntimeSnapshotManifest(manifest) {
  return typeof manifest?.projectId === 'string' && manifest.projectId.trim().length > 0
    && isValidSnapshotManifest(manifest, manifest.projectId);
}

/** Throws a coded configuration error when the snapshot R2 binding is absent. */
function requireSnapshotBinding(env) {
  if (env.FIRESTORE_SNAPSHOT) return;
  const error = new Error('FIRESTORE_SNAPSHOT binding is not configured.');
  error.code = 'SNAPSHOT_CONFIG_MISSING';
  throw error;
}

/** Parses a snapshot object body, throwing when it is not a JSON object. */
async function parseSnapshotObject(object) {
  try {
    const snapshot = await object.json();
    if (isObject(snapshot)) return snapshot;
  } catch { /* handled as invalid snapshot below */ }
  throw new Error('SNAPSHOT_INVALID');
}

/** Throws when a present snapshot profile is not a plain object. */
function validateSnapshotProfile(snapshot) {
  const profile = snapshot.userProfile;
  if (profile === undefined || profile === null) return;
  if (!isObject(profile)) throw new Error('SNAPSHOT_PROFILE_INVALID');
}

/**
 * Verifies the identity stored inside a snapshot against the verified Clerk
 * email it was fetched for. The R2 key is only a hash of an email address, so
 * a file stored under the wrong key must not import into the account that
 * happens to fetch it: stored emails must match, a top-level uid must be
 * present, and the uid copies in the entitlement, metrics, profile, and
 * settings documents must agree with it.
 */
export function validateSnapshotIdentity(snapshot, email) {
  validateSnapshotProfile(snapshot);
  assertSnapshotEmailsMatch(snapshot, email);
  assertSnapshotUidsAgree(snapshot);
}

/** Requires at least one stored email, and every stored email to match the verified Clerk email. */
function assertSnapshotEmailsMatch(snapshot, email) {
  const expected = normalizeEmail(email);
  const candidates = [snapshot.email, snapshot.userProfile?.email]
    .filter((value) => value !== undefined && value !== null);
  if (candidates.length === 0) throw new Error('SNAPSHOT_IDENTITY_MISMATCH');
  for (const candidate of candidates) assertEmailCandidateMatches(candidate, expected);
}

/** Throws when one stored email value is not a string matching the expected normalized email. */
function assertEmailCandidateMatches(candidate, expected) {
  if (typeof candidate !== 'string') throw new Error('SNAPSHOT_IDENTITY_MISMATCH');
  if (normalizeEmail(candidate) !== expected) throw new Error('SNAPSHOT_IDENTITY_MISMATCH');
}

/** Requires a top-level uid, and every other stored uid to equal it. */
function assertSnapshotUidsAgree(snapshot) {
  if (!isNonEmptyString(snapshot.uid)) throw new Error('SNAPSHOT_IDENTITY_MISMATCH');
  for (const uid of nestedSnapshotUids(snapshot)) assertUidMatchesSnapshot(uid, snapshot.uid);
}

/** True when the value is a string with at least one character. */
function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

/** Collects uid copies stored inside nested snapshot documents, when those documents carry one. */
function nestedSnapshotUids(snapshot) {
  return [
    isObject(snapshot.userEntitlement) ? snapshot.userEntitlement.uid : undefined,
    isObject(snapshot.userMetrics) ? snapshot.userMetrics.uid : undefined,
    isObject(snapshot.userProfile) ? snapshot.userProfile.uid : undefined,
    isObject(snapshot.userSettings) ? snapshot.userSettings.uid : undefined,
  ];
}

/** Throws when a nested uid copy is a non-empty string differing from the top-level uid. */
function assertUidMatchesSnapshot(uid, expectedUid) {
  if (!isNonEmptyString(uid)) return;
  if (uid !== expectedUid) throw new Error('SNAPSHOT_IDENTITY_MISMATCH');
}

/** Refuses a snapshot whose legacy uid already belongs to a different Clerk account. */
async function assertSnapshotLegacyUidAvailable(db, user, snapshot) {
  const legacyUid = typeof snapshot?.uid === 'string' ? snapshot.uid : null;
  if (!legacyUid) return;
  const owner = await db.prepare('SELECT clerk_id FROM users WHERE legacy_uid = ?').bind(legacyUid).first();
  if (owner && owner.clerk_id !== user.clerkId) throw new Error('LEGACY_UID_ALREADY_LINKED');
}

/** Inserts the Clerk user in `migrating` or `no_match` state. Returns changes 0 when a concurrent row won the insert. */
function insertMigratingUser(db, user, snapshot, now) {
  return db.prepare(`INSERT INTO users (clerk_id, email, legacy_uid, email_verified, display_name, beta_access,
    migration_status, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?)
    ON CONFLICT DO NOTHING`)
    .bind(user.clerkId, normalizeEmail(user.email), snapshot?.uid || null, user.displayName, snapshot?.userProfile?.betaAccess === true ? 1 : 0,
      snapshot ? 'migrating' : 'no_match', now, now).run();
}

/** Updates migration status and claims the legacy uid, mapping a unique conflict to LEGACY_UID_ALREADY_LINKED. */
async function updateMigratingUser(db, user, snapshot, now) {
  try {
    await db.prepare(`UPDATE users SET migration_status = ?, legacy_uid = COALESCE(legacy_uid, ?),
      beta_access = CASE WHEN ? = 1 THEN 1 ELSE beta_access END, updated_at = ? WHERE clerk_id = ?`)
      .bind(...migrationUserUpdateParams(user, snapshot, now)).run();
  } catch (error) {
    if (isLegacyUidUniqueViolation(error)) throw new Error('LEGACY_UID_ALREADY_LINKED');
    throw error;
  }
}

/** Builds the bind values for the migrating-user update from the Clerk user and snapshot. */
function migrationUserUpdateParams(user, snapshot, now) {
  return [snapshot ? 'migrating' : 'no_match', snapshot?.uid || null,
    snapshot?.userProfile?.betaAccess === true ? 1 : 0, now, user.clerkId];
}

/**
 * True when an error is the `users.legacy_uid` unique constraint: either the
 * message names that column, or the specific unique-violation code is present
 * with no other column named. The generic constraint code alone is not enough
 * evidence, since CHECK and NOT NULL failures share it.
 */
function isLegacyUidUniqueViolation(error) {
  const message = String(error?.message || '');
  if (/UNIQUE constraint failed:\s*users\.legacy_uid\b/i.test(message)) return true;
  const code = error?.code || error?.cause?.code;
  if (code !== 'SQLITE_CONSTRAINT_UNIQUE') return false;
  return !/UNIQUE constraint failed:/i.test(message);
}

/** Inserts the migrating user, or updates the row a concurrent insert created. */
async function insertOrUpdateMigratingUser(db, user, snapshot, now) {
  const result = await insertMigratingUser(db, user, snapshot, now);
  if (result.meta.changes) return;
  const racedUser = await findClerkUser(db, user.clerkId);
  if (!racedUser) {
    await assertSnapshotLegacyUidAvailable(db, user, snapshot);
    await assertEmailAvailable(db, user);
    throw new Error('SNAPSHOT_MIGRATION_CONFLICT');
  }
  assertSnapshotLegacyUidMatchesExisting(racedUser, snapshot);
  await updateMigratingUser(db, user, snapshot, now);
}

/** Refreshes email and display name when the Clerk profile changed since the stored row. */
async function refreshClerkProfileIfNeeded(env, existing, user) {
  if (needsClerkProfileUpdate(existing, user)) await updateClerkProfile(env.DB, user);
}

/** True when the stored email or display name differs from the Clerk profile. */
function needsClerkProfileUpdate(existing, user) {
  if (!existing) return false;
  const emailChanged = normalizeEmail(existing.email) !== normalizeEmail(user.email);
  const displayNameChanged = (existing.display_name || '') !== (user.displayName || '');
  return emailChanged || displayNameChanged;
}

/** Refreshes a pending migrated entitlement, then returns the user row. */
async function finishCompletedUser(env, user, refreshMigratedStripeEntitlement) {
  await refreshStripeEntitlementBestEffort(env, user.clerkId, refreshMigratedStripeEntitlement);
  return findClerkUser(env.DB, user.clerkId);
}

/** Runs the Stripe refresh, logging failures so sign-in never fails on them. */
async function refreshStripeEntitlementBestEffort(env, userId, refreshMigratedStripeEntitlement) {
  try {
    await refreshMigratedStripeEntitlement(env, userId);
  } catch (error) {
    console.error('[beta-worker] migrated Stripe entitlement refresh failed', error instanceof Error ? error.message : 'refresh failed');
  }
}

/** True when a no_match user still has no snapshot to import. */
function canSkipSnapshotMigration(existing, snapshot) {
  return existing && !snapshot && existing.migration_status === 'no_match';
}

/** Refuses a snapshot whose uid differs from the legacy uid already linked to this Clerk account. */
function assertSnapshotLegacyUidMatchesExisting(existing, snapshot) {
  const existingUid = typeof existing?.legacy_uid === 'string' ? existing.legacy_uid : null;
  const snapshotUid = typeof snapshot?.uid === 'string' ? snapshot.uid : null;
  if (!existingUid) return;
  if (!snapshotUid) return;
  if (existingUid !== snapshotUid) throw new Error('LEGACY_UID_ALREADY_LINKED');
}

/** Marks the user migrating and applies the snapshot for this sign-in. */
async function migrateClerkUserSnapshot(env, user, existing, snapshot) {
  const now = new Date().toISOString();
  if (existing) await updateMigratingUser(env.DB, user, snapshot, now);
  else await insertOrUpdateMigratingUser(env.DB, user, snapshot, now);
  await applySnapshotMigration(user, env, snapshot, now);
}

/** Builds the first-login user ensurer, optionally refreshing migrated Stripe entitlements. */
export const createUserEnsurer = (refreshMigratedStripeEntitlement) => async (user, env) => {
  const existing = await findClerkUser(env.DB, user.clerkId);
  await assertEmailAvailable(env.DB, user);
  if (existing?.migration_status === 'complete') {
    await refreshClerkProfileIfNeeded(env, existing, user);
    return finishCompletedUser(env, user, refreshMigratedStripeEntitlement);
  }

  // Identity checks run before any profile write, so a refusal truly imports nothing.
  const snapshot = await readImportableSnapshot(env, user.email);
  await assertSnapshotLegacyUidAvailable(env.DB, user, snapshot);
  assertSnapshotLegacyUidMatchesExisting(existing, snapshot);
  await refreshClerkProfileIfNeeded(env, existing, user);
  if (canSkipSnapshotMigration(existing, snapshot)) return findClerkUser(env.DB, user.clerkId);
  await migrateClerkUserSnapshot(env, user, existing, snapshot);
  await refreshStripeEntitlementBestEffort(env, user.clerkId, refreshMigratedStripeEntitlement);
  return findClerkUser(env.DB, user.clerkId);
}


export { emailSnapshotKey };
