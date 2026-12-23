import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import worker, { __test } from '../beta-clerk-d1-worker.mjs';
import {
  createLocalD1, createRehearsalKeys, createRehearsalToken, createRehearsalEnv,
  installExternalStubs, callBootstrap, postStripeEvent, entitlementFor, readAllRows, readAllTables,
  verifyPerson, splitSqlStatements, parseArgs, STALE_PROCESSING_CLAIM_AGE_MS,
} from './rehearse.mjs';
import {
  buildSnapshotManifest, exactPayload, generateSyntheticPeople, simulateExporterExport, emailHash, buildProbeProduct,
} from './synthetic-users.mjs';
import { actualChecksums, expectedRefreshedEntitlement } from './expected-state.mjs';

const ORIGIN = 'https://beta.gfcweather.com';

function makePerson({ clerkId, email, legacyUid, stripeIntent = null, betaAccess = false }) {
  return {
    clerkId,
    clerkEmail: email,
    legacyUid,
    firstName: 'Synthetic',
    lastName: clerkId,
    betaAccess,
    stripeIntent,
    signIn: true,
    signInHold: null,
    profileKind: 'legacy',
    exportStatus: 'included',
    rejectReason: null,
    afterMigration: null,
  };
}

function premiumIntent(clerkId, status = 'active') {
  return {
    customerId: `cus_${clerkId}`,
    subscriptionId: `sub_${clerkId}`,
    status,
    interval: 'month',
    cancelAtPeriodEnd: false,
    currentPeriodEndSeconds: 1_800_000_000,
  };
}

function makeSnapshot(person, { cycles = [], products = [], workflow = [], entitlement } = {}) {
  const resolvedEntitlement = entitlement ?? {
    uid: person.legacyUid,
    premiumActive: false,
    billingStatus: 'inactive',
    betaOverrideActive: person.betaAccess === true,
    stripeCustomerId: person.stripeIntent?.customerId ?? null,
    stripeSubscriptionId: person.stripeIntent?.subscriptionId ?? null,
    planInterval: 'monthly',
    cancelAtPeriodEnd: false,
    currentPeriodEnd: null,
  };
  return {
    uid: person.legacyUid,
    email: person.clerkEmail,
    userProfile: { email: person.clerkEmail, betaAccess: person.betaAccess === true },
    userSettings: { theme: 'dark', cloudCycles: { stale: 'legacy-value' } },
    userEntitlement: resolvedEntitlement,
    userMetrics: { uid: person.legacyUid, cyclesCreated: cycles.length },
    cloudCycles: cycles,
    workflowAwareness: workflow,
    customProducts: products,
  };
}

function makeCycle(id) {
  return {
    id,
    label: `Cycle ${id}`,
    cycleDate: '2026-11-20',
    metadata: { id, userId: 'legacy-placeholder', label: `Cycle ${id}`, cycleDate: '2026-11-20' },
    payloadJson: '{"synthetic":true}',
    payloadBytes: 18,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  };
}

function subscriptionEvent(person, { id, type = 'customer.subscription.updated', created = 2_000_000_000, status = 'active', metadata } = {}) {
  return {
    id,
    type,
    created,
    data: {
      object: {
        id: person.stripeIntent.subscriptionId,
        customer: person.stripeIntent.customerId,
        status,
        cancel_at_period_end: false,
        current_period_end: 1_800_000_000,
        items: { data: [{ price: { recurring: { interval: 'month' } } }] },
        metadata: metadata ?? { clerkId: person.clerkId, legacyUid: person.legacyUid },
      },
    },
  };
}

test('synthetic generation is deterministic and export classification is stable', () => {
  const first = generateSyntheticPeople(1234);
  const second = generateSyntheticPeople(1234);
  assert.ok(first.length > 0);
  assert.deepEqual(
    first.map((person) => [person.legacyUid, person.clerkEmail, person.cohort]),
    second.map((person) => [person.legacyUid, person.clerkEmail, person.cohort]),
  );
  const snapshots = simulateExporterExport(first);
  const excludedStatuses = ['no-profile', 'missing-email', 'duplicate-email', 'account-failure'];
  const excluded = first.filter((person) => excludedStatuses.includes(person.exportStatus)).length;
  const included = first.filter((person) => person.exportStatus === 'included').length;
  assert.equal(included + excluded, first.length);
  assert.equal(snapshots.size, included);
});

