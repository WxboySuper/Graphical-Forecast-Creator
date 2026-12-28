import { createHmac, generateKeyPairSync, sign } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';
import worker, { __test, STRIPE_PROCESSING_CLAIM_WINDOW_MS } from '../beta-clerk-d1-worker.mjs';
import {
  buildSnapshotManifest, generateSyntheticPeople, simulateExporterExport, emailHash, normalizeEmail, buildProbeProduct,
} from './synthetic-users.mjs';
import {
  actualChecksums, droppedEntitlementFields, expectedChecksums,
} from './expected-state.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ORIGIN = 'https://beta.gfcweather.com';
const STRIPE_WEBHOOK_SECRET = 'whsec_rehearsal_test_secret';
const STRIPE_SECRET_KEY = 'sk_test_rehearsal';
/** Must stay beyond the Worker's processing-claim window. */
export const STALE_PROCESSING_CLAIM_AGE_MS = STRIPE_PROCESSING_CLAIM_WINDOW_MS + 60 * 1000;
const TRIGGER_START = /^\s*create\s+(?:temp\s+|temporary\s+)?trigger\b/i;

function skipLineComment(sql, dashIndex) {
  const newline = sql.indexOf('\n', dashIndex + 2);
  return newline === -1 ? sql.length : newline;
}

function skipBlockComment(sql, startIndex) {
  const end = sql.indexOf('*/', startIndex + 2);
  return end === -1 ? sql.length : end + 1;
}

/**
 * Splits a migration file into single statements for D1 prepare(). The
 * Miniflare D1 exec() helper only accepts one statement per line, so it
 * cannot apply these files directly. Semicolons inside quoted strings,
 * comments, and CREATE TRIGGER bodies are ignored; trigger bodies keep
 * BEGIN/CASE/END depth so nested blocks are not split early.
 */
export function splitSqlStatements(sql) {
  const statements = [];
  let current = '';
  let quote = '';
  let triggerDepth = 0;
  let triggerStatement = false;
  let bracketIdentifier = false;
  const flush = () => {
    const statement = current.trim();
    if (statement) statements.push(statement);
    current = '';
    triggerDepth = 0;
    triggerStatement = false;
  };
  for (let i = 0; i < sql.length; i += 1) {
    const char = sql[i];
    const next = sql[i + 1];
    if (quote) {
      current += char;
      if (char === quote) {
        if (next === quote) { current += next; i += 1; } else quote = '';
      }
      continue;
    }
    if (bracketIdentifier) {
      current += char;
      if (char === ']') bracketIdentifier = false;
      continue;
    }
    if (char === '-' && next === '-') {
      i = skipLineComment(sql, i);
      current += ' ';
      continue;
    }
    if (char === '/' && next === '*') {
      i = skipBlockComment(sql, i);
      current += ' ';
      continue;
    }
    if (char === '[') { bracketIdentifier = true; current += char; continue; }
    if (char === "'" || char === '"' || char === '`') {
      quote = char;
      current += char;
      continue;
    }
    if (/[A-Za-z_]/.test(char)) {
      let end = i + 1;
      while (end < sql.length && /[A-Za-z0-9_]/.test(sql[end])) end += 1;
      const word = sql.slice(i, end);
      const upper = word.toUpperCase();
      current += word;
      if (!triggerStatement && TRIGGER_START.test(current)) triggerStatement = true;
      if (triggerStatement) {
        if (upper === 'BEGIN' || upper === 'CASE') triggerDepth += 1;
        else if (upper === 'END' && triggerDepth > 0) triggerDepth -= 1;
      }
      i = end - 1;
      continue;
    }
    if (char === ';' && !(triggerStatement && triggerDepth > 0)) {
      flush();
      continue;
    }
    current += char;
  }
  flush();
  return statements;
}

export async function applyMigrations(db) {
  const migrationsDir = path.join(HERE, '..', 'migrations');
  const files = (await readdir(migrationsDir)).filter((name) => name.endsWith('.sql')).sort();
  for (const file of files) {
    const sql = await readFile(path.join(migrationsDir, file), 'utf8');
    for (const statement of splitSqlStatements(sql)) {
      await db.prepare(statement).run();
    }
  }
  return files;
}

export async function createLocalD1() {
  const mf = new Miniflare({
    modules: true,
    script: 'export default { fetch() { return new Response("rehearsal"); } }',
    d1Databases: ['DB'],
  });
  try {
    const db = await mf.getD1Database('DB');
    const migrationFiles = await applyMigrations(db);
    return { mf, db, migrationFiles };
  } catch (error) {
    await mf.dispose().catch(() => null);
    throw error;
  }
}

export function createRehearsalKeys() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { privateKey, jwtKey: publicKey.export({ type: 'spki', format: 'pem' }).toString() };
}

export function createRehearsalToken(clerkId, privateKey, sessionId = `sess-${clerkId}`) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const content = `${encode({ alg: 'RS256', typ: 'JWT', cat: 'cl_B7d4PD111AAA' })}.${encode({
    iss: 'https://test.clerk.accounts.dev', sub: clerkId, sid: sessionId,
    iat: now, nbf: now - 1, exp: now + 600, azp: ORIGIN,
  })}`;
  return `${content}.${sign('RSA-SHA256', Buffer.from(content), privateKey).toString('base64url')}`;
}

function syntheticSubscription(intent) {
  return {
    id: intent.subscriptionId,
    customer: intent.customerId,
    status: intent.status,
    cancel_at_period_end: intent.cancelAtPeriodEnd,
    current_period_end: intent.currentPeriodEndSeconds,
    items: { data: [{ price: { recurring: { interval: intent.interval } } }] },
    metadata: {},
  };
}

/**
 * Replaces global fetch for the duration of a rehearsal. Clerk profile
 * lookups and Stripe subscription reads return synthetic answers from the
 * generated people. Anything else throws, so the rehearsal can never reach
 * a real API or credential by accident.
 */