test('valid JSON string legacy cloudCycles are parsed and exported', () => {
  const person = {
    profileKind: 'legacy',
    firebaseEmail: 'legacy-json@example.invalid',
    legacyUid: 'legacy_json',
    betaAccess: false,
    raw: {
      settings: {
        cloudCycles: JSON.stringify({
          'legacy-json-1': {
            label: 'JSON string legacy cycle',
            cycleDate: '2025-08-14',
            metadata: { label: 'JSON string legacy cycle', cycleDate: '2025-08-14' },
            payloadJson: '{"synthetic":true}',
          },
        }),
      },
      entitlement: null,
      metrics: null,
      cycles: [],
      workflowAwareness: [],
      customProducts: [],
    },
  };
  const snapshots = simulateExporterExport([person]);
  assert.equal(person.exportStatus, 'included');
  const snapshot = snapshots.get(emailHash(person.firebaseEmail));
  assert.equal(snapshot.cloudCycles.length, 1);
  assert.equal(snapshot.cloudCycles[0].id, 'legacy-json-1');
  assert.equal(snapshot.cloudCycles[0].label, 'JSON string legacy cycle');
});

test('SQL splitter keeps trigger bodies, CASE blocks, quotes, and comments together', () => {
  const sql = `
    -- a comment; with semicolons
    /* a block; comment */
    CREATE TABLE t (id TEXT);
    CREATE TRIGGER trg BEFORE INSERT ON t BEGIN
      SELECT CASE WHEN NEW.id = 'x;y' THEN RAISE(ABORT, 'has;semicolon') ELSE 1 END;
    END;
    INSERT INTO t VALUES ("quoted;column"); -- trailing; comment
  `;
  const statements = splitSqlStatements(sql);
  assert.equal(statements.length, 3);
  assert.doesNotMatch(statements[0], /comment/);
  assert.match(statements[1], /CREATE TRIGGER[\s\S]*CASE[\s\S]*END$/i);
  assert.match(statements[2], /quoted;column/);
  assert.doesNotMatch(statements[2], /trailing/);
});

test('SQL splitter supports bracket identifiers and keeps unterminated quoted tails intact', () => {
  assert.deepEqual(splitSqlStatements('CREATE TABLE [odd;name] ([key] TEXT); SELECT [key] FROM [odd;name];'), [
    'CREATE TABLE [odd;name] ([key] TEXT)', 'SELECT [key] FROM [odd;name]',
  ]);
  assert.deepEqual(splitSqlStatements("SELECT 'unterminated; tail;"), ["SELECT 'unterminated; tail;"]);
});

test('readAllRows rejects unapproved SQL identifiers before preparing a query', async () => {
  let prepared = false;
  const db = { prepare() { prepared = true; throw new Error('should not prepare'); } };
  await assert.rejects(readAllRows(db, 'users; DROP TABLE users', 'clerk_id'), /Unsupported rehearsal row query/);
  await assert.rejects(readAllRows(db, 'users', 'clerk_id DESC'), /Unsupported rehearsal row query/);
  assert.equal(prepared, false);
});

test('refreshed entitlement ignores inherited Stripe interval keys', () => {
  const person = makePerson({
    clerkId: 'user_interval', email: 'interval@example.invalid', legacyUid: 'legacy_interval',
    stripeIntent: { ...premiumIntent('user_interval'), interval: 'toString' },
  });
  const expected = expectedRefreshedEntitlement({ planInterval: 'annual' }, person);
  assert.equal(expected.planInterval, 'annual');
});

test('Clerk deletion handler reports cleanup failure as an error response', async () => {
  const response = await __test.handleClerkUserDeleted('user_cleanup_failure', {
    DB: { prepare() { throw new Error('database unavailable'); } },
  });
  assert.equal(response.status, 500);
  assert.match((await response.json()).error, /cleanup failed/i);
});

test('refreshed entitlement preserves snapshot interval for unknown Stripe interval', () => {
  const person = makePerson({
    clerkId: 'user_interval', email: 'interval@example.invalid', legacyUid: 'legacy_interval',
    stripeIntent: { ...premiumIntent('user_interval'), interval: 'week' },
  });
  const expected = expectedRefreshedEntitlement({ planInterval: 'annual' }, person);
  assert.equal(expected.planInterval, 'annual');
});

test('synthetic byte counts are computed only when requested', () => {
  const person = generateSyntheticPeople(1234)[0];
  assert.equal(Object.getOwnPropertyDescriptor(person, 'rawBytes')?.get instanceof Function, true);
  const before = person.rawBytes;
  assert.equal(before, Buffer.byteLength(JSON.stringify(person.raw ?? {}), 'utf8'));
  const snapshots = simulateExporterExport([person]);
  assert.ok(snapshots.size > 0, 'expected the synthetic person to produce a snapshot');
  assert.equal(Object.getOwnPropertyDescriptor(person, 'snapshotBytes')?.get instanceof Function, true);
  assert.equal(person.snapshotBytes, Buffer.byteLength(JSON.stringify(person.snapshot), 'utf8'));
});

test('CLI argument parsing validates integer seed and limit values', () => {
  assert.deepEqual(parseArgs(['--seed', '7', '--limit', '2', '--out', 'report.json']), {
    seed: 7, limit: 2, out: 'report.json',
  });
  assert.throws(() => parseArgs(['--seed', 'abc']), /--seed/);
  assert.throws(() => parseArgs(['--seed', '0x10']), /--seed/);
  assert.throws(() => parseArgs(['--seed', '1e3']), /--seed/);
  assert.throws(() => parseArgs(['--seed', ' 5 ']), /--seed/);
  assert.throws(() => parseArgs(['--seed']), /--seed/);
  assert.throws(() => parseArgs(['--limit', 'abc']), /--limit/);
  assert.throws(() => parseArgs(['--limit', '-1']), /--limit/);
  assert.throws(() => parseArgs(['--out']), /--out/);
});

test('exactPayload validates targets and keeps exact lengths for small targets', () => {
  assert.equal(exactPayload(2), '[]');
  assert.equal(exactPayload(7).length, 7);
  assert.doesNotThrow(() => JSON.parse(exactPayload(7)));
  assert.equal(exactPayload(100).length, 100);
  assert.throws(() => exactPayload(1), /at least 2/);
  assert.throws(() => exactPayload(9.5), /at least 2/);
});

test('Stripe stub parses customer lookups with any query order and rejects unknown paths', async () => {
  const person = { clerkId: 'user_stub_test', stripeIntent: premiumIntent('user_stub_test', 'active') };
  const restore = installExternalStubs([person]);
  try {
    const response = await globalThis.fetch(
      `https://api.stripe.com/v1/subscriptions?status=all&customer=${person.stripeIntent.customerId}&limit=100`,
    );
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data[0].id, person.stripeIntent.subscriptionId);
    await assert.rejects(
      () => globalThis.fetch('https://api.stripe.com/v1/subscriptions/unexpected/extra'),
      /could not classify Stripe subscriptions URL/,
    );
  } finally {
    restore();
  }
});

test('actualChecksums names corrupt stored JSON rows', () => {
  const rows = {
    settings: new Map([['user_corrupt', { data_json: '{' }]]),
    metrics: new Map(),
    entitlements: new Map(),
    cloudCycles: new Map(),
    workflowAwareness: new Map(),
    customProducts: new Map(),
  };
  const actual = actualChecksums(rows, 'user_corrupt');
  assert.deepEqual(actual.parseErrors, ['user_settings.data_json']);
});

let mf;
let db;
let people;
let env;
let privateKey;
let jwtKey;
let restoreFetch;
const snapshotsByHash = new Map();

const register = (person) => {
  people.push(person);
  return person;
};

const fileSnapshot = (person, snapshot) => {
  snapshotsByHash.set(emailHash(person.clerkEmail), snapshot);
  return snapshot;
};