export function installExternalStubs(people, { deletedClerkIds = new Set() } = {}) {
  const originalFetch = globalThis.fetch;
  const stats = { clerkLookups: 0, stripeLookups: 0 };
  // Lookups run against the live people array on every call. The rehearsal
  // passes a fixed array, while the focused test registers people after the
  // stub is installed in its shared setup.
  const byClerkId = (clerkId) => people.find((person) => person.clerkId === clerkId);
  const intentBySubscriptionId = (subscriptionId) => people
    .find((person) => person.stripeIntent?.subscriptionId === subscriptionId)?.stripeIntent;
  const intentByCustomerId = (customerId) => people
    .find((person) => person.stripeIntent?.customerId === customerId)?.stripeIntent;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.startsWith('https://api.clerk.com/v1/users/')) {
      stats.clerkLookups += 1;
      const clerkId = decodeURIComponent(url.slice('https://api.clerk.com/v1/users/'.length).split('?')[0]);
      const person = byClerkId(clerkId);
      if (!person || deletedClerkIds.has(clerkId)) {
        return Response.json({ errors: [{ code: 'not_found', message: 'synthetic user not found' }] }, { status: 404 });
      }
      return Response.json({
        id: clerkId,
        first_name: person.firstName,
        last_name: person.lastName,
        primary_email_address_id: 'email_synth_primary',
        email_addresses: [{
          id: 'email_synth_primary',
          email_address: person.clerkEmail,
          verification: { status: 'verified' },
        }],
      });
    }
    if (url.startsWith('https://api.stripe.com/v1/subscriptions')) {
      stats.stripeLookups += 1;
      const parsed = new URL(url);
      const pathMatch = parsed.pathname.match(/^\/v1\/subscriptions\/([^/]+)$/);
      const byCustomer = parsed.pathname === '/v1/subscriptions' && parsed.searchParams.has('customer');
      const key = byCustomer ? parsed.searchParams.get('customer') || '' : pathMatch ? decodeURIComponent(pathMatch[1]) : '';
      if (!key) throw new Error(`Rehearsal stub could not classify Stripe subscriptions URL: ${url}`);
      const intent = byCustomer ? intentByCustomerId(key) : intentBySubscriptionId(key);
      if (!intent || intent.status === 'missing') {
        return Response.json(
          { error: { message: 'No such subscription (synthetic rehearsal stub)', code: 'resource_missing' } },
          { status: 404 },
        );
      }
      if (byCustomer) return Response.json({ data: [syntheticSubscription(intent)] });
      return Response.json(syntheticSubscription(intent));
    }
    throw new Error(`Rehearsal stub refused an unexpected external fetch: ${url} ${(init?.method || 'GET')}`);
  };
  const restore = () => { globalThis.fetch = originalFetch; };
  restore.stats = stats;
  return restore;
}