before(async () => {
  ({ mf, db } = await createLocalD1());
  ({ privateKey, jwtKey } = createRehearsalKeys());
  people = [];
  env = createRehearsalEnv({ db, snapshotsByHash, jwtKey });
  // The whole focused test process runs under this strict stub. Miniflare is
  // local and performs no network calls; any unexpected outbound fetch throws.
  restoreFetch = installExternalStubs(people);
  // installExternalStubs captured the array reference, so register() pushes
  // stay visible to the stub for later scenarios.
});

after(async () => {
  if (restoreFetch) restoreFetch();
  if (mf) await mf.dispose();
});

test('first sign-in migrates a snapshot exactly, including legacy settings cleanup', async () => {
  const person = register(
    makePerson({ clerkId: 'user_test_exact', email: 'exact@example.invalid', legacyUid: 'legacy_exact' })
  );
  const snapshot = makeSnapshot(person, {
    cycles: [makeCycle('cycle-a')],
    workflow: [{ id: 'wf-1', data: { metadata: { cycleId: 'wf-1' } } }],
    products: [{ id: 'doc-1', data: { id: 'prod-1', name: 'Synthetic', version: 9 } }],
  });
  fileSnapshot(person, snapshot);

  await callBootstrap(env, person, privateKey);
  assert.equal(person.httpStatus, 200);

  const rows = await readAllTables(db);
  const result = verifyPerson(person, rows, { snapshotsByHash });
  assert.equal(result.outcome, 'migrated-exact');
  assert.deepEqual(result.mismatches, []);
  assert.equal(rows.settings.get(person.clerkId).data_json.includes('cloudCycles'), false);
});

test('snapshot above the 300 cycle migration limit fails the whole account with no child rows', async () => {
  const person = register(
    makePerson({ clerkId: 'user_test_301', email: 'big@example.invalid', legacyUid: 'legacy_big' })
  );
  person.rejectReason = 'SNAPSHOT_CYCLE_QUOTA_EXCEEDED';
  const snapshot = makeSnapshot(person, {
    cycles: Array.from({ length: 301 }, (_, i) => makeCycle(`cycle-${i}`)),
  });
  fileSnapshot(person, snapshot);

  await callBootstrap(env, person, privateKey);
  assert.equal(person.httpStatus, 409);
  const rows = await readAllTables(db);
  const result = verifyPerson(person, rows, { snapshotsByHash });
  assert.equal(result.outcome, 'rejected-migration');
  assert.deepEqual(result.mismatches, []);
  assert.equal(rows.users.get(person.clerkId).migration_status, 'failed');
  assert.equal([...rows.cloudCycles.values()].filter((row) => row.user_id === person.clerkId).length, 0);
});

test('duplicate email second sign-in is rejected after the first account claims the snapshot', async () => {
  const first = register(
    makePerson({ clerkId: 'user_test_dup_first', email: 'shared@example.invalid', legacyUid: 'legacy_dup_first' })
  );
  const firstSnapshot = makeSnapshot(first);
  fileSnapshot(first, firstSnapshot);
  await callBootstrap(env, first, privateKey);
  assert.equal(first.httpStatus, 200);

  const second = register(
    makePerson({ clerkId: 'user_test_dup_second', email: 'shared@example.invalid', legacyUid: 'legacy_dup_second' })
  );
  second.exportStatus = 'duplicate-email';
  await callBootstrap(env, second, privateKey);
  assert.equal(second.httpStatus, 409);
  assert.match(second.httpBody.error, /already linked/);
  const rows = await readAllTables(db);
  const result = verifyPerson(second, rows, { snapshotsByHash });
  assert.equal(result.outcome, 'rejected-duplicate-email');
  assert.deepEqual(result.mismatches, []);
});

test('a snapshot filed under the wrong email hash is refused with 409 and imports nothing', async () => {
  const owner = register(
    makePerson({ clerkId: 'user_test_wrong_owner', email: 'owner@example.invalid', legacyUid: 'legacy_wrong_owner' })
  );
  const recipient = register(
    makePerson({ clerkId: 'user_test_wrong_recipient', email: 'recipient@example.invalid', legacyUid: 'legacy_wrong_recipient' })
  );
  const ownerSnapshot = makeSnapshot(owner, { cycles: [makeCycle('owner-cycle')] });
  fileSnapshot(recipient, ownerSnapshot);

  await callBootstrap(env, recipient, privateKey);
  assert.equal(recipient.httpStatus, 409);
  assert.match(recipient.httpBody.error, /does not match your sign-in/);
  const rows = await readAllTables(db);
  assert.equal(rows.users.has(recipient.clerkId), false);
  assert.equal([...rows.cloudCycles.values()].filter((row) => row.user_id === recipient.clerkId).length, 0);
});

test('missing, incomplete, or unlisted snapshot manifests are refused with 409 and import nothing', async () => {
  const person = register(
    makePerson({ clerkId: 'user_test_manifest', email: 'manifest@example.invalid', legacyUid: 'legacy_manifest' })
  );
  const snapshot = makeSnapshot(person, { cycles: [makeCycle('manifest-cycle')] });
  fileSnapshot(person, snapshot);
  const listedOnly = buildSnapshotManifest(new Map([[emailHash(person.clerkEmail), snapshot]]));
  const scenarios = [
    { manifest: null, error: /could not be migrated automatically/ },
    { manifest: { ...listedOnly, complete: false }, error: /could not be migrated automatically/ },
    {
      manifest: buildSnapshotManifest(new Map([[emailHash('someone-else@example.invalid'), snapshot]])),
      error: /does not match your sign-in/,
    },
  ];
  for (const { manifest, error } of scenarios) {
    const scenarioEnv = createRehearsalEnv({ db, snapshotsByHash, jwtKey, manifest });
    await callBootstrap(scenarioEnv, person, privateKey);
    assert.equal(person.httpStatus, 409);
    assert.match(person.httpBody.error, error);
    const rows = await readAllTables(db);
    assert.equal(rows.users.has(person.clerkId), false);
    assert.equal([...rows.cloudCycles.values()].filter((row) => row.user_id === person.clerkId).length, 0);
  }
});

test('webhook before migration is held, then applies after sign-in and claim ageing', async () => {
  const person = register(
    makePerson({
      clerkId: 'user_test_early_webhook',
      email: 'early@example.invalid',
      legacyUid: 'legacy_early',
      stripeIntent: premiumIntent('user_test_early_webhook', 'missing'),
    })
  );
  const snapshot = makeSnapshot(person);
  fileSnapshot(person, snapshot);

  const event = subscriptionEvent(person, { id: 'evt_test_early' });
  let response = await postStripeEvent(env, event);
  assert.equal(response.status, 503);
  response = await postStripeEvent(env, event);
  assert.equal(response.status, 503);

  await callBootstrap(env, person, privateKey);
  assert.equal(person.httpStatus, 200);

  await db.prepare('UPDATE stripe_events SET processed_at = ? WHERE event_id = ?')
    .bind(new Date(Date.now() - STALE_PROCESSING_CLAIM_AGE_MS).toISOString(), event.id).run();
  response = await postStripeEvent(env, event);
  assert.equal(response.status, 200);
  const entitlement = await entitlementFor(db, person.clerkId);
  assert.equal(entitlement.premiumActive, true);
  // Regression for #2122: the webhook carries authoritative Stripe state and
  // clears the snapshot pending flag, so the next sign-in adds no lookup and
  // leaves the webhook result intact.
  assert.equal(entitlement.pendingStripeSync, false);
  const lookupsBeforeNextSignIn = restoreFetch.stats.stripeLookups;
  await callBootstrap(env, person, privateKey);
  assert.equal(person.httpStatus, 200);
  assert.equal(restoreFetch.stats.stripeLookups, lookupsBeforeNextSignIn);
  const afterNextSignIn = await entitlementFor(db, person.clerkId);
  assert.equal(afterNextSignIn.premiumActive, true);
  assert.equal(afterNextSignIn.pendingStripeSync, false);
  assert.equal(afterNextSignIn.lastStripeEventId, event.id);
});