export function createRehearsalEnv({ db, snapshotsByHash, jwtKey, manifest }) {
  const readManifest = () => {
    if (manifest === null) return null;
    if (manifest !== undefined) return manifest;
    return buildSnapshotManifest(snapshotsByHash);
  };
  return {
    DB: db,
    PUBLIC_ORIGIN: ORIGIN,
    CLERK_AUTHORIZED_PARTIES: ORIGIN,
    // Matches wrangler.beta.clerk-d1.jsonc, which serves hosted custom products.
    CUSTOM_PRODUCTS_HOSTED_ENABLED: 'true',
    CLERK_JWT_KEY: jwtKey,
    CLERK_SECRET_KEY: 'sk_test_rehearsal_clerk',
    STRIPE_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET,
    FIRESTORE_SNAPSHOT: {
      get: async (key) => {
        if (key === 'manifest.json') {
          const value = readManifest();
          return value ? { json: async () => value } : null;
        }
        const hash = key.replace(/^by-email\//, '').replace(/\.json$/, '');
        const snapshot = snapshotsByHash.get(hash);
        return snapshot ? { json: async () => snapshot } : null;
      },
    },
    ASSETS: { fetch: async () => new Response('assets', { status: 404 }) },
  };
}

export function signStripePayload(rawBody, secret = STRIPE_WEBHOOK_SECRET, timestampSeconds = Math.floor(Date.now() / 1000)) {
  const signature = createHmac('sha256', secret)
    .update(`${timestampSeconds}.${rawBody}`)
    .digest('hex');
  return `t=${timestampSeconds},v1=${signature}`;
}

const ROW_QUERY_ORDER = Object.freeze({
  users: ['clerk_id'], user_settings: ['user_id'], user_entitlements: ['user_id'], user_metrics: ['user_id'],
  cloud_cycles: ['user_id, id'], workflow_awareness: ['user_id, cycle_id'], custom_products: ['user_id, slot_id'],
  billing_cleanup_queue: ['stripe_customer_id'],
});

export async function readAllRows(db, table, orderBy) {
  if (!Object.hasOwn(ROW_QUERY_ORDER, table) || !ROW_QUERY_ORDER[table].includes(orderBy)) {
    throw new Error(`Unsupported rehearsal row query: ${table} ORDER BY ${orderBy}`);
  }
  const rows = [];
  let offset = 0;
  while (true) {
    const page = await db.prepare(`SELECT * FROM ${table} ORDER BY ${orderBy} LIMIT 1000 OFFSET ?`).bind(offset).all();
    const results = page.results || [];
    rows.push(...results);
    if (results.length < 1000) break;
    offset += results.length;
  }
  return rows;
}

export async function readAllTables(db) {
  const [users, settings, entitlements, metrics, cloudCycles, workflowAwareness, customProducts,
    billingCleanupQueue] = await Promise.all([
    readAllRows(db, 'users', 'clerk_id'),
    readAllRows(db, 'user_settings', 'user_id'),
    readAllRows(db, 'user_entitlements', 'user_id'),
    readAllRows(db, 'user_metrics', 'user_id'),
    readAllRows(db, 'cloud_cycles', 'user_id, id'),
    readAllRows(db, 'workflow_awareness', 'user_id, cycle_id'),
    readAllRows(db, 'custom_products', 'user_id, slot_id'),
    readAllRows(db, 'billing_cleanup_queue', 'stripe_customer_id'),
  ]);
  const toMap = (rows, key) => new Map(rows.map((row) => [row[key], row]));
  return {
    users: toMap(users, 'clerk_id'),
    settings: toMap(settings, 'user_id'),
    entitlements: toMap(entitlements, 'user_id'),
    metrics: toMap(metrics, 'user_id'),
    cloudCycles: new Map(cloudCycles.map((row) => [`${row.user_id}:${row.id}`, row])),
    workflowAwareness: new Map(workflowAwareness.map((row) => [`${row.user_id}:${row.cycle_id}`, row])),
    customProducts: new Map(customProducts.map((row) => [`${row.user_id}:${row.slot_id}`, row])),
    billingCleanupQueue: toMap(billingCleanupQueue, 'stripe_customer_id'),
  };
}

function childCounts(rows, clerkId) {
  const count = (map) => [...map.values()].filter((row) => row.user_id === clerkId).length;
  return {
    settings: rows.settings.has(clerkId) ? 1 : 0,
    entitlements: rows.entitlements.has(clerkId) ? 1 : 0,
    metrics: rows.metrics.has(clerkId) ? 1 : 0,
    cycles: count(rows.cloudCycles),
    workflow: count(rows.workflowAwareness),
    products: count(rows.customProducts),
  };
}

export function verifyPerson(person, rows, { snapshotsByHash, checkEntitlement = true } = {}) {
  const mismatches = [];
  const clerkId = person.clerkId;
  const userRow = rows.users.get(clerkId);
  const counts = childCounts(rows, clerkId);
  const noChildren = Object.values(counts).every((value) => value === 0);

  if (person.afterMigration === 'delete-account') {
    if (userRow) mismatches.push('user row still present after account deletion');
    if (!noChildren) mismatches.push(`child rows remain after deletion: ${JSON.stringify(counts)}`);
    if (person.stripeIntent && !rows.billingCleanupQueue.has(person.stripeIntent.customerId)) {
      mismatches.push('billing cleanup queue entry missing for the deleted Stripe customer');
    }
    return { outcome: userRow || !noChildren ? 'deleted-account-residue' : 'deleted-after-migration-verified', mismatches };
  }

  if (!person.signIn && !person.signInHold) {
    if (userRow) mismatches.push('row exists for a person who never signed in');
    return { outcome: 'never-signed-in', mismatches };
  }

  if (person.exportStatus === 'duplicate-email') {
    if (person.httpStatus !== 409) mismatches.push(`expected HTTP 409 for the duplicate email sign-in, got ${person.httpStatus}`);
    if (userRow) mismatches.push('second duplicate-email account unexpectedly has a D1 user row');
    return { outcome: 'rejected-duplicate-email', mismatches };
  }

  const snapshot = snapshotsByHash.get(emailHash(person.clerkEmail)) ?? null;

  if (!snapshot) {
    if (person.httpStatus !== 200) mismatches.push(`expected HTTP 200 for a no-snapshot sign-in, got ${person.httpStatus}`);
    if (!userRow) mismatches.push('no D1 user row for a no-snapshot sign-in');
    else if (userRow.migration_status !== 'no_match') mismatches.push(`expected migration_status no_match, got ${userRow.migration_status}`);
    if (!noChildren) mismatches.push(`unexpected child rows for a no-snapshot sign-in: ${JSON.stringify(counts)}`);
    return { outcome: 'no-match', mismatches };
  }

  if (!snapshotMatchesClerkAccount(person, snapshot)) {
    if (person.httpStatus !== 409) mismatches.push(`expected HTTP 409 for snapshot identity mismatch, got ${person.httpStatus}`);
    if (!/does not match your sign-in/.test(person.httpBody?.error || '')) {
      mismatches.push(`expected identity mismatch error, got ${JSON.stringify(person.httpBody)}`);
    }
    if (userRow) mismatches.push('snapshot identity refusal unexpectedly created a D1 user row');
    if (!noChildren) mismatches.push(`snapshot identity refusal left child rows behind: ${JSON.stringify(counts)}`);
    return { outcome: 'rejected-snapshot-identity', mismatches };
  }

  if (person.rejectReason) {
    if (person.httpStatus !== 409) mismatches.push(`expected HTTP 409 for ${person.rejectReason}, got ${person.httpStatus}`);
    if (!userRow) mismatches.push('no D1 user row for a rejected migration');
    else if (userRow.migration_status !== 'failed') mismatches.push(`expected migration_status failed, got ${userRow.migration_status}`);
    if (!noChildren) mismatches.push(`rejected migration left child rows behind: ${JSON.stringify(counts)}`);
    return { outcome: 'rejected-migration', mismatches };
  }

  if (person.httpStatus !== 200) mismatches.push(`expected HTTP 200 migration, got ${person.httpStatus}`);
  if (!userRow) {
    mismatches.push('no D1 user row after migration');
    return { outcome: 'missing-after-migration', mismatches };
  }
  if (userRow.migration_status !== 'complete') mismatches.push(`expected migration_status complete, got ${userRow.migration_status}`);
  if (userRow.legacy_uid !== snapshot.uid) mismatches.push(`legacy_uid ${userRow.legacy_uid} does not match snapshot uid ${snapshot.uid}`);
  if (userRow.email !== normalizeEmail(person.clerkEmail)) {
    mismatches.push(`email ${userRow.email} does not match normalized Clerk email ${normalizeEmail(person.clerkEmail)}`);
  }
  if (userRow.email_verified !== 1) mismatches.push(`expected email_verified 1, got ${userRow.email_verified}`);
  const expectedBetaAccess = person.betaAccess === true ? 1 : 0;
  if (userRow.beta_access !== expectedBetaAccess) {
    mismatches.push(`expected beta_access ${expectedBetaAccess}, got ${userRow.beta_access}`);
  }

  const expected = expectedChecksums(person, snapshot);
  const actual = actualChecksums(rows, clerkId);
  for (const label of actual.parseErrors) mismatches.push(`stored JSON is corrupt in ${label}`);
  for (const key of ['settingsHash', 'metricsHash', 'cyclesHash', 'workflowHash', 'productsHash']) {
    if (expected[key] !== actual[key]) mismatches.push(`${key} mismatch (expected ${expected[key]}, got ${actual[key]})`);
  }
  if (checkEntitlement && expected.entitlementHash !== actual.entitlementHash) {
    mismatches.push(`entitlementHash mismatch (expected ${expected.entitlementHash}, got ${actual.entitlementHash})`);
  }
  for (const key of ['cycles', 'workflow', 'products']) {
    if (expected.counts[key] !== actual.counts[key]) {
      mismatches.push(`${key} count mismatch (expected ${expected.counts[key]}, got ${actual.counts[key]})`);
    }
  }
  return { outcome: 'migrated-exact', mismatches, expected, actual };
}

function snapshotMatchesClerkAccount(person, snapshot) {
  if (snapshot.uid !== person.legacyUid) return false;
  const expectedEmail = normalizeEmail(person.clerkEmail);
  const storedEmails = [snapshot.email, snapshot.userProfile?.email]
    .filter((value) => value !== undefined && value !== null);
  return storedEmails.length > 0
    && storedEmails.every((value) => typeof value === 'string' && normalizeEmail(value) === expectedEmail);
}

export async function callBootstrap(env, person, privateKey) {
  const response = await worker.fetch(new Request(`${ORIGIN}/api/me/bootstrap`, {
    headers: { Authorization: `Bearer ${createRehearsalToken(person.clerkId, privateKey)}` },
  }), env);
  const body = await response.json().catch(() => null);
  person.httpStatus = response.status;
  person.httpBody = body;
  return response;
}

export async function postStripeEvent(env, event, { secret = STRIPE_WEBHOOK_SECRET, timestamp } = {}) {
  const raw = JSON.stringify(event);
  return worker.fetch(new Request(`${ORIGIN}/api/billing/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Stripe-Signature': signStripePayload(raw, secret, timestamp) },
    body: raw,
  }), env);
}

export async function entitlementFor(db, clerkId) {
  const row = await db.prepare('SELECT data_json FROM user_entitlements WHERE user_id = ?').bind(clerkId).first();
  return row ? JSON.parse(row.data_json) : null;
}

function subscriptionObject(person, { status = 'active', metadata } = {}) {
  return {
    id: person.stripeIntent.subscriptionId,
    customer: person.stripeIntent.customerId,
    status,
    cancel_at_period_end: false,
    current_period_end: person.stripeIntent.currentPeriodEndSeconds,
    items: { data: [{ price: { recurring: { interval: person.stripeIntent.interval } } }] },
    metadata: metadata ?? { clerkId: person.clerkId, legacyUid: person.legacyUid },
  };
}

async function runWebhookPhase({ db, env, people, privateKey, stubStats }) {
  const results = [];
  const record = (name, pass, detail) => results.push({ name, pass, detail });
  const byCohort = (cohort) => {
    const person = people.find((entry) => entry.cohort === cohort);
    if (!person) throw new Error(`Missing synthetic cohort: ${cohort}`);
    return person;
  };
  const nthOfCohort = (cohort, index) => {
    const person = people.filter((entry) => entry.cohort === cohort)[index];
    if (!person) throw new Error(`Missing synthetic cohort member: ${cohort}[${index}]`);
    return person;
  };

  // Arriving before the user has migrated, with Clerk metadata.
  const beforeClerk = byCohort('webhook-before-migration-clerk-metadata');
  const beforeClerkEvent = {
    id: 'evt_before_clerk_1',
    type: 'customer.subscription.updated',
    created: 2_000_000_100,
    data: { object: subscriptionObject(beforeClerk, { status: 'active' }) },
  };
  let response = await postStripeEvent(env, beforeClerkEvent);
  record('webhook before migration (Clerk metadata) is refused with 503 for Stripe retry', response.status === 503, `status ${response.status}`);
  response = await postStripeEvent(env, beforeClerkEvent);
  const immediateRetryBody = await response.clone().json().catch(() => null);
  record('immediate redelivery of the refused event is held by the processing claim', response.status === 503 && immediateRetryBody?.received === false, `status ${response.status}, body ${JSON.stringify(immediateRetryBody)}`);
  await callBootstrap(env, beforeClerk, privateKey);
  record('held subject migrates on first sign-in', beforeClerk.httpStatus === 200, `bootstrap status ${beforeClerk.httpStatus}`);
  await db.prepare('UPDATE stripe_events SET processed_at = ? WHERE event_id = ?')
    .bind(new Date(Date.now() - STALE_PROCESSING_CLAIM_AGE_MS).toISOString(), beforeClerkEvent.id).run();
  response = await postStripeEvent(env, beforeClerkEvent);
  const afterReplay = await entitlementFor(db, beforeClerk.clerkId);
  record('redelivery after the claim ages out applies the entitlement', response.status === 200 && afterReplay?.premiumActive === true, `status ${response.status}, premiumActive ${afterReplay?.premiumActive}`);
  record('webhook-applied entitlement clears the snapshot pendingStripeSync flag', afterReplay?.pendingStripeSync === false, `pendingStripeSync ${afterReplay?.pendingStripeSync}; the webhook carries authoritative Stripe state`);
  const lookupsBeforeNextSignIn = stubStats.stripeLookups;
  await callBootstrap(env, beforeClerk, privateKey);
  const afterNextSignIn = await entitlementFor(db, beforeClerk.clerkId);
  record('next sign-in after a webhook does not re-verify Stripe and keeps the webhook result',
    beforeClerk.httpStatus === 200 && stubStats.stripeLookups === lookupsBeforeNextSignIn
      && afterNextSignIn?.premiumActive === true && afterNextSignIn?.pendingStripeSync === false
      && afterNextSignIn?.lastStripeEventId === beforeClerkEvent.id,
    `status ${beforeClerk.httpStatus}, Stripe lookups ${stubStats.stripeLookups - lookupsBeforeNextSignIn}, premiumActive ${afterNextSignIn?.premiumActive}, pendingStripeSync ${afterNextSignIn?.pendingStripeSync}, last event ${afterNextSignIn?.lastStripeEventId}`);

  // Arriving before the user has migrated, legacy metadata only.
  const beforeLegacy = byCohort('webhook-before-migration-legacy-metadata');
  const beforeLegacyEvent = {
    id: 'evt_before_legacy_1',
    type: 'customer.subscription.updated',
    created: 2_000_000_200,
    data: { object: subscriptionObject(beforeLegacy, { status: 'active', metadata: { legacyUid: beforeLegacy.legacyUid } }) },
  };
  response = await postStripeEvent(env, beforeLegacyEvent);
  record('webhook before migration (legacy metadata only) is refused with 503', response.status === 503, `status ${response.status}`);
  await callBootstrap(env, beforeLegacy, privateKey);
  await db.prepare('UPDATE stripe_events SET processed_at = ? WHERE event_id = ?')
    .bind(new Date(Date.now() - STALE_PROCESSING_CLAIM_AGE_MS).toISOString(), beforeLegacyEvent.id).run();
  response = await postStripeEvent(env, beforeLegacyEvent);
  const legacyReplay = await entitlementFor(db, beforeLegacy.clerkId);
  record('legacy-metadata redelivery resolves the owner by legacy_uid after migration', response.status === 200 && legacyReplay?.premiumActive === true, `status ${response.status}, premiumActive ${legacyReplay?.premiumActive}`);

  // Checkout completion fetches the subscription from Stripe.
  const checkoutPerson = byCohort('webhook-checkout-subject');
  const checkoutEvent = {
    id: 'evt_checkout_1',
    type: 'checkout.session.completed',
    created: 2_000_000_300,
    data: {
      object: {
        id: 'cs_synth_checkout',
        subscription: checkoutPerson.stripeIntent.subscriptionId,
        customer: checkoutPerson.stripeIntent.customerId,
        client_reference_id: checkoutPerson.clerkId,
        metadata: { clerkId: checkoutPerson.clerkId, legacyUid: checkoutPerson.legacyUid },
      },
    },
  };
  response = await postStripeEvent(env, checkoutEvent);
  const checkoutEntitlement = await entitlementFor(db, checkoutPerson.clerkId);
  record('checkout.session.completed grants premium from the fetched subscription', response.status === 200 && checkoutEntitlement?.premiumActive === true, `status ${response.status}, premiumActive ${checkoutEntitlement?.premiumActive}`);
  response = await postStripeEvent(env, checkoutEvent);
  const duplicateBody = await response.clone().json().catch(() => null);
  const upgradeMetrics = await db.prepare("SELECT COUNT(*) AS c FROM product_metric_events WHERE event_id = 'stripe:evt_checkout_1:upgrade'").first();
  record('duplicate checkout delivery is acknowledged without a second upgrade metric', response.status === 200 && duplicateBody?.duplicate === true && upgradeMetrics.c === 1, `status ${response.status}, body ${JSON.stringify(duplicateBody)}, upgrade metric rows ${upgradeMetrics.c}`);

  // Unknown customers.
  const unknownNoMetadata = {
    id: 'evt_unknown_no_metadata',
    type: 'customer.subscription.updated',
    created: 2_000_000_400,
    data: { object: { id: 'sub_unknown', customer: 'cus_unknown', status: 'active', metadata: {} } },
  };
  response = await postStripeEvent(env, unknownNoMetadata);
  const unknownBody = await response.clone().json().catch(() => null);
  const unknownClaim = await db.prepare('SELECT status FROM stripe_events WHERE event_id = ?').bind(unknownNoMetadata.id).first();
  record('unknown customer with no account metadata is refused with 503 for Stripe retry and not marked completed', response.status === 503 && unknownBody?.received === false && unknownClaim?.status !== 'completed', `status ${response.status}, body ${JSON.stringify(unknownBody)}, claim ${unknownClaim?.status}`);

  const unknownLegacy = {
    id: 'evt_unknown_legacy',
    type: 'customer.subscription.updated',
    created: 2_000_000_500,
    data: { object: { id: 'sub_ghost', customer: 'cus_ghost', status: 'active', metadata: { legacyUid: 'legacy_ghost' } } },
  };
  response = await postStripeEvent(env, unknownLegacy);
  record('unknown legacy uid is refused with 503 so Stripe retries', response.status === 503, `status ${response.status}`);

  const deletedPerson = byCohort('deleted-after-migration');
  const deletedEvent = {
    id: 'evt_after_account_deleted',
    type: 'customer.subscription.updated',
    created: 2_000_000_600,
    data: { object: subscriptionObject(deletedPerson, { status: 'active' }) },
  };
  response = await postStripeEvent(env, deletedEvent);
  const deletedBody = await response.clone().json().catch(() => null);
  record('event for a deleted Clerk account is acknowledged as ignored', response.status === 200 && deletedBody?.ignored === 'deleted-account', `status ${response.status}, body ${JSON.stringify(deletedBody)}`);

  // Out of order delivery against a migrated premium user.
  const oooPerson = nthOfCohort('premium-pending-active', 0);
  const deletedNewer = {
    id: 'evt_ooo_deleted_newer',
    type: 'customer.subscription.deleted',
    created: 2_000_001_000,
    data: { object: subscriptionObject(oooPerson, { status: 'canceled' }) },
  };
  response = await postStripeEvent(env, deletedNewer);
  let entitlement = await entitlementFor(db, oooPerson.clerkId);
  record('newer subscription.deleted revokes premium', response.status === 200 && entitlement?.premiumActive === false && entitlement?.billingStatus === 'canceled', `status ${response.status}, premiumActive ${entitlement?.premiumActive}`);
  const activeOlder = {
    id: 'evt_ooo_active_older',
    type: 'customer.subscription.updated',
    created: 2_000_000_900,
    data: { object: subscriptionObject(oooPerson, { status: 'active' }) },
  };
  response = await postStripeEvent(env, activeOlder);
  entitlement = await entitlementFor(db, oooPerson.clerkId);
  record('older active event arriving after deletion does not resurrect premium', response.status === 200 && entitlement?.premiumActive === false && entitlement?.lastStripeEventId === deletedNewer.id, `status ${response.status}, premiumActive ${entitlement?.premiumActive}, last event ${entitlement?.lastStripeEventId}`);
  const activeEqual = {
    id: 'evt_ooo_active_equal',
    type: 'customer.subscription.updated',
    created: 2_000_001_000,
    data: { object: subscriptionObject(oooPerson, { status: 'active' }) },
  };
  response = await postStripeEvent(env, activeEqual);
  entitlement = await entitlementFor(db, oooPerson.clerkId);
  record('equal-timestamp active event loses the tie-break to subscription.deleted', response.status === 200 && entitlement?.premiumActive === false && entitlement?.lastStripeEventId === deletedNewer.id, `status ${response.status}, premiumActive ${entitlement?.premiumActive}, last event ${entitlement?.lastStripeEventId}`);

  // In-order downgrade to past_due.
  const downgradePerson = nthOfCohort('premium-pending-active', 1);
  const pastDue = {
    id: 'evt_downgrade_past_due',
    type: 'customer.subscription.updated',
    created: 2_000_002_000,
    data: { object: subscriptionObject(downgradePerson, { status: 'past_due' }) },
  };
  response = await postStripeEvent(env, pastDue);
  entitlement = await entitlementFor(db, downgradePerson.clerkId);
  record('in-order move to past_due revokes premium', response.status === 200 && entitlement?.premiumActive === false && entitlement?.billingStatus === 'past_due', `status ${response.status}, premiumActive ${entitlement?.premiumActive}, billingStatus ${entitlement?.billingStatus}`);

  // Signature failures.
  const signedEvent = {
    id: 'evt_bad_signature',
    type: 'customer.subscription.updated',
    created: 2_000_003_000,
    data: { object: subscriptionObject(downgradePerson, { status: 'active' }) },
  };
  response = await postStripeEvent(env, signedEvent, { secret: 'whsec_wrong_secret' });
  record('event signed with the wrong secret is rejected', response.status === 400, `status ${response.status}`);
  response = await postStripeEvent(env, signedEvent, { timestamp: Math.floor(Date.now() / 1000) - 3600 });
  record('correctly signed but stale event (over 300 seconds old) is rejected', response.status === 400, `status ${response.status}; a genuinely delayed Stripe redelivery is re-signed by Stripe, but a replayed capture is not`);

  // Checkout event for a live account whose Stripe API read fails.
  const liveCheckoutPerson = byCohort('standard-free');
  const ghostCheckout = {
    id: 'evt_checkout_stripe_read_fails',
    type: 'checkout.session.completed',
    created: 2_000_004_000,
    data: {
      object: {
        id: 'cs_synth_ghost',
        subscription: 'sub_synth_ghost_checkout',
        customer: 'cus_synth_ghost',
        client_reference_id: liveCheckoutPerson.clerkId,
        metadata: { clerkId: liveCheckoutPerson.clerkId, legacyUid: liveCheckoutPerson.legacyUid },
      },
    },
  };
  response = await postStripeEvent(env, ghostCheckout);
  const ghostClaim = await db.prepare('SELECT status FROM stripe_events WHERE event_id = ?').bind(ghostCheckout.id).first();
  record('checkout event with a failing Stripe subscription read surfaces 500 and deletes its claim row (immediate retry stays possible)', response.status === 500 && !ghostClaim, `status ${response.status}, claim row ${ghostClaim ? 'present' : 'deleted'}`);

  return results;
}

async function runQuotaProbes({ env, people, privateKey }) {
  const probes = [];
  const byCohort = (cohort) => {
    const person = people.find((entry) => entry.cohort === cohort);
    if (!person) throw new Error(`Missing synthetic cohort: ${cohort}`);
    return person;
  };
  const token = (person) => createRehearsalToken(person.clerkId, privateKey, `probe-${person.clerkId}`);
  // Cloud cycles are pinned to the documented 409 (#2537). Custom products and
  // workflow records still accept 200 until #1910 resolves them, so they keep
  // the wider allowance.
  const addProbe = (name, status, schemaExpectation, allowedStatuses = [200, 409]) => probes.push({
    name,
    status,
    allowedStatuses,
    pass: allowedStatuses.includes(status),
    documentedStatus: 409,
    documentedExpectation: 'docs/research/beta-clerk-auth-migration.md says additional creates stay blocked until the account is below quota (409)',
    schemaExpectation,
    divergentFromDocumented: status !== 409,
  });

  const cyclesPerson = byCohort('cycles-101');
  const probeCycle = {
    id: 'probe-new-cycle', userId: cyclesPerson.clerkId, label: 'Probe cycle', cycleDate: '2026-11-20',
    createdAt: '2026-11-20T00:00:00.000Z', updatedAt: '2026-11-20T00:00:00.000Z',
    forecastDays: 3, totalOutlooks: 0, totalFeatures: 0, isReadOnly: false, workspaceId: 'severe',
  };
  let response = await worker.fetch(new Request(`${ORIGIN}/api/cloud-cycles`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token(cyclesPerson)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: probeCycle.id, label: probeCycle.label, cycleDate: probeCycle.cycleDate, payloadJson: '{}', metadata: probeCycle }),
  }), env);
  addProbe(
    'create a new cloud cycle on an account with 101 migrated cycles (new-account limit is 100)',
    response.status,
    'migrated cycles count toward the new-write quota (#2537), so the create is refused (409) and the account stays at 101 cycles',
    [409],
  );

  const productsPerson = byCohort('products-20');
  response = await worker.fetch(new Request(`${ORIGIN}/api/custom-products`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token(productsPerson)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ product: buildProbeProduct({
      id: 'probe-product', userId: productsPerson.clerkId, label: 'Probe product', timestamp: '2026-11-20T00:00:00.000Z',
    }) }),
  }), env);
  addProbe(
    'create a new custom product on an account with 20 migrated products (new-account limit is 20)',
    response.status,
    'migration_import rows do not consume the new-write quota, so the create succeeds (200) in a legacy slot',
  );

  const workflowPerson = byCohort('workflow-200');
  response = await worker.fetch(new Request(`${ORIGIN}/api/workflow-awareness`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token(workflowPerson)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ record: { consentVersion: 1, schemaVersion: 1, metadata: {
      cycleId: 'probe-workflow-cycle', workflowId: 'probe-workflow', cycleDate: '2026-12-14', status: 'completed',
      outlookVersions: [], createdAt: '2026-12-14T00:00:00.000Z', updatedAt: '2026-12-14T00:00:00.000Z',
    } } }),
  }), env);
  addProbe(
    'create a new workflow record on an account with 200 migrated records (new-account limit is 200)',
    response.status,
    'migration_import rows do not consume the new-write quota, so the create succeeds (200)',
  );

  return probes;
}

export async function runRehearsal({ seed = 20261214, limit = 0 } = {}) {
  const startedAt = new Date().toISOString();
  const people = generateSyntheticPeople(seed);
  const snapshotsByHash = simulateExporterExport(people);
  const manifest = buildSnapshotManifest(snapshotsByHash);

  // Misfile one snapshot under another account's email hash, as an R2 upload
  // accident would leave it. The manifest still lists the hash that the
  // exporter wrote, so the Worker must reject the stored identity mismatch.
  const wrongKeyOwner = people.find((person) => person.cohort === 'wrong-key-snapshot-owner');
  const wrongKeyRecipient = people.find((person) => person.cohort === 'wrong-key-snapshot-recipient');
  snapshotsByHash.delete(emailHash(wrongKeyOwner.clerkEmail));
  snapshotsByHash.set(emailHash(wrongKeyRecipient.clerkEmail), wrongKeyOwner.snapshot);

  const signInPeople = people.filter((person) => person.signIn);
  const selected = new Set(people);
  if (limit > 0) {
    selected.clear();
    const stride = Math.max(1, Math.floor(signInPeople.length / limit));
    for (let i = 0; i < signInPeople.length; i += stride) selected.add(signInPeople[i]);
    for (const person of people) if (!person.signIn) selected.add(person);
    // A selected duplicate-email second account only makes sense after its
    // first account has claimed the shared email.
    for (const person of [...selected]) {
      if (person.exportStatus !== 'duplicate-email') continue;
      const first = people.find((entry) => entry.cohort === 'duplicate-email-first'
        && normalizeEmail(entry.clerkEmail) === normalizeEmail(person.clerkEmail));
      if (first) selected.add(first);
    }
  }

  let mf = null;
  let restoreFetch = () => null;
  try {
    const created = await createLocalD1();
    mf = created.mf;
    const db = created.db;
    const migrationFiles = created.migrationFiles;
    const { privateKey, jwtKey } = createRehearsalKeys();
    const env = createRehearsalEnv({ db, snapshotsByHash, jwtKey, manifest });
    const deletedClerkIds = new Set();
    restoreFetch = installExternalStubs(people, { deletedClerkIds });
    // Sign-ins run with limited concurrency. Each migration is still
    // sequential inside the Worker, but the Miniflare D1 facade from Node
    // costs tens of milliseconds per statement, so a strict loop over 500
    // people would spend most of its time waiting on round trips.
    // Duplicate-email second accounts are deferred to a sequential pass so
    // the first account always claims the shared email first.
    const deferred = people.filter((person) => person.signIn && selected.has(person)
      && person.exportStatus === 'duplicate-email');
    const queue = people.filter((person) => person.signIn && selected.has(person)
      && person.exportStatus !== 'duplicate-email');
    let cursor = 0;
    const workers = Array.from({ length: 8 }, async () => {
      while (cursor < queue.length) {
        const person = queue[cursor];
        cursor += 1;
        await callBootstrap(env, person, privateKey);
      }
    });
    await Promise.all(workers);
    for (const person of deferred) await callBootstrap(env, person, privateKey);

    // Concurrent sign-ins can expose contention on the local Miniflare D1
    // facade. Preserve the original failure, make a sequential retry only for
    // diagnosis, and fail the run through retriedPeople if any retry happens,
    // so a real 5xx regression cannot hide behind a successful second attempt.
    for (const person of people.filter((entry) => selected.has(entry) && entry.signIn && entry.httpStatus >= 500)) {
      person.initialHttpStatus = person.httpStatus;
      person.initialHttpError = person.httpBody?.error ?? null;
      person.bootstrapAttempts = (person.bootstrapAttempts ?? 1) + 1;
      await callBootstrap(env, person, privateKey);
      if (person.httpStatus >= 500) {
        person.bootstrapAttempts += 1;
        await callBootstrap(env, person, privateKey);
      }
    }

    for (const person of people.filter((entry) => entry.afterMigration === 'delete-account' && entry.httpStatus === 200)) {
      const deletion = await __test.handleClerkUserDeleted(person.clerkId, env);
      if (!deletion.ok) {
        throw new Error(`Clerk deletion cleanup failed for ${person.clerkId}: ${deletion.status} ${await deletion.text()}`);
      }
      deletedClerkIds.add(person.clerkId);
    }

    let rows = await readAllTables(db);
    const personResults = [];
    for (const person of people) {
      if (!selected.has(person)) {
        personResults.push({ index: person.index, cohort: person.cohort, outcome: 'skipped-limit', mismatches: [] });
        continue;
      }
      if (person.signInHold) {
        if (limit > 0) {
          personResults.push({ index: person.index, cohort: person.cohort, outcome: 'skipped-limit', mismatches: [] });
        }
        continue;
      }
      const result = verifyPerson(person, rows, { snapshotsByHash });
      personResults.push({
        index: person.index, cohort: person.cohort, outcome: result.outcome, mismatches: result.mismatches,
        httpStatus: person.httpStatus ?? null,
        httpError: person.httpBody?.error ?? null,
        initialHttpStatus: person.initialHttpStatus ?? null,
        initialHttpError: person.initialHttpError ?? null,
        bootstrapAttempts: person.bootstrapAttempts ?? (person.httpStatus ? 1 : 0),
      });
    }

    const quotaProbes = limit > 0 ? [] : await runQuotaProbes({ env, people, privateKey });
    const webhookResults = limit > 0 ? [] : await runWebhookPhase({
      db, env, people, privateKey, stubStats: restoreFetch.stats,
    });

    if (limit === 0) {
      rows = await readAllTables(db);
      for (const person of people.filter((entry) => entry.signInHold)) {
        const result = verifyPerson(
          person,
          rows,
          { snapshotsByHash, checkEntitlement: false },
        );
        personResults.push({
          index: person.index, cohort: person.cohort, outcome: result.outcome, mismatches: result.mismatches,
          httpStatus: person.httpStatus ?? null,
          httpError: person.httpBody?.error ?? null,
          bootstrapAttempts: person.bootstrapAttempts ?? (person.httpStatus ? 1 : 0),
          note: 'entitlement verified through the webhook replay assertions, not the snapshot checksum',
        });
      }
    }

    const byOutcome = {};
    for (const result of personResults) byOutcome[result.outcome] = (byOutcome[result.outcome] || 0) + 1;
    const unexpectedMismatches = personResults.flatMap((result) =>
      result.mismatches.map((mismatch) => ({ index: result.index, cohort: result.cohort, mismatch })));
    const webhookFailures = webhookResults.filter((result) => !result.pass);
    const quotaFailures = quotaProbes.filter((probe) => !probe.pass);

    const stranded = { users: 0, cycles: 0, workflow: 0, products: 0, bytes: 0 };
    for (const person of people) {
      const result = personResults.find((entry) => entry.index === person.index);
      if (!['never-signed-in', 'no-match', 'rejected-duplicate-email'].includes(result?.outcome)) continue;
      if (person.profileKind === 'clerk-only') continue;
      stranded.users += 1;
      stranded.cycles += person.raw?.cycles?.length ?? 0;
      stranded.workflow += person.raw?.workflowAwareness?.length ?? 0;
      stranded.products += person.raw?.customProducts?.length ?? 0;
      stranded.bytes += person.snapshotBytes ?? person.rawBytes ?? 0;
    }

    const droppedFields = {};
    for (const person of people) {
      const dropped = droppedEntitlementFields(person.snapshot);
      if (dropped.length) droppedFields[person.cohort] = dropped;
    }
    const retriedPeople = personResults.filter((result) => result.bootstrapAttempts > 1)
      .map((result) => ({
        index: result.index, cohort: result.cohort, attempts: result.bootstrapAttempts,
        initialHttpStatus: result.initialHttpStatus ?? null,
        initialHttpError: result.initialHttpError ?? null,
      }));

    const report = {
      seed,
      startedAt,
      finishedAt: new Date().toISOString(),
      migrationsApplied: migrationFiles,
      generatedPeople: people.length,
      snapshotsInR2Stub: snapshotsByHash.size,
      byOutcome,
      retriedPeople,
      unexpectedMismatches,
      webhookResults,
      webhookFailures: webhookFailures.map((result) => result.name),
      quotaProbes,
      quotaFailures: quotaFailures.map((probe) => probe.name),
      strandedLegacyData: stranded,
      droppedEntitlementFieldExamples: droppedFields,
      exportSummary: {
        included: people.filter((person) => person.exportStatus === 'included').length,
        accountFailures: people.filter((person) => person.exportStatus === 'account-failure')
          .map((person) => ({ cohort: person.cohort, reason: person.exportFailureReason })),
        duplicateEmailDropped: people.filter((person) => person.exportStatus === 'duplicate-email').length,
        missingEmailDropped: people.filter((person) => person.exportStatus === 'missing-email').length,
        noProfile: people.filter((person) => person.exportStatus === 'no-profile').length,
      },
      people: personResults,
    };
    return report;
  } finally {
    restoreFetch();
    if (mf) await mf.dispose();
  }
}

function parseIntegerArgument(value, flag, { minimum = Number.NEGATIVE_INFINITY } = {}) {
  if (value === undefined || !/^-?\d+$/.test(value)) {
    throw new Error(`${flag} requires an integer${minimum === 0 ? ' of 0 or more' : ''}.`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum) {
    throw new Error(`${flag} requires an integer${minimum === 0 ? ' of 0 or more' : ''}.`);
  }
  return parsed;
}

export function parseArgs(argv) {
  const options = { seed: 20261214, limit: 0, out: '' };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--seed') options.seed = parseIntegerArgument(argv[++i], '--seed');
    else if (argv[i] === '--limit') options.limit = parseIntegerArgument(argv[++i], '--limit', { minimum: 0 });
    else if (argv[i] === '--out') {
      const value = argv[++i];
      if (!value) throw new Error('--out requires a path.');
      options.out = value;
    } else throw new Error(`Unknown argument ${argv[i]}. Usage: node cloudflare/migration-rehearsal/rehearse.mjs [--seed N] [--limit N] [--out path]`);
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const report = await runRehearsal(options);
  const summary = {
    generatedPeople: report.generatedPeople,
    snapshotsInR2Stub: report.snapshotsInR2Stub,
    byOutcome: report.byOutcome,
    unexpectedMismatchCount: report.unexpectedMismatches.length,
    webhookFailures: report.webhookFailures,
    quotaProbes: report.quotaProbes.map((probe) => ({
      name: probe.name, status: probe.status, pass: probe.pass, divergentFromDocumented: probe.divergentFromDocumented,
    })),
    quotaFailures: report.quotaFailures,
    retriedPeople: report.retriedPeople,
    strandedLegacyData: report.strandedLegacyData,
    exportSummary: report.exportSummary,
  };
  console.log(JSON.stringify(summary, null, 2));
  if (options.out) await writeFile(options.out, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  if (report.unexpectedMismatches.length || report.webhookFailures.length
    || report.quotaFailures.length || report.retriedPeople.length) {
    console.error('Rehearsal found unexpected mismatches, retries, or failed checks. See the report for detail.');
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error?.stack || error);
    process.exitCode = 1;
  });
}