test('out of order Stripe events do not resurrect a deleted subscription', async () => {
  const person = register(
    makePerson({
      clerkId: 'user_test_ooo',
      email: 'ooo@example.invalid',
      legacyUid: 'legacy_ooo',
      stripeIntent: premiumIntent('user_test_ooo', 'active'),
    })
  );
  const snapshot = makeSnapshot(person);
  fileSnapshot(person, snapshot);
  await callBootstrap(env, person, privateKey);
  assert.equal(person.httpStatus, 200);
  assert.equal((await entitlementFor(db, person.clerkId)).premiumActive, true);

  let response = await postStripeEvent(env, subscriptionEvent(person, {
    id: 'evt_test_deleted',
    type: 'customer.subscription.deleted',
    created: 2_000_001_000,
    status: 'canceled',
  }));
  assert.equal(response.status, 200);
  response = await postStripeEvent(env, subscriptionEvent(person, {
    id: 'evt_test_older_active',
    created: 2_000_000_900,
    status: 'active',
  }));
  assert.equal(response.status, 200);
  const entitlement = await entitlementFor(db, person.clerkId);
  assert.equal(entitlement.premiumActive, false);
  assert.equal(entitlement.lastStripeEventId, 'evt_test_deleted');
});

test('unknown customer event with no account metadata is refused with 503 for retry and stays uncompleted', async () => {
  const event = {
    id: 'evt_test_unknown',
    type: 'customer.subscription.updated',
    created: 2_000_002_000,
    data: { object: { id: 'sub_unknown_test', customer: 'cus_unknown_test', status: 'active', metadata: {} } },
  };
  const response = await postStripeEvent(env, event);
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.received, false);
  const claim = await db.prepare('SELECT status FROM stripe_events WHERE event_id = ?').bind(event.id).first();
  assert.notEqual(claim?.status, 'completed');
});

test('characterization: migrated products above the new-account limit do not block new creates', async () => {
  const person = register(
    makePerson({
      clerkId: 'user_test_products20',
      email: 'products20@example.invalid',
      legacyUid: 'legacy_products20',
      stripeIntent: premiumIntent('user_test_products20', 'canceled'),
      betaAccess: true,
    })
  );
  const products = Array.from({ length: 20 }, (_, i) => ({
    id: `doc-${i}`,
    data: { id: `migrated-product-${i}`, version: 1 },
  }));
  const snapshot = makeSnapshot(person, {
    products,
    entitlement: {
      uid: person.legacyUid,
      premiumActive: true,
      billingStatus: 'canceled',
      betaOverrideActive: true,
      stripeCustomerId: person.stripeIntent.customerId,
      stripeSubscriptionId: person.stripeIntent.subscriptionId,
      planInterval: 'monthly',
      cancelAtPeriodEnd: false,
      currentPeriodEnd: null,
    },
  });
  fileSnapshot(person, snapshot);
  await callBootstrap(env, person, privateKey);
  assert.equal(person.httpStatus, 200);

  const response = await worker.fetch(new Request(`${ORIGIN}/api/custom-products`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${createRehearsalToken(person.clerkId, privateKey, 'probe-products')}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ product: buildProbeProduct({
      id: 'brand-new-product', userId: person.clerkId, label: 'New product', timestamp: '2026-10-01T00:00:00.000Z',
    }) }),
  }), env);
  // Current behavior (200) diverges from the docs (409) and is tracked in
  // #1910. Accept either outcome so fixing #1910 does not fail this test; a
  // 500 or other status still fails.
  assert.ok(
    [200, 409].includes(response.status),
    `expected 200 (current divergence, tracked in #1910) or documented 409, got ${response.status}`,
  );
  const rows = await readAllTables(db);
  const userProducts = [...rows.customProducts.values()].filter((row) => row.user_id === person.clerkId);
  if (response.status === 200) {
    assert.equal(userProducts.length, 21);
    assert.equal(userProducts.filter((row) => row.product_id === 'brand-new-product').length, 1);
  } else {
    assert.equal(userProducts.length, 20);
  }
});
