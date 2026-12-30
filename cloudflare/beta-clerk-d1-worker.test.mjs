// @codescene(disable:"Lines of Code in a Single File", disable:"Number of Functions in a Single Module")
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import worker, { __test, MAX_PRODUCT_METRIC_DAILY_EVENTS, STRIPE_CLEANUP_CRON } from './beta-clerk-d1-worker.mjs';
import { TSTM_STATUS_SYNC_CRON } from './tstm-worker.mjs';
import { captureBetaWorkerError } from './beta-worker-observability.mjs';
import { D1Mock } from './beta-worker-test-mock.mjs';
import { createEnv, createToken, jwtKey, emailHash, snapshotManifest, hostedProduct, clientCycleMetadata, clientWorkflowRecord, withClerkFetch } from './beta-api-fixtures.mjs';
import { verifyToken } from '@clerk/backend';
import { sendSignedStripeEvent, withMockFetch, withStripeFetch } from './beta-worker-test-helpers.mjs';
import { parseJsonc } from './jsonc-test-helper.mjs';
import { resolveFlag } from '../server/lib/flags.js';
import { CLOUD_CYCLE_QUOTA_BY_WORKSPACE } from '../server/cloud-cycle-quota.js';

beforeEach(() => __test.clearAuthCache());

const call = (path, env, { method = 'GET', body, authenticated = true } = {}) => worker.fetch(new Request(`https://beta.gfcweather.com${path}`, {
  method,
  headers: { ...(authenticated ? { Authorization: `Bearer ${createToken()}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
  ...(body ? { body: JSON.stringify(body) } : {}),
}), env);

const createProduct = (env, product) => call('/api/custom-products', env, { method: 'POST', body: { product } });
const patchProduct = (env, productId, expectedVersion, product) => call(`/api/custom-products/${productId}`, env, { method: 'PATCH', body: { expectedVersion, product } });
const storedProductVersion = (db, key = 'user_beta_test:product-01') => JSON.parse(db.customProducts.get(key).data_json).version;

const cycleBody = (overrides = {}) => ({ id: 'cycle-refused', label: 'Morning', cycleDate: '2026-10-15', payloadJson: '{}', ...overrides });
const saveCycle = (env, body) => call('/api/cloud-cycles', env, { method: 'POST', body });

/** A stored Auto-TSTM object that is fresh at the real clock, as the publish workflow writes it. */
const storedTstm = (overrides = {}) => ({
  run: new Date().toISOString(),
  day: 1,
  period: 'full',
  features: [{ type: 'Feature', properties: {}, geometry: null }],
  effectiveStart: new Date().toISOString(),
  effectiveEnd: new Date(Date.now() + 24 * 3600_000).toISOString(),
  generatedAt: new Date().toISOString(),
  ingestedAt: new Date().toISOString(),
  complete: true,
  ...overrides,
});

/** A fake R2 binding with the same shape tstm-worker.mjs reads. */
const tstmBucketWith = (objects = {}) => {
  const reads = [];
  return {
    reads,
    get: (key) => {
      reads.push(key);
      if (!(key in objects)) return null;
      const body = typeof objects[key] === 'string' ? objects[key] : JSON.stringify(objects[key]);
      return { size: Buffer.byteLength(body), text: () => body };
    },
  };
};

/** Beta env with Auto-TSTM enabled against the given fake bucket and D1 mock. */
const tstmEnv = (bucket, db = new D1Mock()) => ({
  ...createEnv(db),
  TSTM_GENERATION_ENABLED: 'true',
  TSTM_BUCKET: bucket,
  CORS_ALLOWED_ORIGINS: 'https://beta.gfcweather.com',
});


test('the Worker serves health and public billing configuration without a user session', async () => {
  const originalCaches = globalThis.caches;
  delete globalThis.caches;
  try {
    const verified = await verifyToken(createToken(), { jwtKey, authorizedParties: ['https://beta.gfcweather.com'] });
    assert.ok(verified.errors === undefined);
    assert.equal((verified.data || verified).sub, 'user_beta_test');
    const health = await worker.fetch(new Request('https://beta.gfcweather.com/api/health'), createEnv());
    assert.equal(health.status, 200);
    assert.deepStrictEqual(await health.json(), { ok: true });
    const config = await worker.fetch(new Request('https://beta.gfcweather.com/api/billing/config'), createEnv());
    assert.equal(config.status, 200);
    assert.equal((await config.json()).checkoutEnabled, false);
    const unavailable = createEnv({ prepare: () => ({ first: () => { throw new Error('no migrated schema'); } }) });
    const unhealthy = await worker.fetch(new Request('https://beta.gfcweather.com/api/health'), unavailable);
    assert.equal(unhealthy.status, 503);
    assert.deepStrictEqual(await unhealthy.json(), { ok: false, failing: ['beta.d1'] });
    assert.equal(unhealthy.headers.get('cache-control'), 'public, max-age=5');
    const missingDatabase = await worker.fetch(new Request('https://beta.gfcweather.com/api/health'), { ...createEnv(), DB: undefined });
    assert.equal(missingDatabase.status, 503);
    assert.deepStrictEqual(await missingDatabase.json(), { ok: false, failing: ['beta.d1'] });
  } finally {
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  }
});

test('the app health route checks its HTML marker and deployed JavaScript bundle', async () => {
  const originalCaches = globalThis.caches;
  delete globalThis.caches;
  try {
    const assets = { fetch: (assetRequest) => new URL(assetRequest.url).pathname === '/'
      ? new Response('<title>Graphical Forecast Creator</title><div id="root"></div><script type="module" src="/assets/app-abc12345.js"></script>', { headers: { 'content-type': 'text/html' } })
      : new Response('window.app = true', { headers: { 'content-type': 'application/javascript' } }) };
    const healthy = await worker.fetch(new Request('https://beta.gfcweather.com/api/app-health'), { ...createEnv(), ASSETS: assets });
    assert.equal(healthy.status, 200);
    assert.deepStrictEqual(await healthy.json(), { ok: true });

    const broken = await worker.fetch(new Request('https://beta.gfcweather.com/api/app-health'), {
      ...createEnv(), ASSETS: { fetch: () => new Response('not a bundle', { status: 404 }) },
    });
    assert.equal(broken.status, 503);
    assert.deepStrictEqual(await broken.json(), { ok: false, failing: ['app.html_unavailable'] });
  } finally {
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  }
});

test('capabilities report Auto-TSTM only when the deployment switch and R2 binding are both present', async () => {
  const bucket = tstmBucketWith({ 'tstm/v1/day1/full.json': storedTstm() });
  const enabled = await worker.fetch(new Request('https://beta.gfcweather.com/api/capabilities/status'), tstmEnv(bucket));
  assert.equal(enabled.status, 200);
  assert.deepStrictEqual(await enabled.json(), {
    capabilities: { TSTM_GENERATION_ENABLED: { available: true, reason: 'available' } },
  });

  const noSwitch = await worker.fetch(new Request('https://beta.gfcweather.com/api/capabilities/status'), {
    ...createEnv(), TSTM_BUCKET: bucket,
  });
  assert.deepStrictEqual(await noSwitch.json(), {
    capabilities: { TSTM_GENERATION_ENABLED: { available: false, reason: 'deployment_disabled' } },
  });

  const noBucket = await worker.fetch(new Request('https://beta.gfcweather.com/api/capabilities/status'), {
    ...createEnv(), TSTM_GENERATION_ENABLED: 'true',
  });
  assert.deepStrictEqual(await noBucket.json(), {
    capabilities: { TSTM_GENERATION_ENABLED: { available: false, reason: 'deployment_disabled' } },
  });

  const emergency = await worker.fetch(new Request('https://beta.gfcweather.com/api/capabilities/status'), {
    ...tstmEnv(bucket), EMERGENCY_DISABLED_CAPABILITIES: 'TSTM_GENERATION_ENABLED',
  });
  assert.deepStrictEqual(await emergency.json(), {
    capabilities: { TSTM_GENERATION_ENABLED: { available: false, reason: 'emergency_disabled' } },
  });
});

test('beta serves cached Auto-TSTM from R2 without a session, and rejects writes', async () => {
  const bucket = tstmBucketWith({ 'tstm/v1/day1/full.json': storedTstm() });
  const env = tstmEnv(bucket);

  const latest = await worker.fetch(new Request('https://beta.gfcweather.com/api/tstm/latest?day=1&period=full'), env);
  assert.equal(latest.status, 200);
  assert.equal((await latest.json()).day, 1);
  assert.deepEqual(bucket.reads, ['tstm/v1/day1/full.json']);

  const status = await worker.fetch(new Request('https://beta.gfcweather.com/api/tstm/status'), env);
  assert.equal(status.status, 200);
  const statusBody = await status.json();
  assert.equal(statusBody.cache.day1.full.available, true);
  assert.equal(statusBody.cache.day2.full.reason, 'cache_miss');

  const post = await worker.fetch(new Request('https://beta.gfcweather.com/api/tstm/latest?day=1', { method: 'POST' }), env);
  assert.equal(post.status, 405);
});

test('a disabled beta deployment gates Auto-TSTM before any R2 read', async () => {
  const bucket = tstmBucketWith({ 'tstm/v1/day1/full.json': storedTstm() });
  const env = { ...tstmEnv(bucket), EMERGENCY_DISABLED_CAPABILITIES: 'TSTM_GENERATION_ENABLED' };
  for (const path of ['/api/tstm/latest?day=1&period=full', '/api/tstm/status']) {
    const response = await worker.fetch(new Request(`https://beta.gfcweather.com${path}`), env);
    assert.equal(response.status, 404, path);
    assert.deepStrictEqual(await response.json(), { error: 'Auto-TSTM is not enabled on this deployment.' });
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
  }
  assert.deepEqual(bucket.reads, []);
  const health = await worker.fetch(new Request('https://beta.gfcweather.com/api/tstm/health'), env);
  assert.equal(health.status, 503);
  assert.deepEqual(await health.json(), { ok: false, failing: ['tstm.day2.cache_miss'] });
});

test('the beta wrangler config binds the TSTM bucket and enables the deployment switch', async () => {
  const config = await readFile(new URL('./wrangler.beta.clerk-d1.jsonc', import.meta.url), 'utf8');
  assert.match(config, /"binding": "TSTM_BUCKET",\s*"bucket_name": "gfc-tstm"/);
  assert.match(config, /"TSTM_GENERATION_ENABLED": "true"/);
  assert.match(config, /"pattern": "beta\.gfcweather\.com"/);
  assert.doesNotMatch(config, /"pattern": "app\.gfcweather\.com"/);
});

test('the beta wrangler config routes asset paths through the Worker', async () => {
  const config = parseJsonc(await readFile(new URL('./wrangler.beta.clerk-d1.jsonc', import.meta.url), 'utf8'));
  assert.ok(config.assets.run_worker_first.includes('/assets'));
  assert.ok(config.assets.run_worker_first.includes('/assets/*'));
});

test('a missing beta app asset returns 404 instead of the SPA shell, keeping non-2xx errors but never caching them as immutable', async () => {
  const missing = await worker.fetch(new Request('https://beta.gfcweather.com/assets/ForecastGradeDashboard-old.css'), {
    ASSETS: { fetch: () => Promise.resolve(new Response('<!doctype html><html></html>', { headers: { 'content-type': 'text/html' } })) },
  });
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('cache-control'), 'no-store');

  const failed = new Response('<!doctype html><html><body>forbidden</body></html>', {
    status: 403,
    headers: { 'content-type': 'text/html', 'cache-control': 'public, max-age=31536000, immutable' },
  });
  const passthrough = await worker.fetch(new Request('https://beta.gfcweather.com/assets/app.js'), {
    ASSETS: { fetch: () => Promise.resolve(failed) },
  });
  assert.equal(passthrough.status, 403);
  assert.equal(passthrough.headers.get('cache-control'), 'no-store');
  assert.equal(await passthrough.text(), '<!doctype html><html><body>forbidden</body></html>');
});

test('a missing or failing beta assets binding answers a no-store 503 instead of an unhandled Worker error', async () => {
  const missing = await worker.fetch(new Request('https://beta.gfcweather.com/'), {});
  assert.equal(missing.status, 503);
  assert.equal(missing.headers.get('cache-control'), 'no-store');
  assert.match((await missing.json()).error, /assets binding is missing/);

  const failing = await worker.fetch(new Request('https://beta.gfcweather.com/assets/app.js'), {
    ASSETS: { fetch: () => Promise.reject(new Error('binding failed')) },
  });
  assert.equal(failing.status, 503);
  assert.equal(failing.headers.get('cache-control'), 'no-store');
  assert.match((await failing.json()).error, /assets are unavailable/);
});

test('authentication rejects signed sessions when no authorized party is configured', async () => {
  const env = createEnv();
  env.CLERK_AUTHORIZED_PARTIES = '';
  delete env.PUBLIC_ORIGIN;
  const request = new Request('https://attacker.example/api/me/bootstrap', {
    headers: { Authorization: `Bearer ${createToken()}` },
  });
  await assert.rejects(__test.authenticate(request, env), { code: 'CLERK_CONFIG_MISSING' });
  const response = await worker.fetch(request, env);
  assert.equal(response.status, 503);
  env.CLERK_AUTHORIZED_PARTIES = 'https://beta.gfcweather.com';
  delete env.CLERK_SECRET_KEY;
  await assert.rejects(__test.authenticate(request, env), { code: 'CLERK_CONFIG_MISSING' });
  const missingKeyResponse = await worker.fetch(request, env);
  assert.equal(missingKeyResponse.status, 503);
});

test('Clerk profile cache does not reuse identity across different session tokens', async () => {
  const originalFetch = globalThis.fetch;
  let verification = 'verified';
  let profileFetches = 0;
  globalThis.fetch = async (input, init) => {
    if (String(input).startsWith('https://api.clerk.com/v1/users/')) {
      profileFetches += 1;
      return Response.json({
        id: 'user_beta_test', first_name: 'Beta', last_name: 'Tester', primary_email_address_id: 'email_test',
        email_addresses: [{ id: 'email_test', email_address: 'test@example.com', verification: { status: verification } }],
      });
    }
    return originalFetch(input, init);
  };
  try {
    const env = createEnv();
    const first = await __test.authenticate(new Request('https://beta.gfcweather.com/api/me/bootstrap', {
      headers: { Authorization: `Bearer ${createToken('session-one')}` },
    }), env);
    verification = 'unverified';
    const second = await __test.authenticate(new Request('https://beta.gfcweather.com/api/me/bootstrap', {
      headers: { Authorization: `Bearer ${createToken('session-two')}` },
    }), env);
    assert.equal(first.email, 'test@example.com');
    assert.equal(second, null);
    assert.equal(profileFetches, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('beta invite claim updates the authenticated user with the D1 bind order', async () => {
  const db = new D1Mock();
  const env = createEnv(db);
  env.BETA_INVITE_TOKEN = 'invite-token';
  env.BETA_INVITE_PATH = 'private-beta';
  await withClerkFetch(async () => {
    const response = await call('/api/beta/claim', env, {
      method: 'POST', body: { token: 'invite-token', invitePath: 'private-beta' },
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).betaAccess, true);
    assert.equal(db.users.get('user_beta_test')?.beta_access, 1);
  });
});

test('first verified Clerk request migrates matching snapshot data and verifies Stripe entitlement', async () => {
  const db = new D1Mock();
  const env = createEnv(db, {
    uid: 'firebase_old_uid',
    userProfile: { email: 'test@example.com', betaAccess: true },
    userSettings: { darkMode: true, cloudCycles: { old: 'legacy' } },
    userEntitlement: { premiumActive: true, uid: 'firebase_old_uid', billingStatus: 'active', stripeCustomerId: 'cus_beta', stripeSubscriptionId: 'sub_beta' },
    userMetrics: { uid: 'firebase_old_uid', cyclesCreated: 4 },
    cloudCycles: [], workflowAwareness: [], customProducts: [],
  });
  env.STRIPE_SECRET_KEY = 'sk_test_beta';
  await withClerkFetch(async () => {
    const identity = await __test.authenticate(new Request('https://beta.gfcweather.com/api/me/bootstrap', { headers: { Authorization: `Bearer ${createToken()}` } }), env);
    assert.equal(identity?.email, 'test@example.com');
    const response = await call('/api/me/bootstrap', env);
    assert.equal(response.status, 200, await response.clone().text());
    const body = await response.json();
    assert.equal(body.user.id, 'user_beta_test');
    assert.equal(body.user.betaAccess, true);
    assert.equal(body.user.migrationStatus, 'complete');
    assert.equal(body.user.migrationWarning, null);
    assert.equal(body.settings.darkMode, true);
    assert.equal(body.entitlement.uid, 'user_beta_test');
    assert.equal(body.entitlement.premiumActive, true);
    assert.equal(body.entitlement.billingStatus, 'active');
    assert.equal(body.entitlement.pendingStripeSync, false);
    assert.ok(body.entitlement.lastStripeEventCreated > 0);
    assert.equal(Object.hasOwn(body.entitlement, 'lastStripeEventType'), false);
    assert.equal(body.metrics.uid, 'user_beta_test');
    assert.equal(db.users.get('user_beta_test').legacy_uid, 'firebase_old_uid');
  }, async (input) => {
    assert.match(String(input), /subscriptions\/sub_beta$/);
    return Response.json({ id: 'sub_beta', customer: 'cus_beta', status: 'active', current_period_end: 1_800_000_000,
      items: { data: [{ price: { recurring: { interval: 'month' } } }] } });
  });
});

test('email ownership conflicts return 409 without changing the existing account row', async () => {
  const db = new D1Mock();
  db.users.set('other_clerk_user', { clerk_id: 'other_clerk_user', email: 'test@example.com', legacy_uid: 'legacy_owner' });
  await withClerkFetch(async () => {
    const response = await call('/api/me/bootstrap', createEnv(db));
    assert.equal(response.status, 409);
    assert.deepStrictEqual(db.users.get('other_clerk_user'), { clerk_id: 'other_clerk_user', email: 'test@example.com', legacy_uid: 'legacy_owner' });
    assert.equal(db.users.has('user_beta_test'), false);
  });
});

test('existing Clerk accounts refresh their email and display name safely', async () => {
  const db = new D1Mock();
  db.users.set('user_beta_test', {
    clerk_id: 'user_beta_test', email: 'test@example.com', display_name: 'Old Name', migration_status: 'complete',
    beta_access: 1, email_verified: 1,
  });
  await withClerkFetch(async () => {
    const response = await call('/api/me/bootstrap', createEnv(db));
    assert.equal(response.status, 200);
    assert.deepStrictEqual((await response.json()).user, {
      id: 'user_beta_test', email: 'test@example.com', displayName: 'Beta Tester', betaAccess: true, migrationStatus: 'complete', migrationWarning: null,
    });
  });
});

test('a user with no initial snapshot match can migrate when the retained snapshot is uploaded later', async () => {
  const db = new D1Mock();
  await withClerkFetch(async () => {
    const initial = await call('/api/me/bootstrap', createEnv(db));
    const initialBody = await initial.json();
    assert.equal(initialBody.user.migrationStatus, 'no_match');
    assert.match(initialBody.user.migrationWarning, /starts empty/);
    assert.match(initialBody.user.migrationWarning, /different email/);
    const localSettings = await call('/api/user/settings', createEnv(db), {
      method: 'PUT', body: { settings: { darkMode: true, defaultForecasterName: 'keep this' } },
    });
    assert.equal(localSettings.status, 200);
    const afterUpload = await call('/api/me/bootstrap', createEnv(db, {
      uid: 'firebase_late_uid', userProfile: { email: 'test@example.com', betaAccess: true },
      userSettings: { darkMode: false, migratedField: 'from snapshot' }, cloudCycles: [], workflowAwareness: [], customProducts: [],
    }));
    const migrated = await afterUpload.json();
    assert.equal(migrated.user.migrationStatus, 'complete');
    assert.equal(migrated.user.legacyUid, 'firebase_late_uid');
    assert.equal(migrated.user.migrationWarning, null);
    assert.equal(migrated.user.betaAccess, true);
    assert.deepStrictEqual(migrated.settings, { darkMode: true, defaultForecasterName: 'keep this', migratedField: 'from snapshot' });
  });
});

test('a changed email warns instead of linking, then migrates after the verified email changes back', async () => {
  const db = new D1Mock();
  let clerkEmail = 'new-address@example.com';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    if (String(input).startsWith('https://api.clerk.com/v1/users/')) {
      return Promise.resolve(Response.json({
        id: 'user_beta_test', first_name: 'Beta', last_name: 'Tester',
        primary_email_address_id: 'email_test',
        email_addresses: [{ id: 'email_test', email_address: clerkEmail, verification: { status: 'verified' } }],
      }));
    }
    return originalFetch(input, init);
  };
  /** Calls bootstrap with a fresh session token so the Clerk profile is re-read. */
  const bootstrap = (env, session) => worker.fetch(new Request('https://beta.gfcweather.com/api/me/bootstrap', {
    headers: { Authorization: `Bearer ${createToken(session)}` },
  }), env);
  const oldSnapshot = {
    uid: 'firebase_old_uid', userProfile: { email: 'test@example.com', betaAccess: true },
    userSettings: { darkMode: true },
    cloudCycles: [{ id: 'cycle-kept', label: 'Kept cycle', cycleDate: '2026-10-15', payloadJson: '{}', metadata: {} }],
    workflowAwareness: [], customProducts: [],
  };
  const keyAwareEnv = {
    ...createEnv(db),
    FIRESTORE_SNAPSHOT: {
      get: async (key) => {
        if (key === 'manifest.json') return { json: () => snapshotManifest() };
        return key === await __test.emailSnapshotKey('test@example.com') ? { json: () => oldSnapshot } : null;
      },
    },
  };
  try {
    const changed = await bootstrap(keyAwareEnv, 'session-before-email-change');
    assert.equal(changed.status, 200);
    const changedBody = await changed.json();
    assert.equal(changedBody.user.email, 'new-address@example.com');
    assert.equal(changedBody.user.migrationStatus, 'no_match');
    assert.match(changedBody.user.migrationWarning, /starts empty/);
    assert.equal(db.cloudCycles.size, 0);
    assert.equal(db.users.get('user_beta_test').legacy_uid, null);

    clerkEmail = 'test@example.com';
    const recovered = await bootstrap(keyAwareEnv, 'session-after-email-change');
    assert.equal(recovered.status, 200, await recovered.clone().text());
    const recoveredBody = await recovered.json();
    assert.equal(recoveredBody.user.migrationStatus, 'complete');
    assert.equal(recoveredBody.user.migrationWarning, null);
    assert.equal(db.cloudCycles.has('user_beta_test:cycle-kept'), true);
    assert.equal(db.users.get('user_beta_test').legacy_uid, 'firebase_old_uid');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('snapshot migration preserves cycles and products beyond new-account quotas in bounded batches', async () => {
  const db = new D1Mock();
  const env = createEnv(db, {
    uid: 'firebase_old_uid', email: 'test@example.com',
    cloudCycles: Array.from({ length: 105 }, (_, index) => ({ id: `cycle-${index}`, label: `Cycle ${index}`, cycleDate: '2026-10-15', payloadJson: '{}', metadata: {} })),
    customProducts: Array.from({ length: 21 }, (_, index) => ({ id: `legacy-${index}`, data: { id: `product-${index}`, version: 1 } })),
  });
  await withClerkFetch(async () => {
    const response = await call('/api/me/bootstrap', env);
    assert.equal(response.status, 200);
    assert.equal(db.cloudCycles.size, 105);
    assert.equal(db.customProducts.size, 21);
    assert.ok(db.batchSizes.every((size) => size <= 50));
    assert.equal(db.customProducts.has('user_beta_test:product-01'), true);
    assert.equal(db.customProducts.has('user_beta_test:product-20'), true);
    assert.equal(db.customProducts.has('user_beta_test:legacy-21'), true);
    db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
    const overQuota = await call('/api/custom-products', env, { method: 'POST', body: {
      product: hostedProduct({ id: 'new-product' }),
    } });
    assert.equal(overQuota.status, 200);
    assert.equal(db.customProducts.size, 22);
  });
});

test('snapshot migration allocates products around products already created in D1', async () => {
  const db = new D1Mock();
  db.users.set('user_beta_test', {
    clerk_id: 'user_beta_test', email: 'test@example.com', legacy_uid: null, display_name: 'Beta Tester',
    beta_access: 1, migration_status: 'no_match', created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  });
  db.customProducts.set('user_beta_test:product-01', {
    user_id: 'user_beta_test', slot_id: 'product-01', product_id: 'created-before-migration',
    data_json: JSON.stringify({ id: 'created-before-migration', version: 1 }),
  });
  const env = createEnv(db, {
    uid: 'firebase_old_uid', userProfile: { email: 'test@example.com', betaAccess: true },
    userSettings: {}, cloudCycles: [], workflowAwareness: [],
    customProducts: [{ id: 'snapshot-product', data: { id: 'snapshot-product', version: 1 } }],
  });

  const response = await withClerkFetch(() => call('/api/me/bootstrap', env));
  assert.equal(response.status, 200);
  assert.equal(db.customProducts.has('user_beta_test:product-01'), true);
  assert.equal(db.customProducts.has('user_beta_test:product-02'), true);
  assert.equal([...db.customProducts.values()].find((row) => row.product_id === 'snapshot-product')?.slot_id, 'product-02');
});

test('snapshot migration rejects archives above automatic limits before writing child rows', async () => {
  const db = new D1Mock();
  const env = createEnv(db, {
    uid: 'firebase_large_uid', userProfile: { email: 'test@example.com' },
    cloudCycles: Array.from({ length: 301 }, (_, index) => ({ id: `cycle-${index}`, payloadJson: '{}', metadata: {} })),
  });
  await withClerkFetch(async () => {
    const response = await call('/api/me/bootstrap', env);
    assert.equal(response.status, 409);
    assert.equal(db.cloudCycles.size, 0);
    assert.equal(db.users.get('user_beta_test')?.migration_status, 'failed');
  });
});

test('snapshot migration rejects malformed account sub-documents as a permanent migration error', async () => {
  const db = new D1Mock();
  const env = createEnv(db, { uid: 'firebase_bad_uid', userProfile: { email: 'test@example.com' }, userSettings: 'malformed' });
  await withClerkFetch(async () => {
    const response = await call('/api/me/bootstrap', env);
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /could not be migrated automatically/);
    assert.equal(db.settings.has('user_beta_test'), false);
  });
});

test('snapshot migration refuses a snapshot whose email does not match the sign-in', async () => {
  const db = new D1Mock();
  const env = createEnv(db, {
    uid: 'firebase_other_uid', email: 'someone-else@example.com',
    userProfile: { email: 'someone-else@example.com', betaAccess: true },
    userSettings: { darkMode: true },
    cloudCycles: [{ id: 'cycle-other', label: 'Other person', cycleDate: '2026-10-15', payloadJson: '{}', metadata: {} }],
    workflowAwareness: [], customProducts: [],
  });
  await withClerkFetch(async () => {
    const response = await call('/api/me/bootstrap', env);
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /does not match your sign-in/);
    assert.equal(db.cloudCycles.size, 0);
    assert.equal(db.settings.has('user_beta_test'), false);
    assert.equal(db.users.has('user_beta_test'), false);
  });
});

test('snapshot migration refuses a snapshot not covered by a complete migration manifest', async () => {
  const snapshot = {
    uid: 'firebase_owner_uid', email: 'test@example.com',
    userProfile: { email: 'test@example.com' },
    userSettings: { darkMode: true },
    cloudCycles: [{ id: 'cycle-unlisted', label: 'Unlisted cycle', cycleDate: '2026-10-15', payloadJson: '{}', metadata: {} }],
    workflowAwareness: [], customProducts: [],
  };
  const scenarios = [
    { manifest: null, error: /could not be migrated automatically/ },
    { manifest: snapshotManifest({ complete: false }), error: /could not be migrated automatically/ },
    { manifest: snapshotManifest({ userSnapshotEmailHashes: [emailHash('someone-else@example.com')] }), error: /does not match your sign-in/ },
  ];
  for (const { manifest, error } of scenarios) {
    const db = new D1Mock();
    await withClerkFetch(async () => {
      const response = await call('/api/me/bootstrap', createEnv(db, snapshot, manifest));
      assert.equal(response.status, 409);
      assert.match((await response.json()).error, error);
      assert.equal(db.cloudCycles.size, 0);
      assert.equal(db.settings.has('user_beta_test'), false);
      assert.equal(db.users.has('user_beta_test'), false);
    });
  }
});

test('snapshot migration refuses a snapshot whose uid fields disagree', async () => {
  const db = new D1Mock();
  const env = createEnv(db, {
    uid: 'firebase_owner_uid', email: 'test@example.com',
    userProfile: { email: 'test@example.com' },
    userEntitlement: { uid: 'firebase_someone_else', premiumActive: true },
    cloudCycles: [], workflowAwareness: [], customProducts: [],
  });
  await withClerkFetch(async () => {
    const response = await call('/api/me/bootstrap', env);
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /does not match your sign-in/);
    assert.equal(db.entitlements.has('user_beta_test'), false);
    assert.equal(db.users.has('user_beta_test'), false);
  });
});

test('snapshot migration refuses a snapshot with no top-level uid', async () => {
  const db = new D1Mock();
  const env = createEnv(db, {
    email: 'test@example.com',
    userProfile: { email: 'test@example.com' },
    userEntitlement: { uid: 'firebase_nested_only', premiumActive: true },
    cloudCycles: [], workflowAwareness: [], customProducts: [],
  });
  await withClerkFetch(async () => {
    const response = await call('/api/me/bootstrap', env);
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /does not match your sign-in/);
    assert.equal(db.entitlements.has('user_beta_test'), false);
  });
});

test('snapshot migration refuses a legacy uid already linked to another Clerk account', async () => {
  const db = new D1Mock();
  db.users.set('other_clerk_user', {
    clerk_id: 'other_clerk_user', email: 'other@example.com', legacy_uid: 'firebase_owner_uid',
    display_name: 'Other', beta_access: 1, migration_status: 'complete', email_verified: 1,
  });
  const env = createEnv(db, {
    uid: 'firebase_owner_uid', email: 'test@example.com',
    userProfile: { email: 'test@example.com' },
    userSettings: { darkMode: true },
    cloudCycles: [{ id: 'cycle-owner', label: 'Owner cycle', cycleDate: '2026-10-15', payloadJson: '{}', metadata: {} }],
    workflowAwareness: [], customProducts: [],
  });
  await withClerkFetch(async () => {
    const response = await call('/api/me/bootstrap', env);
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /linked to a different sign-in/);
    assert.equal(db.cloudCycles.size, 0);
    assert.equal(db.users.has('user_beta_test'), false);
  });
});

test('snapshot migration refuses a snapshot whose uid differs from the linked legacy uid', async () => {
  const db = new D1Mock();
  db.users.set('user_beta_test', {
    clerk_id: 'user_beta_test', email: 'test@example.com', legacy_uid: 'firebase_linked_uid',
    display_name: 'Old Name', beta_access: 1, migration_status: 'no_match', email_verified: 1,
  });
  const env = createEnv(db, {
    uid: 'firebase_other_uid', email: 'test@example.com',
    userProfile: { email: 'test@example.com' },
    userSettings: { darkMode: true },
    cloudCycles: [{ id: 'cycle-other', label: 'Other cycle', cycleDate: '2026-10-15', payloadJson: '{}', metadata: {} }],
    workflowAwareness: [], customProducts: [],
  });
  await withClerkFetch(async () => {
    const response = await call('/api/me/bootstrap', env);
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /linked to a different sign-in/);
    assert.equal(db.cloudCycles.size, 0);
    assert.equal(db.settings.has('user_beta_test'), false);
    assert.equal(db.users.get('user_beta_test').legacy_uid, 'firebase_linked_uid');
    assert.equal(db.users.get('user_beta_test').display_name, 'Old Name');
  });
});

test('snapshot migration reports a concurrent claim when the raced insert loses', async () => {
  const db = new D1Mock();
  db.conflictNextUserInsert = true;
  const env = createEnv(db, {
    uid: 'firebase_old_uid', email: 'test@example.com',
    userProfile: { email: 'test@example.com', betaAccess: true },
    userSettings: { darkMode: true },
    cloudCycles: [{ id: 'cycle-raced', label: 'Raced cycle', cycleDate: '2026-10-15', payloadJson: '{}', metadata: {} }],
    workflowAwareness: [], customProducts: [],
  });
  await withClerkFetch(async () => {
    const response = await call('/api/me/bootstrap', env);
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /Another sign-in claimed/);
    assert.equal(db.cloudCycles.size, 0);
    assert.equal(db.users.has('user_beta_test'), false);
  });
});

test('snapshot migration rejects cycle fields that fail the API schema', async () => {
  const env = createEnv(new D1Mock(), {
    uid: 'firebase_bad_uid', userProfile: { email: 'test@example.com' }, userSettings: {},
    cloudCycles: [{ id: 'cycle-bad-label', label: { text: 'bad' }, cycleDate: '2026-10-15', payloadJson: '{}', metadata: {} }],
    workflowAwareness: [], customProducts: [],
  });
  await withClerkFetch(async () => {
    const response = await call('/api/me/bootstrap', env);
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /could not be migrated automatically/);
  });

  const invalidIdEnv = createEnv(new D1Mock(), {
    uid: 'firebase_bad_uid', userProfile: { email: 'test@example.com' }, userSettings: {},
    cloudCycles: [{ id: 'invalid/cycle', label: 'Morning', cycleDate: '2026-10-15', payloadJson: '{}', metadata: {} }],
    workflowAwareness: [], customProducts: [],
  });
  await withClerkFetch(async () => {
    const response = await call('/api/me/bootstrap', invalidIdEnv);
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /could not be migrated automatically/);
  });
});

test('cloud cycle writes reject malformed payloads and preserve ownership and timestamps', async () => {
  const db = new D1Mock();
  db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
  const env = createEnv(db);
  const cycle = { id: 'cycle-1', label: 'Morning', cycleDate: '2026-10-15', metadata: clientCycleMetadata({ id: 'cycle-1', label: 'Morning', userId: 'spoofed-user' }), payloadJson: '{}' };
  await withClerkFetch(async () => {
    const malformed = await call('/api/cloud-cycles', env, { method: 'POST', body: { ...cycle, payloadJson: '{' } });
    assert.equal(malformed.status, 400);
    const slashId = await call('/api/cloud-cycles', env, { method: 'POST', body: { ...cycle, id: 'bad/id' } });
    assert.equal(slashId.status, 400);
    const create = await call('/api/cloud-cycles', env, { method: 'POST', body: cycle });
    assert.equal(create.status, 200, await create.clone().text());
    assert.equal(JSON.parse(db.cloudCycles.get('user_beta_test:cycle-1').metadata_json).userId, 'user_beta_test');
    const originalCreatedAt = db.cloudCycles.get('user_beta_test:cycle-1').created_at;
    const update = await call('/api/cloud-cycles', env, { method: 'POST', body: { ...cycle, label: 'Afternoon' } });
    assert.equal(update.status, 200);
    for (let index = 0; index < 11; index += 1) {
      const id = `cycle-${String(index + 2).padStart(2, '0')}`;
      db.cloudCycles.set(`user_beta_test:${id}`, { id, user_id: 'user_beta_test', label: id, cycle_date: '2026-10-15',
        metadata_json: JSON.stringify({}), payload_json: '{}', payload_bytes: 2, created_at: originalCreatedAt, updated_at: originalCreatedAt });
    }
    const listed = await call('/api/cloud-cycles?page=0', env);
    const firstPage = await listed.json();
    assert.equal(firstPage.cycles.length, 10);
    assert.equal(firstPage.nextPage, 1);
    const secondPage = await call('/api/cloud-cycles?page=1', env);
    const secondBody = await secondPage.json();
    assert.equal(secondBody.cycles.length, 2);
    assert.equal(secondBody.nextPage, null);
    const saved = [...firstPage.cycles, ...secondBody.cycles].find((item) => item.id === 'cycle-1');
    assert.equal(saved.label, 'Afternoon');
    assert.equal(saved.createdAt, originalCreatedAt);
    const remove = await call('/api/cloud-cycles/cycle-1', env, { method: 'DELETE' });
    assert.equal(remove.status, 200);
    const missing = await call('/api/cloud-cycles/cycle-1', env, { method: 'DELETE' });
    assert.equal(missing.status, 404);
  });
});

test('lapsed premium keeps cloud cycle reads and deletes but refuses rename and save', async () => {
  const db = new D1Mock();
  db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
  const env = createEnv(db);
  const cycle = { id: 'cycle-lapsed', label: 'Morning', cycleDate: '2026-10-15', metadata: clientCycleMetadata({ id: 'cycle-lapsed' }), payloadJson: '{}' };
  await withClerkFetch(async () => {
    assert.equal((await call('/api/cloud-cycles', env, { method: 'POST', body: cycle })).status, 200);
    db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: false }));
    const renamed = await call('/api/cloud-cycles/cycle-lapsed', env, { method: 'PATCH', body: { label: 'Renamed' } });
    assert.equal(renamed.status, 403);
    assert.equal(db.cloudCycles.get('user_beta_test:cycle-lapsed').label, 'Morning');
    const blockedSave = await call('/api/cloud-cycles', env, { method: 'POST', body: { ...cycle, label: 'Afternoon' } });
    assert.equal(blockedSave.status, 403);
    assert.equal((await call('/api/cloud-cycles/cycle-lapsed', env)).status, 200);
    assert.equal((await call('/api/cloud-cycles/cycle-lapsed', env, { method: 'DELETE' })).status, 200);
  });
});

test('cloud cycle routes hide another account records and require sign-in', async () => {
  const db = new D1Mock();
  db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
  db.cloudCycles.set('other-user:private-cycle', { id: 'private-cycle', user_id: 'other-user', label: 'Private', cycle_date: '2026-10-15', metadata_json: '{}', payload_json: '{}', payload_bytes: 2, created_at: '', updated_at: '' });
  const env = createEnv(db);
  await withClerkFetch(async () => {
    const listed = await call('/api/cloud-cycles', env);
    assert.equal(listed.status, 200);
    assert.deepStrictEqual((await listed.json()).cycles, []);
    for (const [path, method] of [['/api/cloud-cycles/private-cycle', 'GET'], ['/api/cloud-cycles/private-cycle', 'PATCH'], ['/api/cloud-cycles/private-cycle', 'DELETE']]) {
      const response = await call(path, env, { method, ...(method === 'PATCH' ? { body: { label: 'Changed' } } : {}) });
      assert.equal(response.status, 404, `${method} ${path}`);
    }
    for (const [path, method] of [['/api/cloud-cycles', 'GET'], ['/api/cloud-cycles/private-cycle', 'GET'], ['/api/cloud-cycles/private-cycle', 'PATCH'], ['/api/cloud-cycles/private-cycle', 'DELETE']]) {
      const response = await call(path, env, { method, authenticated: false, ...(method === 'PATCH' ? { body: { label: 'Changed' } } : {}) });
      assert.equal(response.status, 401, `signed out ${method} ${path}`);
    }
  });
});

const cloudCycleQuotaDatabase = (count = 100, { migrationImport = 0 } = {}) => {
  const db = new D1Mock();
  db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
  for (let index = 0; index < count; index += 1) {
    const id = `existing-${index}`;
    db.cloudCycles.set(`user_beta_test:${id}`, {
      id, user_id: 'user_beta_test', label: id, cycle_date: '2026-10-15', metadata_json: '{}',
      payload_json: '{}', payload_bytes: 2, migration_import: migrationImport, created_at: '', updated_at: '',
    });
  }
  return db;
};

test('cloud cycle quota check rejects writes at the limit', async () => {
  const db = cloudCycleQuotaDatabase();
  await withClerkFetch(async () => {
    const response = await call('/api/cloud-cycles', createEnv(db), { method: 'POST', body: {
      id: 'new-cycle', label: 'New', cycleDate: '2026-10-15', metadata: clientCycleMetadata({ id: 'new-cycle', label: 'New' }), payloadJson: '{}',
    } });
    assert.equal(response.status, 409);
  });
});

test('cloud cycle update-only writes return not found before checking quota', async () => {
  const db = cloudCycleQuotaDatabase();
  await withClerkFetch(async () => {
    const updated = await call('/api/cloud-cycles', createEnv(db), { method: 'POST', body: {
      id: 'existing-0', label: 'Updated', cycleDate: '2026-10-15', metadata: clientCycleMetadata({ id: 'existing-0', label: 'Updated' }), payloadJson: '{}', updateOnly: true,
    } });
    assert.equal(updated.status, 200);
    assert.equal(db.cloudCycles.size, 100);
    assert.equal(db.cloudCycles.get('user_beta_test:existing-0').label, 'Updated');

    const response = await call('/api/cloud-cycles', createEnv(db), { method: 'POST', body: {
      id: 'deleted-cycle', label: 'Deleted', cycleDate: '2026-10-15', metadata: clientCycleMetadata({ id: 'deleted-cycle', label: 'Deleted' }), payloadJson: '{}', updateOnly: true,
    } });
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: 'Cloud cycle not found.' });
    assert.equal(db.cloudCycles.size, 100);
  });
});

test('cloud cycle update-only writes do not recreate deleted cycles when below quota', async () => {
  const db = cloudCycleQuotaDatabase(1);
  await withClerkFetch(async () => {
    const removed = await call('/api/cloud-cycles/existing-0', createEnv(db), { method: 'DELETE' });
    assert.equal(removed.status, 200);
    assert.equal(db.cloudCycles.size, 0);

    const staleUpdate = await call('/api/cloud-cycles', createEnv(db), { method: 'POST', body: {
      id: 'existing-0', label: 'Stale', cycleDate: '2026-10-15', metadata: clientCycleMetadata({ id: 'existing-0', label: 'Stale' }), payloadJson: '{}', updateOnly: true,
    } });
    assert.equal(staleUpdate.status, 404);
    assert.deepEqual(await staleUpdate.json(), { error: 'Cloud cycle not found.' });
    assert.equal(db.cloudCycles.size, 0);
  });
});

test('migrated cloud cycles count toward the new-write quota but keep their records usable', async () => {
  const db = cloudCycleQuotaDatabase(150, { migrationImport: 1 });
  await withClerkFetch(async () => {
    const blocked = await call('/api/cloud-cycles', createEnv(db), { method: 'POST', body: {
      id: 'new-after-migration', label: 'New', cycleDate: '2026-10-15', metadata: clientCycleMetadata({ id: 'new-after-migration', label: 'New' }), payloadJson: '{}',
    } });
    assert.equal(blocked.status, 409);
    assert.equal(db.cloudCycles.has('user_beta_test:new-after-migration'), false);

    const updated = await call('/api/cloud-cycles', createEnv(db), { method: 'POST', body: {
      id: 'existing-0', label: 'Updated', cycleDate: '2026-10-15', metadata: clientCycleMetadata({ id: 'existing-0', label: 'Updated' }), payloadJson: '{}', updateOnly: true,
    } });
    assert.equal(updated.status, 200);
    const renamed = await call('/api/cloud-cycles/existing-1', createEnv(db), { method: 'PATCH', body: { label: 'Renamed' } });
    assert.equal(renamed.status, 200);
    const removed = await call('/api/cloud-cycles/existing-2', createEnv(db), { method: 'DELETE' });
    assert.equal(removed.status, 200);
    assert.equal(db.cloudCycles.size, 149);
  });
});

test('cloud cycle quota is per workspace: Severe filling up does not block another workspace', async () => {
  const db = cloudCycleQuotaDatabase();
  await withClerkFetch(async () => {
    const otherWorkspace = await call('/api/cloud-cycles', createEnv(db), { method: 'POST', body: {
      id: 'mesoscale-cycle', label: 'Mesoscale', cycleDate: '2026-10-15', metadata: clientCycleMetadata({ id: 'mesoscale-cycle', label: 'Mesoscale', workspaceId: 'mesoscale' }), payloadJson: '{}',
    } });
    assert.equal(otherWorkspace.status, 200);

    const severe = await call('/api/cloud-cycles', createEnv(db), { method: 'POST', body: {
      id: 'severe-over', label: 'Severe', cycleDate: '2026-10-15', metadata: clientCycleMetadata({ id: 'severe-over', label: 'Severe' }), payloadJson: '{}',
    } });
    assert.equal(severe.status, 409);
  });
});

test('an existing cycle cannot move to another workspace, even as an update-only save', async () => {
  const db = cloudCycleQuotaDatabase(1);
  await withClerkFetch(async () => {
    for (const updateOnly of [false, true]) {
      const response = await call('/api/cloud-cycles', createEnv(db), { method: 'POST', body: {
        id: 'existing-0', label: 'Moved', cycleDate: '2026-10-15', metadata: clientCycleMetadata({ id: 'existing-0', label: 'Moved', workspaceId: 'mesoscale' }), payloadJson: '{}', updateOnly,
      } });
      assert.equal(response.status, 409);
      assert.deepEqual(await response.json(), { error: 'Cloud cycle belongs to another workspace.' });
    }
    assert.equal(db.cloudCycles.get('user_beta_test:existing-0').label, 'existing-0');
    assert.equal(JSON.parse(db.cloudCycles.get('user_beta_test:existing-0').metadata_json).workspaceId, undefined);
  });
});

for (const [name, workspaceId] of [['an unknown workspaceId', 'bogus'], ['a workspaceId that is not text', ['severe']]]) {
  test(`cloud cycle saves reject ${name}`, async () => {
    const db = new D1Mock();
    db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
    await withClerkFetch(async () => {
      const response = await call('/api/cloud-cycles', createEnv(db), { method: 'POST', body: {
        id: 'bad-workspace', label: 'Bad', cycleDate: '2026-10-15', metadata: clientCycleMetadata({ id: 'bad-workspace', label: 'Bad', workspaceId }), payloadJson: '{}',
      } });
      assert.equal(response.status, 400);
      assert.equal(db.cloudCycles.size, 0);
    });
  });
}

/** Creates an in-memory SQLite database with the real Worker migrations applied. */
async function createD1SQLite() {
  const sqlite = new DatabaseSync(':memory:');
  const [schema, workflowLimitMigration, cyclePayloadLimitMigration, deletedBillingMigration, tstmLockMigration, cycleWorkspaceQuotaMigration, customProductQuotaMigration, deletedSnapshotMigration, cycleMigratedQuotaMigration, workerSource] = await Promise.all([
    readFile(new URL('./migrations/0001_beta_auth_data.sql', import.meta.url), 'utf8'),
    readFile(new URL('./migrations/0002_workflow_payload_limit.sql', import.meta.url), 'utf8'),
    readFile(new URL('./migrations/0003_cloud_cycle_payload_bytes_limit.sql', import.meta.url), 'utf8'),
    readFile(new URL('./migrations/0004_deleted_account_billing.sql', import.meta.url), 'utf8'),
    readFile(new URL('./migrations/0005_tstm_status_sync_lock.sql', import.meta.url), 'utf8'),
    readFile(new URL('./migrations/0006_cloud_cycle_workspace_quota.sql', import.meta.url), 'utf8'),
    readFile(new URL('./migrations/0007_custom_product_quota_20.sql', import.meta.url), 'utf8'),
    readFile(new URL('./migrations/0008_deleted_snapshots.sql', import.meta.url), 'utf8'),
    readFile(new URL('./migrations/0013_cloud_cycle_migrated_quota.sql', import.meta.url), 'utf8'),
    readFile(new URL('./beta-clerk-d1-worker.mjs', import.meta.url), 'utf8'),
  ]);
  sqlite.exec(schema);
  sqlite.exec(workflowLimitMigration);
  sqlite.exec(cyclePayloadLimitMigration);
  sqlite.exec(deletedBillingMigration);
  sqlite.exec(tstmLockMigration);
  sqlite.exec(cycleWorkspaceQuotaMigration);
  sqlite.exec(customProductQuotaMigration);
  sqlite.exec(deletedSnapshotMigration);
  sqlite.exec(cycleMigratedQuotaMigration);
  return { sqlite, schema, workerSource, cycleWorkspaceQuotaMigration, cycleMigratedQuotaMigration, customProductQuotaMigration };
}

test('the D1 schema and Worker quota constants agree in SQLite', async () => {
  const { sqlite, schema, workerSource, cycleWorkspaceQuotaMigration, cycleMigratedQuotaMigration, customProductQuotaMigration } = await createD1SQLite();
  try {
    assert.equal(MAX_PRODUCT_METRIC_DAILY_EVENTS, 500);
    assert.match(workerSource, /from '\.\.\/server\/cloud-cycle-quota\.js'/);
    for (const cap of new Set(Object.values(CLOUD_CYCLE_QUOTA_BY_WORKSPACE))) {
      assert.ok(cycleWorkspaceQuotaMigration.includes(`>= ${cap}`), `cloud cycle SQL quota should remain ${cap}`);
      assert.ok(cycleMigratedQuotaMigration.includes(`>= ${cap}`), `migrated cloud cycle SQL quota should remain ${cap}`);
    }
    for (const [constant, limit] of [['MAX_CUSTOM_PRODUCTS', 20], ['MAX_USER_RECORDS', 200], ['MAX_WORKFLOW_RECORDS', 200], ['MAX_PRODUCT_METRIC_DAILY_EVENTS', MAX_PRODUCT_METRIC_DAILY_EVENTS]]) {
      assert.match(workerSource, new RegExp(`const ${constant} = ${limit};`));
      assert.match(`${schema}${customProductQuotaMigration}`, new RegExp(`>= ${limit}\\b`), `${constant} SQL quota should remain ${limit}`);
    }
    assert.doesNotThrow(() => sqlite.prepare(`SELECT (SELECT 1 FROM users LIMIT 1) AS users,
      (SELECT 1 FROM user_settings LIMIT 1) AS settings, (SELECT 1 FROM user_entitlements LIMIT 1) AS entitlements,
      (SELECT 1 FROM user_metrics LIMIT 1) AS metrics, (SELECT 1 FROM cloud_cycles LIMIT 1) AS cloud_cycles,
      (SELECT 1 FROM workflow_awareness LIMIT 1) AS awareness, (SELECT 1 FROM custom_products LIMIT 1) AS products,
      (SELECT 1 FROM user_records LIMIT 1) AS records, (SELECT 1 FROM stripe_events LIMIT 1) AS stripe_events,
      (SELECT 1 FROM deleted_account_billing LIMIT 1) AS deleted_account_billing,
      (SELECT 1 FROM tstm_status_sync_locks LIMIT 1) AS tstm_status_sync_locks`).get());
  } finally { sqlite.close(); }
});

test('the D1 cloud-cycle trigger caps each workspace separately', async () => {
  const { sqlite } = await createD1SQLite();
  try {
    sqlite.prepare('INSERT INTO users (clerk_id, email, email_verified, created_at, updated_at) VALUES (?, ?, 1, ?, ?)')
      .run('user_caps', 'caps@example.com', '2026-10-15', '2026-10-15');
    const insertCycle = sqlite.prepare(`INSERT INTO cloud_cycles
      (id, user_id, label, cycle_date, metadata_json, payload_json, payload_bytes, created_at, updated_at)
      VALUES (?, 'user_caps', 'cycle', '2026-10-15', ?, '{}', 2, 'created', 'updated')`);
    for (let index = 0; index < 100; index += 1) insertCycle.run(`winter-${index}`, '{"workspaceId":"winter"}');
    assert.throws(() => insertCycle.run('winter-over', '{"workspaceId":"winter"}'), /cloud_cycle_quota_reached/);
    assert.doesNotThrow(() => insertCycle.run('severe-legacy', '{}'));
    assert.doesNotThrow(() => insertCycle.run('severe-explicit', '{"workspaceId":"severe"}'));
  } finally { sqlite.close(); }
});

test('migrated cloud cycles fill the severe new-write cap, and the import itself can go above it', async () => {
  const { sqlite } = await createD1SQLite();
  try {
    sqlite.prepare('INSERT INTO users (clerk_id, email, email_verified, migration_status, created_at, updated_at) VALUES (?, ?, 1, ?, ?, ?)')
      .run('user_migrated', 'migrated@example.com', 'migrating', '2026-10-15', '2026-10-15');
    const importCycle = sqlite.prepare(`INSERT INTO cloud_cycles
      (id, user_id, label, cycle_date, metadata_json, payload_json, payload_bytes, migration_import, created_at, updated_at)
      VALUES (?, 'user_migrated', 'cycle', '2026-10-15', '{}', '{}', 2, 1, 'created', 'updated')`);
    for (let index = 0; index < 150; index += 1) assert.doesNotThrow(() => importCycle.run(`import-${index}`));
    const newSevere = sqlite.prepare(`INSERT INTO cloud_cycles
      (id, user_id, label, cycle_date, metadata_json, payload_json, payload_bytes, created_at, updated_at)
      VALUES ('new-severe', 'user_migrated', 'cycle', '2026-10-15', '{}', '{}', 2, 'created', 'updated')`);
    assert.throws(() => newSevere.run(), /cloud_cycle_quota_reached/);
    const newWinter = sqlite.prepare(`INSERT INTO cloud_cycles
      (id, user_id, label, cycle_date, metadata_json, payload_json, payload_bytes, created_at, updated_at)
      VALUES ('new-winter', 'user_migrated', 'cycle', '2026-10-15', '{"workspaceId":"winter"}', '{}', 2, 'created', 'updated')`);
    assert.doesNotThrow(() => newWinter.run());
  } finally { sqlite.close(); }
});

/** Verifies cloud_cycles upsert, updateOnly guard, createdAt preservation, and quota triggers in SQLite. */
function assertCloudCycleSqliteWrites(sqlite) {
  const workspaceSql = "COALESCE(json_extract(metadata_json, '$.workspaceId'), 'severe')";
  const cycleWrite = sqlite.prepare(`INSERT INTO cloud_cycles
    (id, user_id, label, cycle_date, metadata_json, payload_json, payload_bytes, created_at, updated_at)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM cloud_cycles WHERE user_id = ? AND id = ? AND ${workspaceSql} = ?)
      OR (? = 0 AND NOT EXISTS (SELECT 1 FROM cloud_cycles WHERE user_id = ? AND id = ?)
        AND (SELECT COUNT(*) FROM cloud_cycles WHERE user_id = ? AND ${workspaceSql} = ?) < ?)
    ON CONFLICT(user_id, id) DO UPDATE SET label = excluded.label, cycle_date = excluded.cycle_date,
      metadata_json = json_set(excluded.metadata_json, '$.createdAt', COALESCE(json_extract(cloud_cycles.metadata_json, '$.createdAt'), json_extract(excluded.metadata_json, '$.createdAt'))),
      payload_json = excluded.payload_json, payload_bytes = excluded.payload_bytes, updated_at = excluded.updated_at`);
  const runCycleWrite = (id, limit, { metadataJson = '{}', createdAt = 'created', updatedAt = 'updated', updateOnly = 0 } = {}) =>
    cycleWrite.run(id, 'user_sqlite', id, '2026-10-15', metadataJson, '{}', 2, createdAt, updatedAt,
      'user_sqlite', id, 'severe', updateOnly, 'user_sqlite', id, 'user_sqlite', 'severe', limit);
  const countUserCycles = () => sqlite.prepare('SELECT COUNT(*) AS count FROM cloud_cycles WHERE user_id = ?').get('user_sqlite').count;

  runCycleWrite('cycle-1', 1, {
    metadataJson: JSON.stringify({ createdAt: '2026-10-15T00:00:00.000Z', updatedAt: '2026-10-15T00:00:00.000Z' }),
    createdAt: '2026-10-15T00:00:00.000Z',
    updatedAt: '2026-10-15T00:00:00.000Z',
  });
  assert.equal(countUserCycles(), 1);
  assert.equal(runCycleWrite('cycle-missing', 10, { updateOnly: 1 }).changes, 0);
  assert.equal(countUserCycles(), 1);
  const existingUpdateOnly = runCycleWrite('cycle-1', 1, {
    metadataJson: JSON.stringify({ createdAt: '2026-10-15T05:00:00.000Z', updatedAt: '2026-10-15T05:00:00.000Z' }),
    createdAt: '2026-10-15T05:00:00.000Z',
    updatedAt: '2026-10-15T05:00:00.000Z',
    updateOnly: 1,
  });
  assert.equal(existingUpdateOnly.changes, 1);
  const updatedRow = sqlite.prepare('SELECT created_at, updated_at, metadata_json FROM cloud_cycles WHERE user_id = ? AND id = ?').get('user_sqlite', 'cycle-1');
  assert.equal(updatedRow.created_at, '2026-10-15T00:00:00.000Z');
  assert.equal(updatedRow.updated_at, '2026-10-15T05:00:00.000Z');
  assert.equal(JSON.parse(updatedRow.metadata_json).createdAt, '2026-10-15T00:00:00.000Z');
  assert.equal(runCycleWrite('cycle-2', 1).changes, 0);
  assert.equal(countUserCycles(), 1);
  const directCycle = sqlite.prepare(`INSERT INTO cloud_cycles
    (id, user_id, label, cycle_date, metadata_json, payload_json, payload_bytes, created_at, updated_at)
    VALUES (?, ?, ?, ?, '{}', '{}', 2, 'created', 'updated')`);
  for (let index = 1; index < 100; index += 1) directCycle.run(`cycle-${index + 1}`, 'user_sqlite', 'cycle', '2026-10-15');
  assert.throws(() => directCycle.run('cycle-over-limit', 'user_sqlite', 'cycle', '2026-10-15'), /cloud_cycle_quota_reached/);
  assert.throws(() => sqlite.prepare('UPDATE cloud_cycles SET payload_bytes = ? WHERE user_id = ? AND id = ?').run(750001, 'user_sqlite', 'cycle-1'), /cloud_cycle_too_large/);
}

test('D1 capacity and merge SQL execute against SQLite', async () => {
  const { sqlite } = await createD1SQLite();
  try {
    sqlite.prepare('INSERT INTO users (clerk_id, email, email_verified, created_at, updated_at) VALUES (?, ?, 1, ?, ?)')
      .run('user_sqlite', 'sqlite@example.com', '2026-10-15', '2026-10-15');
    const oversizedCyclePayload = 'x'.repeat(750_001);
    assert.throws(() => sqlite.prepare(`INSERT INTO cloud_cycles
      (id, user_id, label, cycle_date, metadata_json, payload_json, payload_bytes, created_at, updated_at)
      VALUES ('oversized', 'user_sqlite', 'cycle', '2026-10-15', '{}', ?, 1, 'created', 'updated')`).run(oversizedCyclePayload), /cloud_cycle_too_large/);
    sqlite.prepare('INSERT INTO users (clerk_id, email, email_verified, migration_status, created_at, updated_at) VALUES (?, ?, 1, ?, ?, ?)')
      .run('user_migrating', 'migrating@example.com', 'migrating', '2026-10-15', '2026-10-15');
    const importCycle = sqlite.prepare(`INSERT INTO cloud_cycles
      (id, user_id, label, cycle_date, metadata_json, payload_json, payload_bytes, migration_import, created_at, updated_at)
      VALUES (?, 'user_migrating', 'cycle', '2026-10-15', '{}', '{}', 2, 1, 'created', 'updated')`);
    for (let index = 0; index < 101; index += 1) importCycle.run(`import-${index}`);
    // Migrated rows count toward the new-write cap: a normal write is refused while the import itself is not.
    const concurrentNormalWrite = sqlite.prepare(`INSERT INTO cloud_cycles
      (id, user_id, label, cycle_date, metadata_json, payload_json, payload_bytes, created_at, updated_at)
      VALUES ('concurrent', 'user_migrating', 'cycle', '2026-10-15', '{}', '{}', 2, 'created', 'updated')`);
    assert.throws(() => concurrentNormalWrite.run(), /cloud_cycle_quota_reached/);
    assert.doesNotThrow(() => importCycle.run('import-over-limit'));

    const metricInsert = sqlite.prepare(`INSERT INTO product_metric_events (event_id, event_date, installation_id, event_type, user_id)
      VALUES (?, ?, ?, ?, ?)`);
    for (let index = 0; index < 500; index += 1) {
      metricInsert.run(`event-${index}`, '2026-10-15', 'installation-123', 'account_signin', 'user_sqlite');
    }
    assert.throws(() => metricInsert.run('event-over-limit', '2026-10-15', 'installation-123', 'account_signin', 'user_sqlite'), /product_metric_daily_quota_reached/);

    sqlite.prepare(`INSERT INTO user_settings (user_id, data_json, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET data_json = json_patch(excluded.data_json, user_settings.data_json), updated_at = excluded.updated_at`)
      .run('user_sqlite', JSON.stringify({ theme: 'local' }), '2026-10-15');
    sqlite.prepare(`INSERT INTO user_settings (user_id, data_json, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET data_json = json_patch(excluded.data_json, user_settings.data_json), updated_at = excluded.updated_at`)
      .run('user_sqlite', JSON.stringify({ legacy: true, theme: 'legacy' }), '2026-10-15');
    assert.deepStrictEqual(JSON.parse(sqlite.prepare('SELECT data_json FROM user_settings WHERE user_id = ?').get('user_sqlite').data_json), { legacy: true, theme: 'local' });

    assertCloudCycleSqliteWrites(sqlite);

    const slots = Array.from({ length: 2 }, (_, index) => `('product-${String(index + 1).padStart(2, '0')}')`).join(', ');
    const insertSlot = sqlite.prepare(`WITH slots(slot_id) AS (VALUES ${slots})
      INSERT INTO custom_products (user_id, slot_id, product_id, data_json)
      SELECT ?, slots.slot_id, ?, ? FROM slots
      WHERE NOT EXISTS (SELECT 1 FROM custom_products WHERE user_id = ? AND slot_id = slots.slot_id)
        AND (SELECT COUNT(*) FROM custom_products WHERE user_id = ? AND migration_import = 0) < ?
      ORDER BY slots.slot_id LIMIT 1`);
    insertSlot.run('user_sqlite', 'one', '{}', 'user_sqlite', 'user_sqlite', 2);
    insertSlot.run('user_sqlite', 'two', '{}', 'user_sqlite', 'user_sqlite', 2);
    assert.equal(insertSlot.run('user_sqlite', 'three', '{}', 'user_sqlite', 'user_sqlite', 2).changes, 0);
    const directProduct = sqlite.prepare('INSERT INTO custom_products (user_id, slot_id, product_id, data_json) VALUES (?, ?, ?, ?)');
    for (let index = 2; index < 20; index += 1) directProduct.run('user_sqlite', `product-${index + 1}`, `product-${index + 1}`, '{}');
    assert.throws(() => directProduct.run('user_sqlite', 'product-21', 'product-21', '{}'), /custom_product_quota_reached/);

    const recordWrite = sqlite.prepare(`INSERT INTO user_records (user_id, record_type, record_id, data_json, created_at, updated_at)
      SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM user_records WHERE user_id = ? AND record_type = ? AND record_id = ?)
        OR (SELECT COUNT(*) FROM user_records WHERE user_id = ? AND record_type = ?) < ?
      ON CONFLICT(user_id, record_type, record_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`);
    const runRecordWrite = (id) => recordWrite.run('user_sqlite', 'forecast', id, '{}', 'created', 'updated', 'user_sqlite', 'forecast', id, 'user_sqlite', 'forecast', 200);
    assert.equal(runRecordWrite('forecast-save').changes, 1);
    assert.equal(runRecordWrite('forecast-save').changes, 1);
    const directRecord = sqlite.prepare(`INSERT INTO user_records (user_id, record_type, record_id, data_json, created_at, updated_at) VALUES (?, ?, ?, '{}', 'created', 'updated')`);
    for (let index = 0; index < 199; index += 1) directRecord.run('user_sqlite', 'forecast', `forecast-${index}`);
    assert.equal(runRecordWrite('forecast-over-limit').changes, 0);
    assert.throws(() => directRecord.run('user_sqlite', 'forecast', 'forecast-over-limit'), /user_record_quota_reached/);

    const awarenessWrite = sqlite.prepare('INSERT INTO workflow_awareness (user_id, cycle_id, data_json) VALUES (?, ?, ?)');
    for (let index = 0; index < 200; index += 1) awarenessWrite.run('user_sqlite', `cycle-${index}`, '{}');
    assert.throws(() => awarenessWrite.run('user_sqlite', 'cycle-over-limit', '{}'), /workflow_awareness_quota_reached/);
    assert.throws(() => awarenessWrite.run('user_sqlite', 'oversized', JSON.stringify({ value: 'x'.repeat(750_001) })), /workflow_awareness_too_large/);

    const insertMetric = sqlite.prepare('INSERT INTO product_metric_events (event_id, event_date, installation_id, event_type, user_id) VALUES (?, ?, ?, ?, ?)');
    const today = new Date().toISOString().slice(0, 10);
    insertMetric.run('evt-1', today, 'install-1', 'cloud_cycle_saved', 'user_sqlite');
    insertMetric.run('evt-2', today, 'install-1', 'cloud_cycle_saved', 'user_sqlite');
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM product_metric_events').get().count, 502);
    const reportRows = sqlite.prepare(`SELECT event_date AS date, COUNT(DISTINCT CASE WHEN event_type NOT IN ('upgrades', 'cancellations') THEN installation_id END) AS activeDevices,
      COUNT(DISTINCT user_id) AS activeSignedInAccounts,
      SUM(CASE WHEN event_type = 'account_signup' THEN 1 ELSE 0 END) AS signups,
      SUM(CASE WHEN event_type = 'account_signin' THEN 1 ELSE 0 END) AS signIns,
      SUM(CASE WHEN event_type = 'upgrades' THEN 1 ELSE 0 END) AS upgrades,
      SUM(CASE WHEN event_type = 'cancellations' THEN 1 ELSE 0 END) AS cancellations,
      SUM(CASE WHEN event_type IN ('cloud_cycle_saved', 'cycle_saved') THEN 1 ELSE 0 END) AS cloudSaves,
      SUM(CASE WHEN event_type = 'cloud_cycle_loaded' THEN 1 ELSE 0 END) AS cloudLoads
      FROM product_metric_events WHERE event_date >= date('now', ?) GROUP BY event_date ORDER BY event_date ASC`).all('-30 days');
    assert.equal(reportRows.at(-1).activeDevices, 1);
    assert.equal(reportRows.at(-1).activeSignedInAccounts, 1);
    assert.equal(reportRows.at(-1).cloudSaves, 2);

    sqlite.prepare('INSERT INTO user_entitlements (user_id, data_json, updated_at) VALUES (?, ?, ?)')
      .run('user_sqlite', JSON.stringify({ billingStatus: 'active' }), today);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM user_entitlements WHERE json_extract(data_json, '$.billingStatus') IN ('active', 'trialing')").get().count, 1);

    sqlite.prepare('INSERT INTO stripe_events (event_id, processed_at, status) VALUES (?, ?, ?)').run('evt-pending', today, 'processing');
    sqlite.prepare('UPDATE stripe_events SET status = ?, processed_at = ? WHERE event_id = ?').run('completed', today, 'evt-pending');
    assert.equal(sqlite.prepare('SELECT status FROM stripe_events WHERE event_id = ?').get('evt-pending').status, 'completed');
  } finally {
    sqlite.close();
  }
});

test('workflow awareness rejects invalid and over-quota writes and returns persisted envelopes', async () => {
  const db = new D1Mock();
  await withClerkFetch(async () => {
    const invalid = await call('/api/workflow-awareness', createEnv(db), {
      method: 'PUT', body: { record: { metadata: { cycleId: '' } } },
    });
    assert.equal(invalid.status, 400);
    const record = clientWorkflowRecord({ metadata: { cycleId: ' cycle-1 ' } });
    const saved = await call('/api/workflow-awareness', createEnv(db), { method: 'PUT', body: { record } });
    assert.equal(saved.status, 200);
    const wrongAccount = await call('/api/workflow-awareness?userId=another-user', createEnv(db));
    assert.equal(wrongAccount.status, 403);
    const list = await call('/api/workflow-awareness', createEnv(db));
    assert.deepStrictEqual((await list.json()).records, [clientWorkflowRecord({ metadata: { cycleId: 'cycle-1' } })]);
    const invalidDelete = await call('/api/workflow-awareness/%2F', createEnv(db), { method: 'DELETE' });
    assert.equal(invalidDelete.status, 400);
    const deleteCycle = await call('/api/workflow-awareness/cycle-1', createEnv(db), { method: 'DELETE' });
    assert.equal(deleteCycle.status, 200);
    for (let index = 1; index <= 200; index += 1) {
      db.workflowAwareness.set(`user_beta_test:cycle-${index}`, { user_id: 'user_beta_test', cycle_id: `cycle-${index}`, data_json: '{}' });
    }
    const lastPage = await call('/api/workflow-awareness?page=19', createEnv(db));
    const lastPageBody = await lastPage.json();
    assert.equal(lastPageBody.records.length, 10);
    assert.equal(lastPageBody.nextPage, 20);
    const emptyPage = await call('/api/workflow-awareness?page=20', createEnv(db));
    assert.deepStrictEqual(await emptyPage.json(), { records: [], nextPage: null });
    const overQuota = await call('/api/workflow-awareness', createEnv(db), {
      method: 'PUT', body: { record: clientWorkflowRecord({ metadata: { cycleId: 'cycle-over-limit' } }) },
    });
    assert.equal(overQuota.status, 409);
    const updateExisting = await call('/api/workflow-awareness', createEnv(db), { method: 'PUT', body: { record } });
    assert.equal(updateExisting.status, 200);
  });
});

test('workflow awareness list does not expose another account records', async () => {
  const db = new D1Mock();
  db.workflowAwareness.set('other-user:private-cycle', { user_id: 'other-user', cycle_id: 'private-cycle', data_json: JSON.stringify(clientWorkflowRecord({ metadata: { cycleId: 'private-cycle' } })) });
  await withClerkFetch(async () => {
    const response = await call('/api/workflow-awareness', createEnv(db));
    assert.equal(response.status, 200);
    assert.deepStrictEqual((await response.json()).records, []);
  });
});

const putWorkflowRecord = (db, record) => call('/api/workflow-awareness', createEnv(db), { method: 'PUT', body: { record } });

test('workflow awareness accepts the client envelope and refuses envelope and metadata keys the Firestore rule rejects', async () => {
  const db = new D1Mock();
  await withClerkFetch(async () => {
    const saved = await putWorkflowRecord(db, clientWorkflowRecord());
    assert.equal(saved.status, 200);
    const refused = [
      clientWorkflowRecord({ envelope: { consentVersion: 2 }, metadata: { cycleId: 'cycle-refused' } }),
      clientWorkflowRecord({ envelope: { consentVersion: '1' }, metadata: { cycleId: 'cycle-refused' } }),
      clientWorkflowRecord({ envelope: { schemaVersion: 2 }, metadata: { cycleId: 'cycle-refused' } }),
      clientWorkflowRecord({ envelope: { extraTopLevel: true }, metadata: { cycleId: 'cycle-refused' } }),
      clientWorkflowRecord({ metadata: { cycleId: 'cycle-refused', forecastText: 'private draft' } }),
      { consentVersion: 1, metadata: clientWorkflowRecord({ metadata: { cycleId: 'cycle-refused' } }).metadata },
      { schemaVersion: 1, metadata: clientWorkflowRecord({ metadata: { cycleId: 'cycle-refused' } }).metadata },
    ];
    const missingWorkflowId = clientWorkflowRecord({ metadata: { cycleId: 'cycle-refused' } });
    delete missingWorkflowId.metadata.workflowId;
    refused.push(missingWorkflowId);
    for (const record of refused) {
      const response = await putWorkflowRecord(db, record);
      assert.equal(response.status, 400, JSON.stringify(record));
    }
    assert.equal(db.workflowAwareness.size, 1);
  });
});

test('workflow awareness accepts every rule status and refuses out-of-enum statuses and malformed outlook versions', async () => {
  const db = new D1Mock();
  await withClerkFetch(async () => {
    const accepted = clientWorkflowRecord({
      metadata: {
        cycleId: 'cycle-all-statuses',
        status: 'completed-with-omissions',
        outlookVersions: [{ version: 32, status: 'omitted', derivedFrom: 31, createdAt: '2026-12-22T12:00:00.000Z' }],
      },
    });
    assert.equal((await putWorkflowRecord(db, accepted)).status, 200);
    const withMetadata = (metadata) => clientWorkflowRecord({ metadata: { cycleId: 'cycle-refused', ...metadata } });
    const createdAt = '2026-12-22T12:00:00.000Z';
    const version = (overrides) => ({ version: 1, status: 'in-progress', createdAt, ...overrides });
    const refused = [
      withMetadata({ status: 'done' }),
      withMetadata({ status: 'Completed' }),
      withMetadata({ outlookVersions: 'not-a-list' }),
      withMetadata({ outlookVersions: Array.from({ length: 33 }, () => version()) }),
      withMetadata({ outlookVersions: [version({ version: 0 })] }),
      withMetadata({ outlookVersions: [version({ version: 1.5 })] }),
      withMetadata({ outlookVersions: [version({ version: 33 })] }),
      withMetadata({ outlookVersions: [version({ status: 'done' })] }),
      withMetadata({ outlookVersions: [version({ forecastText: 'private draft' })] }),
      withMetadata({ outlookVersions: [{ version: 1, status: 'in-progress' }] }),
      withMetadata({ outlookVersions: [version({ derivedFrom: 0 })] }),
      withMetadata({ outlookVersions: [version({ derivedFrom: 33 })] }),
      withMetadata({ outlookVersions: [null] }),
    ];
    for (const record of refused) {
      const response = await putWorkflowRecord(db, record);
      assert.equal(response.status, 400, JSON.stringify(record.metadata.status ?? record.metadata.outlookVersions));
    }
    assert.equal(db.workflowAwareness.size, 1);
    assert.equal(db.workflowAwareness.has('user_beta_test:cycle-refused'), false);
  });
});

test('workflow awareness accepts maximum string lengths and refuses empty or oversized workflow strings', async () => {
  const db = new D1Mock();
  await withClerkFetch(async () => {
    const atLimit = clientWorkflowRecord({
      metadata: {
        cycleId: 'c'.repeat(128),
        workflowId: 'w'.repeat(128),
        cycleDate: 'd'.repeat(32),
        createdAt: 'a'.repeat(64),
        updatedAt: 'u'.repeat(64),
        outlookVersions: [{ version: 1, status: 'in-progress', createdAt: 'o'.repeat(64) }],
      },
    });
    assert.equal((await putWorkflowRecord(db, atLimit)).status, 200);
    const withMetadata = (metadata) => clientWorkflowRecord({ metadata: { cycleId: 'cycle-refused', ...metadata } });
    const refused = [
      withMetadata({ cycleId: 'x'.repeat(129) }),
      withMetadata({ workflowId: '' }),
      withMetadata({ workflowId: 'w'.repeat(129) }),
      withMetadata({ cycleDate: '' }),
      withMetadata({ cycleDate: 'd'.repeat(33) }),
      withMetadata({ createdAt: '' }),
      withMetadata({ createdAt: 'a'.repeat(65) }),
      withMetadata({ updatedAt: '' }),
      withMetadata({ updatedAt: 'u'.repeat(65) }),
      withMetadata({ outlookVersions: [{ version: 1, status: 'in-progress', createdAt: '' }] }),
      withMetadata({ outlookVersions: [{ version: 1, status: 'in-progress', createdAt: 'o'.repeat(65) }] }),
    ];
    for (const record of refused) {
      const response = await putWorkflowRecord(db, record);
      assert.equal(response.status, 400, JSON.stringify(record.metadata).slice(0, 120));
    }
    assert.equal(db.workflowAwareness.size, 1);
    assert.equal(db.workflowAwareness.has('user_beta_test:cycle-refused'), false);
  });
});

const putSettings = (db, settings) => call('/api/user/settings', createEnv(db), { method: 'PUT', body: { settings } });

test('account settings and entitlement reads require sign-in and return only the signed-in account', async () => {
  const db = new D1Mock();
  db.settings.set('user_beta_test', JSON.stringify({ darkMode: true }));
  db.settings.set('other-user', JSON.stringify({ darkMode: false }));
  db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: false, billingStatus: 'canceled' }));
  db.entitlements.set('other-user', JSON.stringify({ premiumActive: true, billingStatus: 'active' }));
  await withClerkFetch(async () => {
    for (const path of ['/api/user/settings', '/api/user/entitlement']) {
      const denied = await call(path, createEnv(db), { authenticated: false });
      assert.equal(denied.status, 401, path);
    }
    const settings = await call('/api/user/settings', createEnv(db));
    assert.deepStrictEqual((await settings.json()).settings, { darkMode: true });
    const entitlement = await call('/api/user/entitlement', createEnv(db));
    assert.deepStrictEqual((await entitlement.json()).entitlement, { premiumActive: false, billingStatus: 'canceled' });
  });
});

test('user settings refuse keys outside the Firestore settings allowlist and keep the stored document', async () => {
  const db = new D1Mock();
  await withClerkFetch(async () => {
    assert.equal((await putSettings(db, { darkMode: true })).status, 200);
    const refused = [
      { darkMode: false, localOnly: 'private' },
      { darkMode: false, forecastText: 'private draft' },
      { darkMode: false, monitorSettings: { radarSite: 'KTLX' }, extraNested: { deep: true } },
    ];
    for (const settings of refused) {
      const response = await putSettings(db, settings);
      assert.equal(response.status, 400, JSON.stringify(settings));
    }
    const read = await call('/api/user/settings', createEnv(db));
    assert.deepStrictEqual((await read.json()).settings, { darkMode: true });
  });
});

const validGhostOutlooks = { tornado: true, wind: false, hail: false, categorical: true, totalSevere: false, 'day4-8': false };

test('user settings accept valid scalar fields and refuse wrong types, enums and ghost outlook shapes', async () => {
  const db = new D1Mock();
  await withClerkFetch(async () => {
    const accepted = {
      darkMode: true, baseMapStyle: 'carto-light', stateBorders: false, counties: true,
      ghostOutlooks: validGhostOutlooks, defaultForecasterName: 'f'.repeat(200), forecastUiVariant: 'tabbed_toolbar',
    };
    assert.equal((await putSettings(db, accepted)).status, 200);
    const refused = [
      { darkMode: 'yes' },
      { stateBorders: 1 },
      { counties: null },
      { baseMapStyle: 'mapbox' },
      { baseMapStyle: 'carto-dark' },
      { defaultForecasterName: 'f'.repeat(201) },
      { defaultForecasterName: 42 },
      { forecastUiVariant: 'sidebar' },
      { ghostOutlooks: { ...validGhostOutlooks, extra: true } },
      { ghostOutlooks: { tornado: true, wind: false, hail: false, categorical: true, totalSevere: false } },
      { ghostOutlooks: { ...validGhostOutlooks, wind: 'yes' } },
      { ghostOutlooks: [true, false] },
    ];
    for (const settings of refused) {
      const response = await putSettings(db, settings);
      assert.equal(response.status, 400, JSON.stringify(settings));
    }
    const read = await call('/api/user/settings', createEnv(db));
    assert.deepStrictEqual((await read.json()).settings, accepted);
  });
});

// Mirrors DEFAULT_MONITOR_SETTINGS in src/monitor/types.ts, plus the mesoscale key the Clerk client sends.
const clientMonitorSettings = (overrides = {}) => ({
  radarMode: 'none', radarProduct: 'bref-qcd', radarSite: 'KTLX', radarOpacity: 0.72,
  satelliteProduct: 'none', satelliteOpacity: 0.68,
  outlookSource: { kind: 'current', id: 'current' }, outlookType: 'categorical',
  mapView: { center: [39.8283, -98.5795], zoom: 4 },
  animationEnabled: false, animationSpeedMs: 400,
  stormReportsEnabled: true, stormReportsFilterTornado: true, stormReportsFilterWind: true,
  stormReportsFilterHail: true, stormReportsMatchOutlookType: false,
  alertsEnabled: true, alertsOpacity: 0.55, alertsShowWatches: true, alertsShowWarnings: true, alertsShowAdvisories: false,
  referenceLayers: { spcMesoscaleDiscussionEnabled: false },
  mesoscale: { model: 'hrrr', layers: [{ id: 'mesoscale-layer', opacity: 0.75 }] },
  ...overrides,
});

test('user settings accept the monitor settings the Clerk client sends and refuse malformed monitor shapes', async () => {
  const db = new D1Mock();
  await withClerkFetch(async () => {
    const accepted = { darkMode: false, monitorSettings: clientMonitorSettings({ radarSite: '' }) };
    assert.equal((await putSettings(db, accepted)).status, 200);
    const withMonitor = (overrides) => ({ monitorSettings: clientMonitorSettings(overrides) });
    const without = (key) => { const monitor = clientMonitorSettings(); delete monitor[key]; return { monitorSettings: monitor }; };
    const refused = [
      withMonitor({ extraMonitor: 1 }),
      without('radarSite'),
      withMonitor({ radarMode: 'cloud' }),
      withMonitor({ radarProduct: 'bad' }),
      withMonitor({ radarSite: 'KTLX1' }),
      withMonitor({ radarOpacity: 1.5 }),
      withMonitor({ radarOpacity: '0.5' }),
      withMonitor({ satelliteProduct: 'goes-x' }),
      withMonitor({ outlookSource: { kind: 'remote', id: 'x' } }),
      withMonitor({ outlookSource: { kind: 'current', id: 'x', extra: true } }),
      withMonitor({ outlookSource: { kind: 'current', id: 'x'.repeat(129) } }),
      withMonitor({ outlookType: 'totalSevere' }),
      withMonitor({ mapView: { center: [39.8, -98.5, 0], zoom: 4 } }),
      withMonitor({ mapView: { center: [39.8, -98.5], zoom: 1 } }),
      withMonitor({ mapView: { center: [91, -98.5], zoom: 4 } }),
      withMonitor({ mapView: { center: [39.8, -181], zoom: 4 } }),
      withMonitor({ animationSpeedMs: 100 }),
      withMonitor({ animationSpeedMs: 2001 }),
      withMonitor({ animationSpeedMs: 400.5 }),
      withMonitor({ stormReportsEnabled: 'yes' }),
      withMonitor({ alertsOpacity: 2 }),
      withMonitor({ referenceLayers: { spcMesoscaleDiscussionEnabled: false, extra: true } }),
      withMonitor({ mesoscale: { model: 'nam', layers: [] } }),
      withMonitor({ mesoscale: { model: 'hrrr', layers: [{ id: 'a', opacity: 0.5, extra: true }] } }),
      withMonitor({ mesoscale: { model: 'hrrr', layers: [{ id: 'a', opacity: 2 }] } }),
    ];
    for (const settings of refused) {
      const response = await putSettings(db, settings);
      assert.equal(response.status, 400, JSON.stringify(settings.monitorSettings).slice(0, 160));
    }
    const read = await call('/api/user/settings', createEnv(db));
    assert.deepStrictEqual((await read.json()).settings, accepted);
  });
});

test('user settings keep a stored legacy carto-dark basemap savable only while unchanged', async () => {
  const db = new D1Mock();
  db.settings.set('user_beta_test', JSON.stringify({ darkMode: false, baseMapStyle: 'carto-dark' }));
  await withClerkFetch(async () => {
    assert.equal((await putSettings(db, { darkMode: true, baseMapStyle: 'carto-dark' })).status, 200);
    assert.equal((await putSettings(db, { darkMode: true, baseMapStyle: 'osm' })).status, 200);
    assert.equal((await putSettings(db, { darkMode: true, baseMapStyle: 'carto-dark' })).status, 400);
  });
});

test('user settings refuse a new carto-dark basemap when nothing legacy is stored', async () => {
  const db = new D1Mock();
  await withClerkFetch(async () => {
    assert.equal((await putSettings(db, { darkMode: true, baseMapStyle: 'carto-dark' })).status, 400);
    db.settings.set('user_beta_test', JSON.stringify({ darkMode: false, baseMapStyle: 'osm' }));
    assert.equal((await putSettings(db, { darkMode: true, baseMapStyle: 'carto-dark' })).status, 400);
  });
});

test('user settings refuse cloudCycles writes like the Firestore rules, keeping the stored document', async () => {
  const db = new D1Mock();
  await withClerkFetch(async () => {
    assert.equal((await putSettings(db, { darkMode: true })).status, 200);
    const refused = [
      { darkMode: false, cloudCycles: { arbitrary: 'data' } },
      { darkMode: false, cloudCycles: null },
    ];
    for (const settings of refused) {
      assert.equal((await putSettings(db, settings)).status, 400, JSON.stringify(settings));
    }
    const read = await call('/api/user/settings', createEnv(db));
    assert.deepStrictEqual((await read.json()).settings, { darkMode: true });
  });
});

test('custom products validate IDs and support account-scoped CRUD with version checks', async () => {
  const db = new D1Mock();
  db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
  const env = createEnv(db);
  await withClerkFetch(async () => {
    const invalid = await call('/api/custom-products', env, { method: 'POST', body: {
      product: { id: '  ', userId: 'user_beta_test', version: 1 },
    } });
    assert.equal(invalid.status, 400);
    const create = await createProduct(env, hostedProduct({ id: 'product-1' }));
    assert.equal(create.status, 200, await create.clone().text());
    assert.equal((await create.json()).product.id, 'product-1');
    const update = await patchProduct(env, 'product-1', 1, hostedProduct({ version: 2, label: 'Updated', updatedAt: '2026-10-02T00:00:00.000Z' }));
    assert.equal(update.status, 200);
    const stale = await patchProduct(env, 'product-1', 1, hostedProduct({ version: 2, updatedAt: '2026-10-03T00:00:00.000Z' }));
    assert.equal(stale.status, 409);
    const invalidPatch = await patchProduct(env, 'product-1', 2, hostedProduct({ id: 'another-product', version: 3, updatedAt: '2026-10-03T00:00:00.000Z' }));
    assert.equal(invalidPatch.status, 400);
    const remove = await call('/api/custom-products/product-1', env, { method: 'DELETE', body: { expectedVersion: 2 } });
    assert.equal(remove.status, 200);
    assert.equal(db.customProducts.size, 0);
  });
});

test('custom product writes refuse lapsed premium while reads and deletes remain available', async () => {
  const db = new D1Mock();
  db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
  const env = createEnv(db);
  await withClerkFetch(async () => {
    assert.equal((await createProduct(env, hostedProduct())).status, 200);
    db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: false }));
    assert.equal((await createProduct(env, hostedProduct({ id: 'second-product' }))).status, 403);
    assert.equal((await patchProduct(env, 'product-1', 1, hostedProduct({ version: 2, updatedAt: '2026-10-02T00:00:00.000Z' }))).status, 403);
    const listed = await call('/api/custom-products', env);
    assert.equal(listed.status, 200);
    assert.match(await listed.text(), /"product-1"/);
    assert.equal((await call('/api/custom-products/product-1', env, { method: 'DELETE', body: { expectedVersion: 1 } })).status, 200);
  });
});

test('custom product creation retries a concurrent slot collision', async () => {
  const db = new D1Mock();
  db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
  db.failNextCustomProductSlotInsert = true;
  await withClerkFetch(async () => {
    const response = await createProduct(createEnv(db), hostedProduct({ id: 'race-product' }));
    assert.equal(response.status, 200);
    assert.equal(db.customProducts.get('user_beta_test:product-01')?.product_id, 'race-product');
  });
});

test('production configuration lets Premium users create and edit custom products and refuses other users', async () => {
  const production = parseJsonc(await readFile(new URL('./wrangler.production.clerk-d1.jsonc', import.meta.url), 'utf8'));
  const db = new D1Mock();
  const env = { ...createEnv(db), CUSTOM_PRODUCTS_HOSTED_ENABLED: production.vars.CUSTOM_PRODUCTS_HOSTED_ENABLED };
  await withClerkFetch(async () => {
    assert.equal((await createProduct(env, hostedProduct())).status, 403);
    db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: false }));
    assert.equal((await createProduct(env, hostedProduct())).status, 403);
    assert.equal(db.customProducts.size, 0);

    db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
    const created = await createProduct(env, hostedProduct());
    assert.equal(created.status, 200, await created.clone().text());
    const updated = await patchProduct(env, 'product-1', 1, hostedProduct({ version: 2, label: 'Updated', updatedAt: '2026-10-02T00:00:00.000Z' }));
    assert.equal(updated.status, 200, await updated.clone().text());

    db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: false }));
    assert.equal((await patchProduct(env, 'product-1', 2, hostedProduct({ version: 3, label: 'Refused', updatedAt: '2026-10-03T00:00:00.000Z' }))).status, 403);
    const listed = await call('/api/custom-products', env);
    assert.equal(listed.status, 200);
    assert.match(await listed.text(), /"Updated"/);
    assert.equal((await call('/api/custom-products/product-1', env, { method: 'DELETE', body: { expectedVersion: 2 } })).status, 200);
  });
});

test('hosted custom product writes fail closed unless CUSTOM_PRODUCTS_HOSTED_ENABLED is exactly true', async () => {
  const db = new D1Mock();
  db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
  await withClerkFetch(async () => {
    for (const value of [undefined, 'false', '1', 'TRUE', ' true']) {
      const env = { ...createEnv(db), CUSTOM_PRODUCTS_HOSTED_ENABLED: value };
      const response = await createProduct(env, hostedProduct());
      assert.equal(response.status, 503, `create with gate=${JSON.stringify(value)}`);
    }
    assert.equal(db.customProducts.size, 0);
    const enabledEnv = createEnv(db);
    assert.equal((await createProduct(enabledEnv, hostedProduct())).status, 200);
    const disabledEnv = { ...enabledEnv, CUSTOM_PRODUCTS_HOSTED_ENABLED: 'false' };
    assert.equal((await patchProduct(disabledEnv, 'product-1', 1, hostedProduct({ version: 2, label: 'Blocked', updatedAt: '2026-10-02T00:00:00.000Z' }))).status, 503);
    assert.equal((await call('/api/custom-products', disabledEnv)).status, 200);
    assert.equal((await call('/api/custom-products/product-1', disabledEnv, { method: 'DELETE', body: { expectedVersion: 1 } })).status, 200);
  });
});

test('hosted custom product create accepts client-shaped boundary values', async () => {
  const db = new D1Mock();
  db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
  const categories = Array.from({ length: 12 }, (_, order) => ({ ...hostedProduct().categories[0], id: `c${order}`, order }));
  await withClerkFetch(async () => {
    const response = await createProduct(createEnv(db), hostedProduct({ label: 'x'.repeat(64), description: 'd'.repeat(500), categories }));
    assert.equal(response.status, 200, await response.clone().text());
  });
});

test('hosted custom product create refuses payloads the Firestore rule refuses', async () => {
  const refused = [
    ['wrong schemaVersion', { schemaVersion: '2.0.0' }],
    ['missing schemaVersion', { schemaVersion: undefined }],
    ['empty label', { label: '' }],
    ['label over 64', { label: 'x'.repeat(65) }],
    ['description over 500', { description: 'd'.repeat(501) }],
    ['non-string description', { description: 42 }],
    ['no categories', { categories: [] }],
    ['13 categories', { categories: Array.from({ length: 13 }, (_, order) => ({ ...hostedProduct().categories[0], id: `c${order}`, order })) }],
    ['archived on create', { status: 'archived' }],
    ['unknown status', { status: 'draft' }],
    ['date-only createdAt', { createdAt: '2026-10-01' }],
    ['missing updatedAt', { updatedAt: undefined }],
    ['unknown key', { extra: true }],
    ['builtIn key', { builtIn: false }],
    ['id over 128', { id: 'x'.repeat(129) }],
  ];
  await withClerkFetch(async () => {
    for (const [name, override] of refused) {
      const db = new D1Mock();
      db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
      const response = await createProduct(createEnv(db), hostedProduct(override));
      assert.equal(response.status, 400, name);
      assert.equal(db.customProducts.size, 0, `${name} stored a row`);
    }
  });
});

test('hosted custom product updates refuse changes the Firestore rule refuses and leave the row unchanged', async () => {
  const T2 = '2026-10-02T00:00:00.000Z';
  const refused = [
    ['changed createdAt', { createdAt: '2026-09-01T00:00:00.000Z' }],
    ['changed owner', { userId: 'user_other' }],
    ['backward updatedAt', { updatedAt: '2026-09-30T00:00:00.000Z' }],
    ['equal updatedAt', { updatedAt: '2026-10-01T00:00:00.000Z' }],
    ['skipped version', { version: 3 }],
    ['empty label', { label: '' }],
    ['no categories', { categories: [] }],
    ['wrong schemaVersion', { schemaVersion: '2.0.0' }],
  ];
  await withClerkFetch(async () => {
    for (const [name, override] of refused) {
      const db = new D1Mock();
      db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
      const env = createEnv(db);
      assert.equal((await createProduct(env, hostedProduct())).status, 200);
      const response = await patchProduct(env, 'product-1', 1, hostedProduct({ version: 2, updatedAt: T2, ...override }));
      assert.equal(response.status, 400, name);
      assert.equal(storedProductVersion(db), 1, `${name} changed the row`);
    }
  });
});

test('archived hosted custom products are read-only except for status restore', async () => {
  const db = new D1Mock();
  db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
  const env = createEnv(db);
  await withClerkFetch(async () => {
    assert.equal((await createProduct(env, hostedProduct())).status, 200);
    const archive = await patchProduct(env, 'product-1', 1, hostedProduct({ status: 'archived', version: 2, updatedAt: '2026-10-02T00:00:00.000Z' }));
    assert.equal(archive.status, 200, await archive.clone().text());
    const editWhileArchived = await patchProduct(env, 'product-1', 2, hostedProduct({ status: 'archived', version: 3, label: 'Renamed', updatedAt: '2026-10-03T00:00:00.000Z' }));
    assert.equal(editWhileArchived.status, 400);
    const restore = await patchProduct(env, 'product-1', 2, hostedProduct({ status: 'active', version: 3, updatedAt: '2026-10-03T00:00:00.000Z' }));
    assert.equal(restore.status, 200, await restore.clone().text());
  });
});

test('billing checkout requires a configured public origin and builds a trusted return URL', async () => {
  const env = { ...createEnv(), STRIPE_SECRET_KEY: 'sk_test', STRIPE_PRICE_MONTHLY: 'price_monthly' };
  const originalFetch = globalThis.fetch;
  const urls = [];
  const bodies = [];
  globalThis.fetch = async (input, init) => {
    if (String(input).startsWith('https://api.clerk.com/v1/users/')) {
      return Response.json({ id: 'user_beta_test', first_name: 'Beta', primary_email_address_id: 'email_test', email_addresses: [{ id: 'email_test', email_address: 'test@example.com', verification: { status: 'verified' } }] });
    }
    urls.push(String(input));
    bodies.push(String(init?.body ?? ''));
    return Response.json({ url: 'https://checkout.stripe.test/session' });
  };
  try {
    const response = await call('/api/billing/checkout', env, { method: 'POST', body: { plan: 'monthly', trial: 'no_card' } });
    assert.equal(new URLSearchParams(bodies[0]).has('payment_method_collection'), false);
    assert.equal(new URLSearchParams(bodies[0]).has('subscription_data[trial_period_days]'), false);
    assert.equal(response.status, 200);
    assert.deepStrictEqual(await response.json(), { url: 'https://checkout.stripe.test/session' });
    assert.equal(urls.length, 1);
    assert.match(urls[0], /^https:\/\/api\.stripe\.com\/v1\/checkout\/sessions$/);
    assert.equal(new URLSearchParams(bodies[0]).get('allow_promotion_codes'), 'true');
    delete env.PUBLIC_ORIGIN;
    const unconfigured = await call('/api/billing/checkout', env, { method: 'POST', body: { plan: 'monthly' } });
    assert.equal(unconfigured.status, 503);
    assert.equal(urls.length, 1);
  } finally { globalThis.fetch = originalFetch; }
});

test('checkout refuses a new subscription while the account has a live one, pointing to Manage Subscription', async () => {
  for (const billingStatus of ['active', 'trialing', 'past_due', 'paused', 'unpaid', 'incomplete']) {
    const db = new D1Mock();
    db.entitlements.set('user_beta_test', JSON.stringify({ stripeCustomerId: 'cus_live', stripeSubscriptionId: 'sub_live', billingStatus, premiumActive: false }));
    const env = { ...createEnv(db), STRIPE_SECRET_KEY: 'sk_test', STRIPE_PRICE_MONTHLY: 'price_monthly' };
    const stripeCalls = [];
    __test.clearAuthCache();
    await withClerkFetch(async () => {
      const response = await call('/api/billing/checkout', env, { method: 'POST', body: { plan: 'monthly' } });
      assert.equal(response.status, 409, `${billingStatus}: ${await response.clone().text()}`);
      assert.match(await response.text(), /Manage Subscription/);
    }, (url) => {
      stripeCalls.push(url);
      return Response.json({ url: 'https://checkout.stripe.test/session' });
    });
    assert.deepEqual(stripeCalls, [], billingStatus);
  }
});

test('checkout still starts a subscription when the last one has ended or there is none', async () => {
  for (const entitlement of [{ stripeCustomerId: 'cus_old', stripeSubscriptionId: 'sub_old', billingStatus: 'canceled' }, { stripeCustomerId: 'cus_old', billingStatus: 'incomplete_expired' }, null]) {
    const db = new D1Mock();
    if (entitlement) db.entitlements.set('user_beta_test', JSON.stringify(entitlement));
    const env = { ...createEnv(db), STRIPE_SECRET_KEY: 'sk_test', STRIPE_PRICE_MONTHLY: 'price_monthly' };
    __test.clearAuthCache();
    await withClerkFetch(async () => {
      const response = await call('/api/billing/checkout', env, { method: 'POST', body: { plan: 'monthly' } });
      assert.equal(response.status, 200, await response.clone().text());
      assert.deepStrictEqual(await response.json(), { url: 'https://checkout.stripe.test/session' });
    }, () => Response.json({ url: 'https://checkout.stripe.test/session' }));
  }
});

test('trial Checkout asks Clerk users to verify an unverified email without calling Stripe', async () => {
  const env = { ...createEnv(), PREMIUM_TRIAL_ENABLED: 'true', STRIPE_SECRET_KEY: 'sk_test', STRIPE_PRICE_MONTHLY: 'price_monthly' };
  await withMockFetch(async () => {
    const response = await call('/api/billing/checkout', env, { method: 'POST', body: { plan: 'monthly', trial: 'no_card' } });
    assert.equal(response.status, 403);
    assert.match(await response.text(), /Verify your email/);
  }, (url) => url.startsWith('https://api.clerk.com/v1/users/') ? Response.json({
    primary_email_address_id: 'unverified',
    email_addresses: [{ id: 'unverified', email_address: 'test@example.com', verification: { status: 'unverified' } }],
  }) : undefined);
});

test('trial Checkout requires a verified Clerk email and forwards both card choices to Stripe', async () => {
  for (const [choice, collection] of [['no_card', 'if_required'], ['with_card', 'always']]) {
    const db = new D1Mock();
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec(await readFile(new URL('./migrations/0011_premium_trials.sql', import.meta.url), 'utf8'));
    const originalPrepare = db.prepare.bind(db);
    db.prepare = (query) => {
      if (!query.includes('premium_trials')) return originalPrepare(query);
      const statement = sqlite.prepare(query);
      return { bind: (...args) => ({
        run: () => statement.run(...args),
        all: () => ({ results: statement.all(...args) }),
      }) };
    };
    const env = { ...createEnv(db), PREMIUM_TRIAL_ENABLED: 'true', STRIPE_SECRET_KEY: 'sk_test', STRIPE_PRICE_MONTHLY: 'price_monthly' };
    __test.clearAuthCache();
    try {
      await withClerkFetch(() => withStripeFetch(async () => {
        const response = await call('/api/billing/checkout', env, { method: 'POST', body: { plan: 'monthly', trial: choice } });
        assert.equal(response.status, 200, await response.clone().text());
        assert.equal(sqlite.prepare('SELECT started_subscription FROM premium_trials').get().started_subscription, null);
        const trialId = sqlite.prepare('SELECT id FROM premium_trials').get().id;
        const subscription = {
          id: 'sub_trial', customer: 'cus_trial', status: 'trialing',
          trial_end: Math.floor(Date.now() / 1000) + 30 * 86400,
          metadata: { clerkId: 'user_beta_test', gfcTrial: trialId },
        };
        const now = Math.floor(Date.now() / 1000);
        const event = (suffix, status, created) => ({
          id: 'evt_trial_' + status, type: 'customer.subscription.' + suffix, created,
          data: { object: { ...subscription, status } },
        });
        env.STRIPE_WEBHOOK_SECRET = 'whsec_trial';
        assert.equal((await sendSignedStripeEvent(env, event('created', 'trialing', now))).status, 200);
        assert.equal(sqlite.prepare('SELECT started_subscription FROM premium_trials').get().started_subscription, 'sub_trial');
        assert.equal(JSON.parse(db.entitlements.get('user_beta_test')).billingStatus, 'trialing');
        assert.equal((await createProduct(env, hostedProduct())).status, 200);

        assert.equal((await sendSignedStripeEvent(env, event('paused', 'paused', now + 1))).status, 200);
        const paused = JSON.parse(db.entitlements.get('user_beta_test'));
        assert.equal(paused.billingStatus, 'paused');
        assert.equal(paused.premiumActive, false);
        assert.equal(sqlite.prepare('SELECT stage FROM premium_trial_reminders').get().stage, 'paused');
        assert.equal((await createProduct(env, hostedProduct({ id: 'second-product' }))).status, 403);
        const listed = await call('/api/custom-products', env);
        assert.equal(listed.status, 200);
        assert.match(await listed.text(), /"product-1"/);

        const repeated = await call('/api/billing/checkout', env, { method: 'POST', body: { plan: 'monthly', trial: choice } });
        assert.equal(repeated.status, 409);
        assert.match(await repeated.text(), /already used/);

      }, (_url, init) => {
        const params = new URLSearchParams(init.body);
        assert.equal(params.get('payment_method_collection'), collection);
        assert.equal(params.get('subscription_data[trial_period_days]'), '30');
        assert.equal(params.get('subscription_data[trial_settings][end_behavior][missing_payment_method]'), 'pause');
        return Response.json({ url: 'https://checkout.stripe.test/session' });
      }));
    } finally { sqlite.close(); }
  }
});

test('trial Checkout does not start a second subscription for a past_due account', async () => {
  for (const choice of ['no_card', 'with_card']) {
    const db = new D1Mock();
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec(await readFile(new URL('./migrations/0011_premium_trials.sql', import.meta.url), 'utf8'));
    const originalPrepare = db.prepare.bind(db);
    db.prepare = (query) => {
      if (!query.includes('premium_trials')) return originalPrepare(query);
      const statement = sqlite.prepare(query);
      return { bind: (...args) => ({
        run: () => statement.run(...args),
        all: () => ({ results: statement.all(...args) }),
      }) };
    };
    db.entitlements.set('user_beta_test', JSON.stringify({
      stripeCustomerId: 'cus_past_due', stripeSubscriptionId: 'sub_past_due', billingStatus: 'past_due', premiumActive: false,
    }));
    const env = { ...createEnv(db), PREMIUM_TRIAL_ENABLED: 'true', STRIPE_SECRET_KEY: 'sk_test', STRIPE_PRICE_MONTHLY: 'price_monthly' };
    const stripeCalls = [];
    __test.clearAuthCache();
    try {
      await withClerkFetch(() => withStripeFetch(async () => {
        const response = await call('/api/billing/checkout', env, { method: 'POST', body: { plan: 'monthly', trial: choice } });
        assert.equal(response.status, 409, await response.clone().text());
        assert.match(await response.text(), /Manage Subscription/);
        assert.equal(stripeCalls.some((url) => url.endsWith('/checkout/sessions')), false);
        assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM premium_trials').get().count, 0);
      }, (url, init) => {
        stripeCalls.push(url);
        if (init?.method === 'GET' && url.endsWith('/subscriptions/sub_past_due')) {
          return Response.json({ id: 'sub_past_due', customer: 'cus_past_due', status: 'past_due' });
        }
        assert.fail(`Unexpected Stripe call ${init?.method || 'GET'} ${url}`);
      }));
    } finally { sqlite.close(); }
  }
});

const trialSqlite = async (db) => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(await readFile(new URL('./migrations/0011_premium_trials.sql', import.meta.url), 'utf8'));
  const originalPrepare = db.prepare.bind(db);
  db.prepare = (query) => {
    if (!query.includes('premium_trials')) return originalPrepare(query);
    const statement = sqlite.prepare(query);
    return { bind: (...args) => ({
      run: () => statement.run(...args),
      all: () => ({ results: statement.all(...args) }),
    }) };
  };
  return sqlite;
};

test('billing portal trial card treats a subscription Stripe no longer has as no trial', async () => {
  const db = new D1Mock();
  db.entitlements.set('user_beta_test', JSON.stringify({ stripeCustomerId: 'cus_trial', stripeSubscriptionId: 'sub_gone', billingStatus: 'trialing' }));
  const env = { ...createEnv(db), STRIPE_SECRET_KEY: 'sk_test', PREMIUM_TRIAL_ENABLED: 'true' };
  await withClerkFetch(() => withStripeFetch(async () => {
    const response = await call('/api/billing/portal', env, { method: 'POST', body: { trialCard: true } });
    assert.equal(response.status, 400, await response.clone().text());
    assert.match(await response.text(), /No trial is available/);
  }, () => Response.json({ error: { code: 'resource_missing', message: 'No such subscription' } }, { status: 404 })));
});

test('billing portal trial card answers 502 when Stripe refuses the card setup session', async () => {
  const db = new D1Mock();
  db.entitlements.set('user_beta_test', JSON.stringify({ stripeCustomerId: 'cus_trial', stripeSubscriptionId: 'sub_trial', billingStatus: 'trialing' }));
  const env = { ...createEnv(db), STRIPE_SECRET_KEY: 'sk_test', PREMIUM_TRIAL_ENABLED: 'true' };
  const trialEnd = Math.floor(Date.now() / 1000) + 7 * 86400;
  await withClerkFetch(() => withStripeFetch(async () => {
    const response = await call('/api/billing/portal', env, { method: 'POST', body: { trialCard: true } });
    assert.equal(response.status, 502, await response.clone().text());
    assert.deepStrictEqual(await response.json(), { error: 'Unable to start checkout with Stripe.' });
  }, (url, init) => {
    if (init?.method === 'GET' && url.endsWith('/subscriptions/sub_trial')) {
      return Response.json({ id: 'sub_trial', customer: 'cus_trial', status: 'trialing', currency: 'usd', trial_end: trialEnd, metadata: { gfcTrial: 'trial-1' } });
    }
    if (url.endsWith('/checkout/sessions')) {
      return Response.json({ error: { code: 'parameter_invalid_empty', message: 'Invalid setup session' } }, { status: 400 });
    }
    assert.fail(`Unexpected Stripe call ${init?.method || 'GET'} ${url}`);
  }));
});

test('a failed paused-trial reminder queue does not fail the Stripe entitlement webhook', async () => {
  const db = new D1Mock();
  const sqlite = await trialSqlite(db);
  let queueAttempts = 0;
  const originalPrepare = db.prepare.bind(db);
  db.prepare = (query) => {
    if (query.includes('premium_trial_reminders')) {
      queueAttempts += 1;
      throw new Error('no such table: premium_trial_reminders');
    }
    return originalPrepare(query);
  };
  db.entitlements.set('user_beta_test', JSON.stringify({ stripeCustomerId: 'cus_trial', stripeSubscriptionId: 'sub_trial', billingStatus: 'trialing', premiumActive: false }));
  const env = { ...createEnv(db), PREMIUM_TRIAL_ENABLED: 'true', STRIPE_WEBHOOK_SECRET: 'whsec_trial' };
  const now = Math.floor(Date.now() / 1000);
  try {
    const response = await sendSignedStripeEvent(env, {
      id: 'evt_trial_paused_reminder', type: 'customer.subscription.updated', created: now,
      data: { object: {
        id: 'sub_trial', customer: 'cus_trial', status: 'paused', currency: 'usd', trial_end: now + 30 * 86400,
        metadata: { clerkId: 'user_beta_test', gfcTrial: 'trial-1' },
      } },
    });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal(JSON.parse(db.entitlements.get('user_beta_test')).billingStatus, 'paused');
    assert.equal(queueAttempts, 1);
  } finally { sqlite.close(); }
});

const returningTrialParams = async (trial) => {
  const db = new D1Mock();
  const sqlite = await trialSqlite(db);
  db.entitlements.set('user_beta_test', JSON.stringify({ stripeCustomerId: 'cus_returning', billingStatus: 'canceled', premiumActive: false }));
  const env = { ...createEnv(db), PREMIUM_TRIAL_ENABLED: 'true', STRIPE_SECRET_KEY: 'sk_test', STRIPE_PRICE_MONTHLY: 'price_monthly' };
  const sent = [];
  __test.clearAuthCache();
  try {
    await withClerkFetch(() => withStripeFetch(async () => {
      const response = await call('/api/billing/checkout', env, { method: 'POST', body: { plan: 'monthly', trial } });
      assert.equal(response.status, 200, await response.clone().text());
    }, (url, init) => {
      assert.match(url, /\/checkout\/sessions$/);
      sent.push(init.body);
      return Response.json({ id: 'cs_returning', url: 'https://checkout.stripe.test/session', status: 'open' });
    }));
  } finally { sqlite.close(); }
  assert.equal(sent.length, 1);
  return new URLSearchParams(sent[0]);
};

test('card trial Checkout reuses a returning account Stripe customer', async () => {
  const params = await returningTrialParams('with_card');
  assert.equal(params.get('customer'), 'cus_returning');
  assert.equal(params.has('customer_email'), false);
});

test('no-card trial Checkout never attaches a customer whose saved card could be charged', async () => {
  const params = await returningTrialParams('no_card');
  assert.equal(params.has('customer'), false);
  assert.equal(params.has('customer_email'), true);
});

test('admin metrics validates the allowlist window and aggregates the requested window', async () => {
  const env = { ...createEnv(), ADMIN_CLERK_ID_ALLOWLIST: 'user_beta_test' };
  await withClerkFetch(async () => {
    const invalid = await call('/api/admin/metrics?window=2', env);
    assert.equal(invalid.status, 400);
    const valid = await call('/api/admin/metrics?window=7', env);
    assert.equal(valid.status, 200);
    const data = await valid.json();
    assert.equal(data.window, 7);
    assert.equal(data.metricsEnabled, true);
    assert.equal(data.summary.activeDevices, 1);
    assert.equal(data.summary.signups, 1);
    assert.equal(data.summary.signIns, 2);
  });
});

test('forecast, discussion, verification and settings endpoints enforce account-scoped CRUD', async () => {
  const env = createEnv();
  await withClerkFetch(async () => {
    const emptyId = await call('/api/forecasts', env, { method: 'PUT', body: { id: '   ', data: {} } });
    assert.equal(emptyId.status, 400);
    for (const [route, id] of [['forecasts', 'forecast-1'], ['discussions', 'discussion-1'], ['verifications', 'verification-1']]) {
      const write = await call(`/api/${route}`, env, { method: 'PUT', body: { id, data: { value: route } } });
      assert.equal(write.status, 200);
      const list = await call(`/api/${route}`, env);
      assert.deepStrictEqual((await list.json()).records.map((record) => record.id), [id]);
      const read = await call(`/api/${route}/${id}`, env);
      assert.equal((await read.json()).record.data.value, route);
      const remove = await call(`/api/${route}/${id}`, env, { method: 'DELETE' });
      assert.equal(remove.status, 200);
      assert.deepStrictEqual((await (await call(`/api/${route}`, env)).json()).records, []);
    }
    const settingsWrite = await call('/api/user/settings', env, { method: 'PUT', body: { settings: { darkMode: true } } });
    assert.equal(settingsWrite.status, 200);
    const settingsRead = await call('/api/user/settings', env);
    assert.deepStrictEqual((await settingsRead.json()).settings, { darkMode: true });
  });
});

test('forecast, discussion and verification writes enforce their per-account record quota', async () => {
  const db = new D1Mock();
  const env = createEnv(db);
  for (let index = 0; index < 200; index += 1) {
    const id = `forecast-${index}`;
    db.records.set(`user_beta_test:forecast:${id}`, {
      user_id: 'user_beta_test', record_type: 'forecast', record_id: id,
      data_json: '{}', created_at: '2026-10-01', updated_at: '2026-10-01',
    });
  }
  const response = await withClerkFetch(() => call('/api/forecasts', env, { method: 'PUT', body: { id: 'forecast-over-limit', data: {} } }));
  assert.equal(response.status, 409);
  assert.deepStrictEqual(await response.json(), { error: 'Record quota reached.' });
});

test('authenticated JSON writes reject oversized request bodies before parsing', async () => {
  const env = createEnv();
  const response = await withClerkFetch(() => worker.fetch(new Request('https://beta.gfcweather.com/api/user/settings', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${createToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ settings: { value: 'x'.repeat(750_001) } }),
  }), env));
  assert.equal(response.status, 413);
  assert.deepStrictEqual(await response.json(), { error: 'Request body is too large.' });
});

test('product metrics reject malformed JSON with a client error', async () => {
  const response = await withClerkFetch(() => worker.fetch(new Request('https://beta.gfcweather.com/api/metrics/event', {
    method: 'POST',
    headers: { Authorization: `Bearer ${createToken()}`, 'Content-Type': 'application/json' },
    body: '{',
  }), createEnv()));
  assert.equal(response.status, 400);
  assert.deepStrictEqual(await response.json(), { error: 'Invalid product metric event.' });
});

test('product metrics return a rate limit when the per-user daily quota is exhausted', async () => {
  const db = new D1Mock();
  const today = new Date().toISOString().slice(0, 10);
  for (let index = 0; index < MAX_PRODUCT_METRIC_DAILY_EVENTS; index += 1) {
    db.metricEvents.add(`existing-${index}:${today}:install-123:account_signin:user_beta_test`);
  }
  const response = await withClerkFetch(() => call('/api/metrics/event', createEnv(db), {
    method: 'POST', body: { event: 'account_signin', installationId: 'install-new-123' },
  }));
  assert.equal(response.status, 429);
  assert.deepStrictEqual(await response.json(), { error: 'Daily metrics event limit reached.' });
});

test('Clerk deletion cleanup removes D1-owned user records idempotently', async () => {
  const db = new D1Mock();
  const env = createEnv(db);
  const user = { clerk_id: 'user_beta_test', email: 'test@example.com', legacy_uid: null, display_name: 'Beta Tester', beta_access: 1, migration_status: 'complete' };
  db.users.set(user.clerk_id, user);
  db.records.set(`${user.clerk_id}:forecast:forecast-1`, { user_id: user.clerk_id, record_type: 'forecast', record_id: 'forecast-1' });
  db.settings.set(user.clerk_id, '{}');
  db.entitlements.set(user.clerk_id, JSON.stringify({ stripeCustomerId: 'cus_beta_test' }));
  db.metrics.set(user.clerk_id, '{}');
  db.cloudCycles.set(`${user.clerk_id}:cycle-1`, { user_id: user.clerk_id, id: 'cycle-1' });
  db.workflowAwareness.set(`${user.clerk_id}:cycle-1`, { user_id: user.clerk_id, cycle_id: 'cycle-1' });
  db.customProducts.set(`${user.clerk_id}:product-1`, { user_id: user.clerk_id, product_id: 'product-1' });
  db.metricEvents.add(`2026-10-15:installation:account_signin:${user.clerk_id}`);
  await __test.deleteBetaUserData(user.clerk_id, env);
  await __test.deleteBetaUserData(user.clerk_id, env);
  assert.equal(db.users.has(user.clerk_id), false);
  assert.equal(db.settings.has(user.clerk_id), false);
  assert.equal(db.entitlements.has(user.clerk_id), false);
  assert.equal(db.metrics.has(user.clerk_id), false);
  assert.equal(db.cloudCycles.size, 0);
  assert.equal(db.workflowAwareness.size, 0);
  assert.equal(db.customProducts.size, 0);
  assert.equal(db.billingCleanupQueue.has('cus_beta_test'), true);
  assert.deepEqual({ ...db.deletedBilling.get('cus_beta_test'), deleted_at: 'set' },
    { stripe_customer_id: 'cus_beta_test', clerk_id: 'user_beta_test', legacy_uid: null, deleted_at: 'set' });
  assert.equal(db.metricEvents.size, 0);
  assert.equal(db.records.size, 0);
});

test('Stripe webhook verifies any valid v1 signature and ignores duplicate event IDs', async () => {
  const raw = JSON.stringify({ id: 'evt_beta_test', type: 'customer.updated', data: { object: {} } });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', 'whsec_beta_test').update(`${timestamp}.${raw}`).digest('hex');
  const env = { ...createEnv(), STRIPE_WEBHOOK_SECRET: 'whsec_beta_test' };
  const send = () => worker.fetch(new Request('https://beta.gfcweather.com/api/billing/webhook', {
    method: 'POST',
    headers: { 'Stripe-Signature': `t=${timestamp}, v1=${'0'.repeat(64)}, v1=${signature}` },
    body: raw,
  }), env);

  const first = await send();
  assert.equal(first.status, 200, await first.clone().text());
  assert.deepStrictEqual(await first.json(), { received: true });
  const duplicate = await send();
  assert.equal(duplicate.status, 200);
  assert.deepStrictEqual(await duplicate.json(), { received: true, duplicate: true });
});

test('Stripe webhook recovers a stale processing claim and processes the delivery', async () => {
  const db = new D1Mock();
  db.stripeEvents.set('evt_stale_claim', { status: 'processing', processed_at: new Date(Date.now() - 11 * 60 * 1000).toISOString() });
  const env = { ...createEnv(db), STRIPE_WEBHOOK_SECRET: 'whsec_beta_test' };
  const raw = JSON.stringify({ id: 'evt_stale_claim', type: 'customer.updated', data: { object: {} } });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', env.STRIPE_WEBHOOK_SECRET).update(`${timestamp}.${raw}`).digest('hex');

  const response = await worker.fetch(new Request('https://beta.gfcweather.com/api/billing/webhook', {
    method: 'POST', headers: { 'Stripe-Signature': `t=${timestamp},v1=${signature}` }, body: raw,
  }), env);

  assert.equal(response.status, 200);
  assert.deepStrictEqual(await response.json(), { received: true });
  assert.equal(db.stripeEvents.get('evt_stale_claim').status, 'completed');
});

test('Stripe subscription events remain retryable until the Clerk user exists', async () => {
  const db = new D1Mock();
  const env = { ...createEnv(db), STRIPE_WEBHOOK_SECRET: 'whsec_beta_test' };
  const raw = JSON.stringify({ id: 'evt_unprovisioned', type: 'customer.subscription.updated', data: { object: {
    id: 'sub_unprovisioned', status: 'active', metadata: { clerkId: 'not-created-yet' },
  } } });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', env.STRIPE_WEBHOOK_SECRET).update(`${timestamp}.${raw}`).digest('hex');
  const response = await withClerkFetch(() => worker.fetch(new Request('https://beta.gfcweather.com/api/billing/webhook', {
    method: 'POST', headers: { 'Stripe-Signature': `t=${timestamp},v1=${signature}` }, body: raw,
  }), env));
  assert.equal(response.status, 503);
  assert.equal(db.stripeEvents.get('evt_unprovisioned').status, 'processing');
  const earlyRetry = await worker.fetch(new Request('https://beta.gfcweather.com/api/billing/webhook', {
    method: 'POST', headers: { 'Stripe-Signature': `t=${timestamp},v1=${signature}` }, body: raw,
  }), env);
  assert.equal(earlyRetry.status, 503);

  db.users.set('not-created-yet', { clerk_id: 'not-created-yet', email: 'beta@example.com', beta_access: 1 });
  const claim = db.stripeEvents.get('evt_unprovisioned');
  claim.processed_at = new Date(Date.now() - 11 * 60 * 1000).toISOString();
  const retry = await worker.fetch(new Request('https://beta.gfcweather.com/api/billing/webhook', {
    method: 'POST', headers: { 'Stripe-Signature': `t=${timestamp},v1=${signature}` }, body: raw,
  }), env);
  assert.equal(retry.status, 200, await retry.clone().text());
  assert.equal(db.stripeEvents.get('evt_unprovisioned').status, 'completed');
  assert.equal(JSON.parse(db.entitlements.get('not-created-yet')).billingStatus, 'active');
});

test('Stripe webhook keeps missing-metadata events retryable and acknowledges deleted Clerk accounts', async () => {
  const db = new D1Mock();
  const env = { ...createEnv(db), STRIPE_WEBHOOK_SECRET: 'whsec_beta_test' };
  const send = async (event) => {
    const raw = JSON.stringify(event);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', env.STRIPE_WEBHOOK_SECRET).update(`${timestamp}.${raw}`).digest('hex');
    const action = () => worker.fetch(new Request('https://beta.gfcweather.com/api/billing/webhook', {
      method: 'POST', headers: { 'Stripe-Signature': `t=${timestamp},v1=${signature}` }, body: raw,
    }), env);
    return await action();
  };
  const missing = await send({ id: 'evt_missing_owner', type: 'customer.subscription.updated', data: { object: {} } });
  assert.equal(missing.status, 503);
  assert.equal((await missing.json()).received, false);
  assert.equal(db.stripeEvents.get('evt_missing_owner').status, 'processing');
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => String(input) === 'https://api.clerk.com/v1/users/deleted-user'
    ? new Response(null, { status: 404 })
    : originalFetch(input, init);
  try {
    const deleted = await send({ id: 'evt_deleted_owner', type: 'customer.subscription.deleted', data: { object: {
      id: 'sub_deleted', status: 'canceled', metadata: { clerkId: 'deleted-user' },
    } } });
    assert.equal(deleted.status, 200);
    assert.equal((await deleted.json()).ignored, 'deleted-account');
  } finally { globalThis.fetch = originalFetch; }
});

test('Stripe webhook applies an unknown-customer event after the customer is provisioned', async () => {
  const db = new D1Mock();
  const env = { ...createEnv(db), STRIPE_WEBHOOK_SECRET: 'whsec_beta_test' };
  const event = { id: 'evt_unknown_customer', type: 'customer.subscription.updated', data: { object: {
    id: 'sub_late', customer: 'cus_late', status: 'active', metadata: {},
  } } };
  /** Sends one signed delivery of the test event with a fresh signature timestamp. */
  const send = () => {
    const raw = JSON.stringify(event);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', env.STRIPE_WEBHOOK_SECRET).update(`${timestamp}.${raw}`).digest('hex');
    return worker.fetch(new Request('https://beta.gfcweather.com/api/billing/webhook', {
      method: 'POST', headers: { 'Stripe-Signature': `t=${timestamp},v1=${signature}` }, body: raw,
    }), env);
  };

  const first = await send();
  assert.equal(first.status, 503);
  assert.equal(db.stripeEvents.get('evt_unknown_customer').status, 'processing');
  assert.equal(db.entitlements.has('user_late'), false);

  db.users.set('user_late', { clerk_id: 'user_late', email: 'late@example.com', beta_access: 1 });
  db.entitlements.set('user_late', JSON.stringify({ stripeCustomerId: 'cus_late', premiumActive: false }));
  db.stripeEvents.get('evt_unknown_customer').processed_at = new Date(Date.now() - 11 * 60 * 1000).toISOString();
  const retry = await send();
  assert.equal(retry.status, 200, await retry.clone().text());
  assert.equal(db.stripeEvents.get('evt_unknown_customer').status, 'completed');
  assert.equal(JSON.parse(db.entitlements.get('user_late')).billingStatus, 'active');
});

test('a webhook-applied entitlement stops the next sign-in from re-verifying Stripe', async () => {
  const db = new D1Mock();
  const snapshot = {
    uid: 'firebase_old_uid', email: 'test@example.com', userProfile: { email: 'test@example.com' },
    userSettings: {},
    userEntitlement: {
      uid: 'firebase_old_uid', premiumActive: true, billingStatus: 'active',
      stripeCustomerId: 'cus_beta_test', stripeSubscriptionId: 'sub_beta_test',
    },
    cloudCycles: [], workflowAwareness: [], customProducts: [],
  };
  await withClerkFetch(async () => {
    const signIn = await call('/api/me/bootstrap', { ...createEnv(db, snapshot), STRIPE_SECRET_KEY: undefined });
    assert.equal(signIn.status, 200, await signIn.clone().text());
    assert.equal(JSON.parse(db.entitlements.get('user_beta_test')).pendingStripeSync, true);
  });

  const webhookResponse = await sendSignedStripeEvent(createEnv(db, snapshot), {
    id: 'evt_beta_subscription_deleted', type: 'customer.subscription.deleted', created: 1_800_000_100,
    data: { object: {
      id: 'sub_beta_test', customer: 'cus_beta_test', status: 'canceled', current_period_end: 1_800_000_000,
      metadata: { clerkId: 'user_beta_test' },
    } },
  });
  assert.equal(webhookResponse.status, 200, await webhookResponse.clone().text());
  assert.equal((await webhookResponse.json()).received, true);
  const applied = JSON.parse(db.entitlements.get('user_beta_test'));
  assert.equal(applied.pendingStripeSync, false);
  assert.equal(applied.billingStatus, 'canceled');

  let stripeLookups = 0;
  await withClerkFetch(async () => {
    const nextSignIn = await call('/api/me/bootstrap', createEnv(db, snapshot));
    assert.equal(nextSignIn.status, 200, await nextSignIn.clone().text());
  }, async () => {
    stripeLookups += 1;
    return Response.json({
      id: 'sub_beta_test', customer: 'cus_beta_test', status: 'active', current_period_end: 1_800_000_000,
    });
  });
  const entitlement = JSON.parse(db.entitlements.get('user_beta_test'));
  assert.equal(stripeLookups, 0);
  assert.equal(entitlement.pendingStripeSync, false);
  assert.equal(entitlement.billingStatus, 'canceled');
  assert.equal(entitlement.premiumActive, false);
  assert.equal(entitlement.lastStripeEventId, 'evt_beta_subscription_deleted');
});

test('Stripe webhook retries when Clerk rejects a temporary or misconfigured lookup', async () => {
  const env = { ...createEnv(new D1Mock()), STRIPE_WEBHOOK_SECRET: 'whsec_beta_test' };
  const raw = JSON.stringify({ id: 'evt_clerk_denied', type: 'customer.subscription.updated', data: { object: {
    id: 'sub_clerk_denied', status: 'active', metadata: { clerkId: 'clerk-user' },
  } } });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', env.STRIPE_WEBHOOK_SECRET).update(`${timestamp}.${raw}`).digest('hex');
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => String(input) === 'https://api.clerk.com/v1/users/clerk-user'
    ? new Response(null, { status: 401 })
    : originalFetch(input, init);
  try {
    const response = await worker.fetch(new Request('https://beta.gfcweather.com/api/billing/webhook', {
      method: 'POST', headers: { 'Stripe-Signature': `t=${timestamp},v1=${signature}` }, body: raw,
    }), env);
    assert.equal(response.status, 500);
    assert.equal(env.DB.stripeEvents.get('evt_clerk_denied').status, 'processing');
  } finally { globalThis.fetch = originalFetch; }
});

test('Stripe cancel_at schedules a portal cancellation and uses it as the access end date', async () => {
  const db = new D1Mock();
  setupInvoiceAccount(db);
  const env = { ...createEnv(db), STRIPE_WEBHOOK_SECRET: 'whsec_beta_test' };
  const cancelAt = Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60;
  const response = await sendSignedStripeEvent(env, {
    id: 'evt_portal_cancel_at', type: 'customer.subscription.updated', created: 1500,
    data: { object: {
      id: 'sub_portal', customer: 'cus_invoice', status: 'active', cancel_at_period_end: false,
      cancel_at: cancelAt, current_period_end: cancelAt + 24 * 60 * 60, metadata: {},
    } },
  });
  assert.equal(response.status, 200, await response.clone().text());
  const entitlement = JSON.parse(db.entitlements.get('user_invoice'));
  assert.equal(entitlement.cancelAtPeriodEnd, true);
  assert.equal(entitlement.currentPeriodEnd, new Date(cancelAt * 1000).toISOString());
});

test('Stripe cancel_at in the past does not mark an active subscription as cancelling', async () => {
  const db = new D1Mock();
  setupInvoiceAccount(db);
  const env = { ...createEnv(db), STRIPE_WEBHOOK_SECRET: 'whsec_beta_test' };
  const now = Math.floor(Date.now() / 1000);
  const response = await sendSignedStripeEvent(env, {
    id: 'evt_past_cancel_at', type: 'customer.subscription.updated', created: 1501,
    data: { object: {
      id: 'sub_past', customer: 'cus_invoice', status: 'active', cancel_at_period_end: false,
      cancel_at: now - 24 * 60 * 60, current_period_end: now + 10 * 24 * 60 * 60, metadata: {},
    } },
  });
  assert.equal(response.status, 200, await response.clone().text());
  const entitlement = JSON.parse(db.entitlements.get('user_invoice'));
  assert.equal(entitlement.cancelAtPeriodEnd, false);
  assert.equal(entitlement.currentPeriodEnd, new Date((now + 10 * 24 * 60 * 60) * 1000).toISOString());
});

test('Stripe period end is read from the subscription item when the root field is absent', async () => {
  const db = new D1Mock();
  setupInvoiceAccount(db);
  const env = { ...createEnv(db), STRIPE_WEBHOOK_SECRET: 'whsec_beta_test' };
  const end = Math.floor(Date.now() / 1000) + 10 * 24 * 60 * 60;
  const response = await sendSignedStripeEvent(env, {
    id: 'evt_item_period', type: 'customer.subscription.updated', created: 1502,
    data: { object: {
      id: 'sub_item', customer: 'cus_invoice', status: 'active', cancel_at_period_end: true,
      items: { data: [{ current_period_end: end }] }, metadata: {},
    } },
  });
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(JSON.parse(db.entitlements.get('user_invoice')).currentPeriodEnd, new Date(end * 1000).toISOString());
});

test('Stripe webhook rejects malformed JSON even when its signature is valid', async () => {
  const raw = '{';
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', 'whsec_beta_test').update(`${timestamp}.${raw}`).digest('hex');
  const response = await worker.fetch(new Request('https://beta.gfcweather.com/api/billing/webhook', {
    method: 'POST', headers: { 'Stripe-Signature': `t=${timestamp},v1=${signature}` }, body: raw,
  }), { ...createEnv(), STRIPE_WEBHOOK_SECRET: 'whsec_beta_test' });
  assert.equal(response.status, 400);
  assert.deepStrictEqual(await response.json(), { error: 'Invalid webhook payload.' });
});

/** Seeds a live user with an active-looking entitlement for invoice webhook tests. */
const setupInvoiceAccount = (db) => {
  db.users.set('user_invoice', { clerk_id: 'user_invoice', email: 'invoice@example.com', beta_access: 1 });
  db.entitlements.set('user_invoice', JSON.stringify({
    stripeCustomerId: 'cus_invoice', premiumActive: true, billingStatus: 'active',
  }));
};

/** Sends one invoice event with a stubbed current subscription and returns the updated entitlement. */
const runInvoiceRefreshScenario = async ({ db, event, subscription }) => {
  const env = { ...createEnv(db), STRIPE_WEBHOOK_SECRET: 'whsec_beta_test', STRIPE_SECRET_KEY: 'sk_test_beta' };
  const response = await withStripeFetch(() => sendSignedStripeEvent(env, event), (url) => {
    assert.match(url, new RegExp(`/subscriptions/${subscription.id}$`));
    return Response.json(subscription);
  });
  assert.equal(response.status, 200, await response.clone().text());
  return JSON.parse(db.entitlements.get('user_invoice'));
};

test('Stripe invoice.paid refreshes the entitlement from the current subscription', async () => {
  const db = new D1Mock();
  setupInvoiceAccount(db);
  const entitlement = await runInvoiceRefreshScenario({
    db,
    event: {
      id: 'evt_invoice_paid', type: 'invoice.paid', created: 500,
      data: { object: { id: 'in_paid', customer: 'cus_invoice', subscription: 'sub_invoice', payment_intent: 'pi_paid' } },
    },
    subscription: {
      id: 'sub_invoice', customer: 'cus_invoice', status: 'past_due', current_period_end: 1_800_000_000,
      items: { data: [{ price: { recurring: { interval: 'month' } } }] },
    },
  });
  assert.equal(entitlement.billingStatus, 'past_due');
  assert.equal(entitlement.premiumActive, false);
  assert.equal(entitlement.lastStripeEventId, 'evt_invoice_paid');
});

test('Stripe invoice.payment_failed refreshes the entitlement from the current subscription', async () => {
  const db = new D1Mock();
  setupInvoiceAccount(db);
  db.users.set('user_invoice', { ...db.users.get('user_invoice'), legacy_uid: 'legacy_invoice' });
  const entitlement = await runInvoiceRefreshScenario({
    db,
    event: {
      id: 'evt_invoice_failed', type: 'invoice.payment_failed', created: 600,
      data: { object: {
        id: 'in_failed', customer: 'cus_invoice',
        parent: { subscription_details: { subscription: { id: 'sub_embedded' } } },
      } },
    },
    subscription: {
      id: 'sub_embedded', customer: 'cus_invoice', status: 'unpaid', current_period_end: 1_800_000_000,
      metadata: { uid: 'legacy_invoice' },
      items: { data: [{ price: { recurring: { interval: 'year' } } }] },
    },
  });
  assert.equal(entitlement.billingStatus, 'unpaid');
  assert.equal(entitlement.premiumActive, false);
  assert.equal(entitlement.planInterval, 'annual');
});

test('Stripe invoice.paid refunds a late payment for a deleted account', async () => {
  const db = new D1Mock();
  db.deletedBilling.set('cus_deleted', {
    stripe_customer_id: 'cus_deleted', clerk_id: 'user_gone', legacy_uid: 'legacy_gone', deleted_at: new Date().toISOString(),
  });
  const env = { ...createEnv(db), STRIPE_WEBHOOK_SECRET: 'whsec_beta_test', STRIPE_SECRET_KEY: 'sk_test_beta' };
  const refunds = [];
  const response = await withStripeFetch(() => sendSignedStripeEvent(env, {
    id: 'evt_invoice_late', type: 'invoice.paid', created: 700,
    data: { object: { id: 'in_late', customer: 'cus_deleted', subscription: 'sub_gone', payment_intent: 'pi_late' } },
  }), (url, init) => {
    if (url.includes('/subscriptions/')) {
      return Response.json({ error: { code: 'resource_missing', message: 'No such subscription' } }, { status: 404 });
    }
    refunds.push({ url, init });
    return Response.json({ id: 're_late' });
  });
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(refunds.length, 1);
  assert.match(refunds[0].url, /\/refunds$/);
  assert.equal(new URLSearchParams(String(refunds[0].init.body)).get('payment_intent'), 'pi_late');
  assert.equal(refunds[0].init.headers['Idempotency-Key'], 'account-deletion-invoice-refund:in_late');
  assert.equal(db.billingCleanupQueue.has('cus_deleted'), true);
  assert.equal(db.stripeEvents.get('evt_invoice_late').status, 'completed');
});

test('Stripe invoice.paid refunds a late payment for an account still in the deletion queue', async () => {
  const db = new D1Mock();
  db.billingCleanupQueue.set('cus_deleting', { customer_id: 'cus_deleting', created_at: new Date().toISOString(), attempts: 0 });
  const env = { ...createEnv(db), STRIPE_WEBHOOK_SECRET: 'whsec_beta_test', STRIPE_SECRET_KEY: 'sk_test_beta' };
  const refunds = [];
  const response = await withStripeFetch(() => sendSignedStripeEvent(env, {
    id: 'evt_invoice_queue', type: 'invoice.paid', created: 800,
    data: { object: {
      id: 'in_queue', customer: 'cus_deleting', subscription: 'sub_queue',
      payments: { data: [{ payment: { payment_intent: 'pi_queue' } }] },
    } },
  }), (url, init) => {
    if (url.includes('/subscriptions/')) {
      return Response.json({
        id: 'sub_queue', customer: 'cus_deleting', status: 'active', metadata: {},
        items: { data: [{ price: { recurring: { interval: 'month' } } }] },
      });
    }
    refunds.push({ url, init });
    return Response.json({ id: 're_queue' });
  });
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(refunds.length, 1);
  assert.equal(new URLSearchParams(String(refunds[0].init.body)).get('payment_intent'), 'pi_queue');
});

test('Stripe invoice events for unknown accounts stay retryable and do not refund', async () => {
  const db = new D1Mock();
  const env = { ...createEnv(db), STRIPE_WEBHOOK_SECRET: 'whsec_beta_test', STRIPE_SECRET_KEY: 'sk_test_beta' };
  const refunds = [];
  const response = await withStripeFetch(() => sendSignedStripeEvent(env, {
    id: 'evt_invoice_unknown', type: 'invoice.paid', created: 900,
    data: { object: { id: 'in_unknown', customer: 'cus_unknown', subscription: 'sub_unknown', payment_intent: 'pi_unknown' } },
  }), (url, init) => {
    if (url.includes('/subscriptions/')) {
      return Response.json({ error: { code: 'resource_missing', message: 'No such subscription' } }, { status: 404 });
    }
    refunds.push({ url, init });
    return Response.json({ id: 're_unexpected' });
  });
  assert.equal(response.status, 503);
  assert.equal(db.stripeEvents.get('evt_invoice_unknown').status, 'processing');
  assert.equal(refunds.length, 0);
});

test('Stripe invoice.paid for a re-registered account with a new customer is not refunded as deleted', async () => {
  const db = new D1Mock();
  db.deletedBilling.set('cus_old', {
    stripe_customer_id: 'cus_old', clerk_id: 'user_old_clerk', legacy_uid: 'legacy_shared', deleted_at: new Date().toISOString(),
  });
  db.users.set('user_new_clerk', { clerk_id: 'user_new_clerk', email: 'back@example.com', legacy_uid: 'legacy_shared', beta_access: 1 });
  db.entitlements.set('user_new_clerk', JSON.stringify({
    stripeCustomerId: 'cus_new', premiumActive: false, billingStatus: 'inactive',
  }));
  const env = { ...createEnv(db), STRIPE_WEBHOOK_SECRET: 'whsec_beta_test', STRIPE_SECRET_KEY: 'sk_test_beta' };
  const refunds = [];
  const response = await withStripeFetch(() => sendSignedStripeEvent(env, {
    id: 'evt_invoice_returning', type: 'invoice.paid', created: 1000,
    data: { object: { id: 'in_returning', customer: 'cus_new', subscription: 'sub_new', payment_intent: 'pi_new' } },
  }), (url, init) => {
    if (url.includes('/subscriptions/')) {
      return Response.json({
        id: 'sub_new', customer: 'cus_new', status: 'active', metadata: { legacyUid: 'legacy_shared' },
        items: { data: [{ price: { recurring: { interval: 'month' } } }] },
      });
    }
    refunds.push({ url, init });
    return Response.json({ id: 're_unexpected' });
  });
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(refunds.length, 0);
  assert.equal(JSON.parse(db.entitlements.get('user_new_clerk')).billingStatus, 'active');
  assert.equal(db.billingCleanupQueue.has('cus_new'), false);
});

test('Stripe invoice.paid refunds when Clerk has deleted the account but D1 cleanup has not run', async () => {
  const db = new D1Mock();
  db.users.set('user_gone_clerk', { clerk_id: 'user_gone_clerk', email: 'gone@example.com', beta_access: 1 });
  db.entitlements.set('user_gone_clerk', JSON.stringify({
    stripeCustomerId: 'cus_gone', premiumActive: false, billingStatus: 'inactive',
  }));
  const env = { ...createEnv(db), STRIPE_WEBHOOK_SECRET: 'whsec_beta_test', STRIPE_SECRET_KEY: 'sk_test_beta' };
  const refunds = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = String(input);
    if (url.startsWith('https://api.clerk.com/v1/users/')) return Promise.resolve(new Response(null, { status: 404 }));
    if (url.includes('/subscriptions/')) {
      return Promise.resolve(Response.json({
        id: 'sub_gone_clerk', customer: 'cus_gone', status: 'active', metadata: { clerkId: 'user_gone_clerk' },
        items: { data: [{ price: { recurring: { interval: 'month' } } }] },
      }));
    }
    if (url.includes('/refunds')) {
      refunds.push({ url, init });
      return Promise.resolve(Response.json({ id: 're_gone' }));
    }
    return originalFetch(input, init);
  };
  try {
    const response = await sendSignedStripeEvent(env, {
      id: 'evt_invoice_clerk_gone', type: 'invoice.paid', created: 1100,
      data: { object: { id: 'in_clerk_gone', customer: 'cus_gone', subscription: 'sub_gone_clerk', payment_intent: 'pi_gone' } },
    });
    assert.equal(response.status, 200, await response.clone().text());
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(refunds.length, 1);
  assert.equal(JSON.parse(db.entitlements.get('user_gone_clerk')).billingStatus, 'inactive');
  assert.equal(db.deletedBilling.get('cus_gone')?.clerk_id, 'user_gone_clerk');
});

test('Stripe invoice.paid for a deleted account stays retryable when no payment intent can be resolved', async () => {
  const db = new D1Mock();
  db.deletedBilling.set('cus_nopi', {
    stripe_customer_id: 'cus_nopi', clerk_id: 'user_nopi', legacy_uid: null, deleted_at: new Date().toISOString(),
  });
  const env = { ...createEnv(db), STRIPE_WEBHOOK_SECRET: 'whsec_beta_test', STRIPE_SECRET_KEY: 'sk_test_beta' };
  const refunds = [];
  const response = await withStripeFetch(() => sendSignedStripeEvent(env, {
    id: 'evt_invoice_nopi', type: 'invoice.paid', created: 1200,
    data: { object: { id: 'in_nopi', customer: 'cus_nopi', subscription: 'sub_nopi' } },
  }), (url, init) => {
    if (url.includes('/subscriptions/')) {
      return Response.json({ error: { code: 'resource_missing', message: 'No such subscription' } }, { status: 404 });
    }
    if (url.includes('/invoice_payments')) return Response.json({ data: [] });
    refunds.push({ url, init });
    return Response.json({ id: 're_unexpected' });
  });
  assert.equal(response.status, 500);
  assert.equal(refunds.length, 0);
  assert.equal(db.stripeEvents.has('evt_invoice_nopi'), false);
});

test('Stripe invoice events resolve owners from top-level invoice metadata', async () => {
  const db = new D1Mock();
  setupInvoiceAccount(db);
  const env = { ...createEnv(db), STRIPE_WEBHOOK_SECRET: 'whsec_beta_test', STRIPE_SECRET_KEY: 'sk_test_beta' };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input) => {
    const url = String(input);
    if (url.startsWith('https://api.clerk.com/v1/users/')) return Promise.resolve(Response.json({ id: 'user_invoice' }));
    if (url.includes('/subscriptions/sub_top')) {
      return Promise.resolve(Response.json({
        id: 'sub_top', customer: 'cus_other', status: 'active', metadata: {}, current_period_end: 1_800_000_000,
        items: { data: [{ price: { recurring: { interval: 'month' } } }] },
      }));
    }
    return originalFetch(input);
  };
  const response = await (async () => {
    try {
      return await sendSignedStripeEvent(env, {
        id: 'evt_invoice_top_metadata', type: 'invoice.paid', created: 1300,
        data: { object: {
          id: 'in_top', customer: 'cus_other', metadata: { clerkId: 'user_invoice' },
          subscription: { id: 'sub_top' },
        } },
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  })();
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(JSON.parse(db.entitlements.get('user_invoice')).billingStatus, 'active');
  assert.equal(JSON.parse(db.entitlements.get('user_invoice')).lastStripeEventId, 'evt_invoice_top_metadata');
});

test('Stripe invoice.paid for a live owner whose subscription is gone writes the inactive fallback', async () => {
  const db = new D1Mock();
  setupInvoiceAccount(db);
  const env = { ...createEnv(db), STRIPE_WEBHOOK_SECRET: 'whsec_beta_test', STRIPE_SECRET_KEY: 'sk_test_beta' };
  const response = await withStripeFetch(() => sendSignedStripeEvent(env, {
    id: 'evt_invoice_sub_gone', type: 'invoice.paid', created: 1400,
    data: { object: { id: 'in_sub_gone', customer: 'cus_invoice', subscription: 'sub_deleted', payment_intent: 'pi_gone_sub' } },
  }), () => Response.json({ error: { code: 'resource_missing', message: 'No such subscription' } }, { status: 404 }));
  assert.equal(response.status, 200, await response.clone().text());
  const entitlement = JSON.parse(db.entitlements.get('user_invoice'));
  assert.equal(entitlement.billingStatus, 'inactive');
  assert.equal(entitlement.premiumActive, false);
  assert.equal(entitlement.lastStripeEventId, 'evt_invoice_sub_gone');
});

test('the Sentry tunnel accepts regional hosted DSNs and rejects untrusted hosts', async () => {
  const env = { ...createEnv(), SENTRY_BROWSER_DSN: 'https://public-key@o123.ingest.eu.sentry.io/456' };
  const originalFetch = globalThis.fetch;
  let forwardedUrl = '';
  globalThis.fetch = async (input) => {
    forwardedUrl = String(input);
    return new Response(null, { status: 200 });
  };
  try {
    const envelope = '{"dsn":"https://public-key@o123.ingest.eu.sentry.io/456","event_id":"event"}\n{"type":"event"}\n{}';
    const valid = await worker.fetch(new Request('https://beta.gfcweather.com/api/sentry-tunnel', { method: 'POST', body: envelope }), env);
    assert.equal(valid.status, 200);
    assert.equal(forwardedUrl, 'https://o123.ingest.eu.sentry.io/api/456/envelope/');
    const invalid = await worker.fetch(new Request('https://beta.gfcweather.com/api/sentry-tunnel', {
      method: 'POST', body: '{"dsn":"https://public-key@evil.example/999"}\n{}',
    }), env);
    assert.equal(invalid.status, 400);
    const oversized = await worker.fetch(new Request('https://beta.gfcweather.com/api/sentry-tunnel', {
      method: 'POST', headers: { 'Content-Type': 'application/x-sentry-envelope' },
      body: new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(100 * 1024 + 1)); controller.close(); } }),
      duplex: 'half',
    }), env);
    assert.equal(oversized.status, 413);
  } finally { globalThis.fetch = originalFetch; }
});

const BETA_SENTRY_DSN = 'https://public-key@o123.ingest.eu.sentry.io/456';

/** Returns the hostname of a fetch input, or an empty string when it does not parse as a URL. */
const fetchHostname = (input) => {
  try { return new URL(String(input)).hostname; } catch { return ''; }
};

/** Replaces global fetch, recording Sentry ingest posts and delegating other calls to the fallback. */
const recordSentryPosts = (fallbackFetch) => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    if (fetchHostname(input).endsWith('.sentry.io')) {
      calls.push({ url: String(input), init });
      return new Response(null, { status: 200 });
    }
    return fallbackFetch ? fallbackFetch(input, init) : originalFetch(input, init);
  };
  return { calls, restore: () => { globalThis.fetch = originalFetch; } };
};

/** Splits a captured Sentry envelope body into its header, item header, and event payload. */
const parseSentryEnvelope = (body) => {
  const [header, item, payloadText] = String(body).split('\n');
  return { header: JSON.parse(header), item: JSON.parse(item), payloadText, payload: JSON.parse(payloadText) };
};

/** Asserts one captured envelope carries the source tag and none of the given strings. Returns the payload. */
const assertSentryReport = (calls, source, secrets = []) => {
  const errorCalls = calls.filter((call) => parseSentryEnvelope(call.init.body).item.type === 'event');
  assert.equal(errorCalls.length, 1);
  const { payload } = parseSentryEnvelope(errorCalls[0].init.body);
  assert.equal(payload.tags.source, source);
  const bodyText = String(errorCalls[0].init.body);
  for (const secret of secrets) assert.ok(!bodyText.includes(secret), `envelope must not contain ${secret}`);
  return payload;
};

/** Answers Clerk profile lookups used by the Sentry integration tests below. */
const clerkProfileFallbackFetch = (input) => {
  if (String(input).startsWith('https://api.clerk.com/v1/users/')) {
    return Promise.resolve(Response.json({
      id: 'user_beta_test', first_name: 'Beta', last_name: 'Tester', primary_email_address_id: 'email_test',
      email_addresses: [{ id: 'email_test', email_address: 'Test@Example.com', verification: { status: 'verified' } }],
    }));
  }
  return Promise.resolve(new Response(null, { status: 404 }));
};

test('the beta Worker Sentry reporter posts a scrubbed envelope and sends no request or user data', async () => {
  const recorder = recordSentryPosts();
  const error = new Error('failed for user_beta_test test@example.com cus_123456 cus_abc-def user_foo_bar CUS_999999 User_Foo https://example.com/x?token=hidden Bearer abc123 user_id=user_beta_test');
  error.code = 'resource_missing';
  try {
    const sent = await captureBetaWorkerError({
      SENTRY_DSN: 'https://public-key:topsecret@o123.ingest.eu.sentry.io/456',
      SENTRY_BROWSER_DSN: 'https://public-key@o123.ingest.eu.sentry.io/999',
    }, error, 'request-failed');
    assert.equal(sent, true);
  } finally { recorder.restore(); }
  assert.equal(recorder.calls.length, 1);
  assert.equal(recorder.calls[0].url, 'https://o123.ingest.eu.sentry.io/api/456/envelope/');
  assert.match(recorder.calls[0].init.headers['X-Sentry-Auth'], /sentry_key=public-key/);
  const { header, item, payloadText, payload } = parseSentryEnvelope(recorder.calls[0].init.body);
  assert.equal(header.sdk.name, 'gfc-beta-worker');
  assert.equal(header.dsn, BETA_SENTRY_DSN);
  assert.equal(header.event_id, payload.event_id);
  assert.equal(item.type, 'event');
  assert.equal(item.length, new TextEncoder().encode(payloadText).length);
  assert.equal(payload.level, 'error');
  assert.equal(payload.environment, 'beta');
  assert.deepStrictEqual(payload.tags, { service: 'gfc-beta-worker', source: 'request-failed', code: 'resource_missing' });
  assert.equal(payload.exception.values[0].type, 'Error');
  assert.match(payload.exception.values[0].value, /failed for \[redacted\]/);
  assert.ok(!payload.exception.values[0].value.includes('example.com/x'), 'URL path must not reach Sentry');
  const bodyText = String(recorder.calls[0].init.body);
  for (const secret of ['user_beta_test', 'test@example.com', 'cus_123456', 'cus_abc-def', 'user_foo_bar', 'CUS_999999', 'User_Foo', 'token=hidden', 'abc123', 'topsecret']) {
    assert.ok(!bodyText.includes(secret), `envelope must not contain ${secret}`);
  }
  assert.equal('user' in payload, false);
  assert.equal('request' in payload, false);
});

test('paid entitlement loss reporting sends a fixed private-data-free Sentry event and never throws', async () => {
  const recorder = recordSentryPosts();
  try {
    await __test.reportPaidEntitlementLoss(null, { SENTRY_DSN: BETA_SENTRY_DSN }, 'stripe-entitlement-webhook-write-failed');
    await new Promise((resolve) => setImmediate(resolve));
  } finally { recorder.restore(); }
  const payload = assertSentryReport(recorder.calls, 'stripe-entitlement-webhook-write-failed', [
    'user_beta_test', 'test@example.com', 'cus_123', 'sub_123',
  ]);
  assert.deepStrictEqual(payload.fingerprint, ['gfc-beta-worker', 'billing', 'paid-entitlement-missing']);
  assert.match(payload.exception.values[0].value, /Active Stripe subscription/);
});

test('Stripe webhook failures report stable fingerprints without private identifiers', async () => {
  const recorder = recordSentryPosts();
  const env = { ...createEnv(), STRIPE_WEBHOOK_SECRET: 'whsec_private', SENTRY_DSN: BETA_SENTRY_DSN };
  try {
    const badSignature = await worker.fetch(new Request('https://beta.gfcweather.com/api/billing/webhook', {
      method: 'POST', headers: { 'Stripe-Signature': 't=1,v1=invalid' },
      body: JSON.stringify({ id: 'evt_private', email: 'private@example.com', customer: 'cus_private', subscription: 'sub_private' }),
    }), env);
    assert.equal(badSignature.status, 400);

    const db = new D1Mock();
    const originalPrepare = db.prepare.bind(db);
    db.prepare = (sql) => {
      if (String(sql).includes('FROM users')) return { first: async () => { throw new Error('failed for private@example.com cus_private sub_private user_private'); } };
      return originalPrepare(sql);
    };
    const processingEnv = { ...createEnv(db), STRIPE_WEBHOOK_SECRET: 'whsec_private', SENTRY_DSN: BETA_SENTRY_DSN };
    const event = { id: 'evt_private', type: 'customer.subscription.updated', data: { object: { id: 'sub_private', customer: 'cus_private', status: 'active', metadata: { clerkId: 'user_private' } } } };
    const raw = JSON.stringify(event);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', processingEnv.STRIPE_WEBHOOK_SECRET).update(`${timestamp}.${raw}`).digest('hex');
    const failed = await worker.fetch(new Request('https://beta.gfcweather.com/api/billing/webhook', {
      method: 'POST', headers: { 'Stripe-Signature': `t=${timestamp},v1=${signature}` }, body: raw,
    }), processingEnv);
    assert.equal(failed.status, 500);
  } finally { recorder.restore(); }
  const events = recorder.calls.filter((call) => parseSentryEnvelope(call.init.body).item.type === 'event');
  assert.equal(events.length, 2);
  const invalid = parseSentryEnvelope(events[0].init.body).payload;
  assert.deepStrictEqual(invalid.fingerprint, ['gfc-beta-worker', 'stripe-webhook', 'invalid-signature']);
  const processing = parseSentryEnvelope(events[1].init.body).payload;
  assert.deepStrictEqual(processing.fingerprint, ['gfc-beta-worker', 'stripe-webhook', 'processing-failed']);
  const eventText = events.map((call) => String(call.init.body)).join('\n');
  for (const privateValue of ['private@example.com', 'cus_private', 'sub_private', 'user_private', 'evt_private', 'whsec_private']) {
    assert.ok(!eventText.includes(privateValue), `Sentry event must not include ${privateValue}`);
  }
});

test('rejected presented tokens and early account migration refusals report stable scrubbed events', async () => {
  const recorder = recordSentryPosts();
  const env = { ...createEnv(), SENTRY_DSN: BETA_SENTRY_DSN };
  const pending = [];
  const ctx = { waitUntil: (promise) => pending.push(promise) };
  try {
    const signedOut = await worker.fetch(new Request('https://beta.gfcweather.com/api/me/bootstrap'), env, ctx);
    assert.equal(signedOut.status, 401);
    await Promise.all(pending.splice(0));
    assert.equal(recorder.calls.filter((call) => parseSentryEnvelope(call.init.body).item.type === 'event').length, 0, 'plain signed-out requests are not reported');

    const rejected = await worker.fetch(new Request('https://beta.gfcweather.com/api/me/bootstrap', {
      headers: { Authorization: 'Bearer invalid_private_token' },
    }), env, ctx);
    assert.equal(rejected.status, 401);
    await Promise.all(pending.splice(0));
    assert.equal(recorder.calls.filter((call) => parseSentryEnvelope(call.init.body).item.type === 'event').length, 1);
    const rejectedPayload = assertSentryReport(recorder.calls, 'sign-in-token-rejected', ['invalid_private_token']);
    assert.deepStrictEqual(rejectedPayload.fingerprint, ['gfc-beta-worker', 'sign-in', 'token-rejected']);

    const db = new D1Mock();
    db.users.set('other_private_user', { clerk_id: 'other_private_user', email: 'test@example.com', legacy_uid: 'legacy_private_uid' });
    const refusalEnv = { ...createEnv(db), SENTRY_DSN: BETA_SENTRY_DSN };
    const refusal = await withClerkFetch(() => worker.fetch(new Request('https://beta.gfcweather.com/api/me/bootstrap', {
      headers: { Authorization: `Bearer ${createToken('session_private')}` },
    }), refusalEnv, ctx));
    assert.equal(refusal.status, 409);
    await Promise.all(pending.splice(0));
    const events = recorder.calls.filter((call) => parseSentryEnvelope(call.init.body).item.type === 'event');
    assert.equal(events.length, 2);
    const refusalPayload = assertSentryReport(events.slice(1), 'migration-refused', ['test@example.com', 'legacy_private_uid', 'user_beta_test', 'other_private_user']);
    assert.deepStrictEqual(refusalPayload.fingerprint, ['gfc-beta-worker', 'account-migration', 'email-already-linked']);
  } finally { recorder.restore(); }
});

test('the beta Worker Sentry reporter falls back to the browser DSN, drops identifier codes, and fails safely', async () => {
  const reporterError = new Error('browser dsn path failed');
  reporterError.code = 'cus_123456';
  const recorder = recordSentryPosts();
  try {
    assert.equal(await captureBetaWorkerError({ SENTRY_BROWSER_DSN: BETA_SENTRY_DSN }, reporterError, 'migration-failed'), true);
    const namedError = new Error('named failure');
    namedError.name = 'user_foo_bar';
    assert.equal(await captureBetaWorkerError({ SENTRY_BROWSER_DSN: BETA_SENTRY_DSN }, namedError, 'migration-failed'), true);
    const numericCodeError = new Error('numeric code failure');
    numericCodeError.code = '123456';
    assert.equal(await captureBetaWorkerError({ SENTRY_BROWSER_DSN: BETA_SENTRY_DSN }, numericCodeError, 'request-failed'), true);
    assert.equal(await captureBetaWorkerError({ SENTRY_BROWSER_DSN: BETA_SENTRY_DSN }, new Error('source scrub failure'), 'failed user_foo_bar test@example.com'), true);
    const secretCodeError = new Error('secret code failure');
    secretCodeError.code = 'sk_live_123456';
    assert.equal(await captureBetaWorkerError({ SENTRY_BROWSER_DSN: BETA_SENTRY_DSN }, secretCodeError, 'request-failed'), true);
    assert.equal(await captureBetaWorkerError({ SENTRY_DSN: 'https://o123.ingest.eu.sentry.io/456' }, new Error('boom'), 'request-failed'), false);
    assert.equal(await captureBetaWorkerError({ SENTRY_DSN: 'https://pub lic@o123.ingest.eu.sentry.io/456' }, new Error('boom'), 'request-failed'), false);
    assert.equal(await captureBetaWorkerError({}, new Error('boom'), 'request-failed'), false);
    assert.equal(await captureBetaWorkerError({ SENTRY_BROWSER_DSN: 'https://public-key@evil.example/456' }, new Error('boom'), 'request-failed'), false);
  } finally { recorder.restore(); }
  assert.equal(recorder.calls.length, 5);
  const { payload } = parseSentryEnvelope(recorder.calls[0].init.body);
  assert.deepStrictEqual(payload.tags, { service: 'gfc-beta-worker', source: 'migration-failed' });
  const namedPayload = parseSentryEnvelope(recorder.calls[1].init.body).payload;
  assert.equal(namedPayload.exception.values[0].type, 'Error');
  const numericPayload = parseSentryEnvelope(recorder.calls[2].init.body).payload;
  assert.deepStrictEqual(numericPayload.tags, { service: 'gfc-beta-worker', source: 'request-failed' });
  const sourcePayload = parseSentryEnvelope(recorder.calls[3].init.body).payload;
  assert.ok(!sourcePayload.tags.source.includes('user_foo_bar'));
  assert.ok(!sourcePayload.tags.source.includes('test@example.com'));
  const secretCodePayload = parseSentryEnvelope(recorder.calls[4].init.body).payload;
  assert.deepStrictEqual(secretCodePayload.tags, { service: 'gfc-beta-worker', source: 'request-failed' });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('network down'); };
  try {
    assert.equal(await captureBetaWorkerError({ SENTRY_DSN: BETA_SENTRY_DSN }, new Error('boom'), 'request-failed'), false);
  } finally { globalThis.fetch = originalFetch; }
});

test('custom product creation and edits require premium while reads and deletes stay available', async () => {
  const db = new D1Mock();
  db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
  const env = createEnv(db);
  await withClerkFetch(async () => {
    const created = await call('/api/custom-products', env, { method: 'POST', body: { product: hostedProduct({ id: 'owned' }) } });
    assert.equal(created.status, 200);
    db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: false }));
    const blockedCreate = await call('/api/custom-products', env, { method: 'POST', body: { product: hostedProduct({ id: 'second' }) } });
    assert.equal(blockedCreate.status, 403);
    const blockedPatch = await call('/api/custom-products/owned', env, { method: 'PATCH', body: { product: hostedProduct({ id: 'owned', version: 2, updatedAt: '2026-10-02T00:00:00.000Z' }), expectedVersion: 1 } });
    assert.equal(blockedPatch.status, 403);
    assert.equal((await call('/api/custom-products', env)).status, 200);
    assert.equal((await call('/api/custom-products/owned', env, { method: 'DELETE', body: { expectedVersion: 1 } })).status, 200);
  });
});

test('snapshot migration keeps premium granted by a beta override', async () => {
  const db = new D1Mock();
  const env = createEnv(db, {
    uid: 'firebase_old_uid',
    userProfile: { email: 'test@example.com' },
    userEntitlement: { premiumActive: true, betaOverrideActive: true, uid: 'firebase_old_uid' },
    cloudCycles: [], workflowAwareness: [], customProducts: [],
  });
  await withClerkFetch(async () => {
    const response = await call('/api/me/bootstrap', env);
    assert.equal(response.status, 200, await response.clone().text());
    const { entitlement } = await response.json();
    assert.equal(entitlement.premiumActive, true);
    assert.equal(entitlement.betaOverrideActive, true);
    assert.equal(entitlement.effectiveSource, 'beta_override');
  });
});

test('the Stripe entitlement write ignores events older than the last applied one', async () => {
  const { sqlite } = await createD1SQLite();
  try {
    sqlite.prepare('INSERT INTO users (clerk_id, email, email_verified, created_at, updated_at) VALUES (?, ?, 1, ?, ?)')
      .run('user_stripe', 'stripe@example.com', 'now', 'now');
    const upsert = sqlite.prepare(`INSERT INTO user_entitlements (user_id, data_json, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at
      ${__test.stripeEventOrderGuard}`);
    const write = (id, type, created, premiumActive) => upsert.run('user_stripe', JSON.stringify({
      premiumActive, lastStripeEventId: id, lastStripeEventType: type, lastStripeEventCreated: created,
    }), 'now');
    const read = () => JSON.parse(sqlite.prepare('SELECT data_json FROM user_entitlements WHERE user_id = ?').get('user_stripe').data_json);
    write('evt_created', 'customer.subscription.created', 100, true);
    write('evt_deleted', 'customer.subscription.deleted', 200, false);
    write('evt_late_update', 'customer.subscription.updated', 150, true);
    assert.equal(read().premiumActive, false);
    write('evt_same_second_update', 'customer.subscription.updated', 200, true);
    assert.equal(read().lastStripeEventId, 'evt_deleted');
    write('evt_resubscribed', 'customer.subscription.created', 300, true);
    assert.equal(read().premiumActive, true);
    const refreshCreated = Math.floor(Date.now() / 1000);
    upsert.run('user_stripe', JSON.stringify({
      premiumActive: false, lastStripeEventId: 'evt_migration_refresh', lastStripeEventCreated: refreshCreated,
    }), 'now');
    write('evt_replayed_old', 'customer.subscription.updated', refreshCreated - 10, true);
    assert.equal(read().premiumActive, false);
    assert.equal(read().lastStripeEventId, 'evt_migration_refresh');
    write('evt_after_refresh', 'customer.subscription.updated', refreshCreated + 10, true);
    assert.equal(read().premiumActive, true);
  } finally { sqlite.close(); }
});

/** Builds an env whose settings read throws the given message, for the Sentry reporting tests. */
const settingsFailureEnv = (message) => {
  const db = new D1Mock();
  db.users.set('user_beta_test', {
    clerk_id: 'user_beta_test', email: 'test@example.com', legacy_uid: null, display_name: 'Beta Tester',
    beta_access: 1, migration_status: 'complete', email_verified: 1,
  });
  const originalPrepare = db.prepare.bind(db);
  db.prepare = (sql) => {
    if (sql.includes('SELECT data_json FROM user_settings')) throw new Error(message);
    return originalPrepare(sql);
  };
  return { ...createEnv(db), SENTRY_BROWSER_DSN: BETA_SENTRY_DSN };
};

test('beta Worker request failures reach Sentry scrubbed and still return the generic 500', async () => {
  const env = settingsFailureEnv('settings read failed for user_beta_test test@example.com cus_123456');
  const recorder = recordSentryPosts(clerkProfileFallbackFetch);
  const logs = [];
  const originalError = console.error;
  console.error = (...values) => logs.push(values.join(' '));
  let response;
  try {
    response = await call('/api/me/bootstrap', env);
  } finally { recorder.restore(); console.error = originalError; }
  assert.equal(response.status, 500);
  assert.deepStrictEqual(await response.json(), { error: 'The beta API request failed.' });
  assertSentryReport(recorder.calls, 'request-failed', ['user_beta_test', 'test@example.com', 'cus_123456']);
  assert.equal(logs.length, 1);
  assert.ok(!/user_beta_test|test@example\.com|cus_123456/.test(logs.join(' ')), 'console output must not include account identifiers or email addresses');
});

test('beta Worker request failures are reported via waitUntil when a context is available', async () => {
  const env = settingsFailureEnv('settings read failed');
  const recorder = recordSentryPosts(clerkProfileFallbackFetch);
  const pendingDeliveries = [];
  const ctx = { waitUntil: (promise) => { pendingDeliveries.push(promise); } };
  let response;
  try {
    response = await worker.fetch(new Request('https://beta.gfcweather.com/api/me/bootstrap', {
      headers: { Authorization: `Bearer ${createToken()}` },
    }), env, ctx);
  } finally { recorder.restore(); }
  assert.equal(response.status, 500);
  assert.equal(pendingDeliveries.length, 2, 'error and request measurement are registered with waitUntil');
  await Promise.all(pendingDeliveries);
  assertSentryReport(recorder.calls, 'request-failed');
});

test('beta Worker request measurements report response status and duration without identifiers', async () => {
  const env = { ...createEnv(), SENTRY_DSN: BETA_SENTRY_DSN };
  const recorder = recordSentryPosts();
  const pendingDeliveries = [];
  const ctx = { waitUntil: (promise) => pendingDeliveries.push(promise) };
  try {
    const response = await worker.fetch(new Request('https://beta.gfcweather.com/api/billing/config'), env, ctx);
    assert.equal(response.status, 200);
    await Promise.all(pendingDeliveries);
  } finally { recorder.restore(); }
  const measurements = recorder.calls.map((call) => parseSentryEnvelope(call.init.body)).find(({ item }) => item.type === 'transaction');
  assert.ok(measurements, 'request transaction is sent');
  assert.equal(measurements.payload.measurements['http.response.status_code'].value, 200);
  assert.equal(measurements.payload.measurements['http.server.duration'].unit, 'millisecond');
  assert.ok(Number.isFinite(measurements.payload.measurements['http.server.duration'].value));
  assert.ok(measurements.payload.measurements['http.server.duration'].value >= 0);
  assert.doesNotMatch(String(recorder.calls[0].init.body), /test@example\.com|user_beta_test|cus_123456|sub_[A-Za-z0-9]+/);
});

/** Sends one request through the Worker and returns its response, its single request transaction's tags, and every captured envelope body. */
const measuredRequest = async (url, init = {}) => {
  const env = { ...createEnv(), SENTRY_DSN: BETA_SENTRY_DSN };
  const recorder = recordSentryPosts();
  const pendingDeliveries = [];
  const ctx = { waitUntil: (promise) => pendingDeliveries.push(promise) };
  let response;
  try {
    response = await worker.fetch(new Request(url, init), env, ctx);
    await Promise.all(pendingDeliveries);
  } finally { recorder.restore(); }
  const transactions = recorder.calls.map((call) => parseSentryEnvelope(call.init.body)).filter(({ item }) => item.type === 'transaction');
  assert.equal(transactions.length, 1, 'every API request sends exactly one request measurement');
  return { response, tags: transactions[0].payload.tags, bodies: recorder.calls.map((call) => String(call.init.body)) };
};

test('request measurements tag the matched route pattern and mark health checks', async () => {
  const health = await measuredRequest('https://beta.gfcweather.com/api/health?probe=1');
  assert.equal(health.tags.route, 'GET /api/health');
  assert.equal(health.tags.health_check, 'yes');

  const billing = await measuredRequest('https://beta.gfcweather.com/api/billing/config');
  assert.equal(billing.tags.route, 'GET /api/billing/config');
  assert.equal(billing.tags.health_check, 'no');
});

test('request measurement route tags never carry IDs, query strings, or unknown raw paths', async () => {
  const idRequest = await measuredRequest('https://beta.gfcweather.com/api/cloud-cycles/secret-cycle-123?token=abc');
  assert.equal(idRequest.response.status, 401);
  assert.equal(idRequest.tags.route, 'GET /api/cloud-cycles/:id');
  assert.equal(idRequest.tags.health_check, 'no');
  for (const body of idRequest.bodies) assert.ok(!/secret-cycle-123|token=abc/.test(body), 'envelope must not carry the ID or query string');

  const unknown = await measuredRequest('https://beta.gfcweather.com/api/not-a-route/secret-probe-9');
  assert.equal(unknown.tags.route, 'unknown');
  assert.equal(unknown.tags.health_check, 'no');
  for (const body of unknown.bodies) assert.ok(!/secret-probe-9/.test(body), 'envelope must not carry an unknown raw path');
});

test('beta Worker Sentry reporting errors do not change the API response', async () => {
  const env = { ...createEnv(), SENTRY_DSN: BETA_SENTRY_DSN };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('Sentry unavailable'); };
  const pendingDeliveries = [];
  try {
    const response = await worker.fetch(new Request('https://beta.gfcweather.com/api/billing/config'), env, {
      waitUntil: (promise) => pendingDeliveries.push(promise),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).billingEnabled, true);
    await Promise.all(pendingDeliveries);
    assert.equal(response.status, 200);
  } finally { globalThis.fetch = originalFetch; }
});

test('beta Worker request failures still report and respond when waitUntil throws', async () => {
  const env = settingsFailureEnv('settings read failed');
  const recorder = recordSentryPosts(clerkProfileFallbackFetch);
  const ctx = { waitUntil: () => { throw new Error('context closed'); } };
  let response;
  try {
    response = await worker.fetch(new Request('https://beta.gfcweather.com/api/me/bootstrap', {
      headers: { Authorization: `Bearer ${createToken()}` },
    }), env, ctx);
  } finally { recorder.restore(); }
  assert.equal(response.status, 500);
  assert.deepStrictEqual(await response.json(), { error: 'The beta API request failed.' });
  assertSentryReport(recorder.calls, 'request-failed');
});

test('unmapped beta Worker migration failures reach Sentry scrubbed and return the generic retry response', async () => {
  const db = { prepare: () => { throw new Error('migration exploded for user_999 test@example.com'); } };
  const env = { ...createEnv(db), SENTRY_DSN: BETA_SENTRY_DSN };
  const recorder = recordSentryPosts(clerkProfileFallbackFetch);
  let response;
  try {
    response = await call('/api/me/bootstrap', env);
  } finally { recorder.restore(); }
  assert.equal(response.status, 503);
  assert.deepStrictEqual(await response.json(), { error: 'Account data could not be migrated. Please retry later.' });
  assertSentryReport(recorder.calls, 'migration-failed', ['user_999', 'test@example.com']);
});

test('Stripe cleanup queue failures reach Sentry without the customer id and still schedule a retry', async () => {
  const db = new D1Mock();
  db.billingCleanupQueue.set('cus_123456', { customer_id: 'cus_123456', attempts: 0 });
  const env = { ...createEnv(db), STRIPE_SECRET_KEY: 'sk_test_beta', SENTRY_DSN: BETA_SENTRY_DSN };
  const recorder = recordSentryPosts((input) => {
    if (fetchHostname(input) === 'api.stripe.com') {
      return Promise.resolve(Response.json(
        { error: { code: 'api_error', message: 'customer cus_123456 failed for test@example.com' } },
        { status: 500 },
      ));
    }
    return Promise.resolve(new Response(null, { status: 404 }));
  });
  const originalError = console.error;
  const errorLogs = [];
  console.error = (...args) => errorLogs.push(args);
  try {
    await worker.scheduled({ cron: STRIPE_CLEANUP_CRON }, env);
  } finally {
    recorder.restore();
    console.error = originalError;
  }
  assert.equal(errorLogs.length, 1);
  assert.match(errorLogs[0][0], /Stripe deletion will retry/);
  assert.equal(typeof errorLogs[0][1], 'string');
  assert.ok(errorLogs[0][1].length > 0, 'log must include the scrubbed error detail');
  for (const secret of ['cus_123456', 'test@example.com']) {
    assert.ok(!errorLogs.flat().join(' ').includes(secret), `log must not contain ${secret}`);
  }
  assert.equal(recorder.calls.length, 1);
  const { payload } = parseSentryEnvelope(recorder.calls[0].init.body);
  assert.deepStrictEqual(payload.tags, { service: 'gfc-beta-worker', source: 'stripe-cleanup-failed', code: 'api_error' });
  const bodyText = String(recorder.calls[0].init.body);
  for (const secret of ['cus_123456', 'test@example.com']) {
    assert.ok(!bodyText.includes(secret), `envelope must not contain ${secret}`);
  }
  assert.equal(db.billingCleanupQueue.get('cus_123456').attempts, 1);
});

test('Clerk deletion cleanup failures reach Sentry scrubbed and return 500', async () => {
  const db = new D1Mock();
  db.users.set('user_beta_test', {
    clerk_id: 'user_beta_test', email: 'test@example.com', legacy_uid: null, display_name: 'Beta Tester',
    beta_access: 1, migration_status: 'complete', email_verified: 1,
  });
  db.entitlements.set('user_beta_test', JSON.stringify({ stripeCustomerId: 'cus_123456' }));
  db.batch = async () => { throw new Error('deletion cleanup exploded for cus_123456 test@example.com'); };
  const env = { ...createEnv(db), SENTRY_BROWSER_DSN: BETA_SENTRY_DSN };
  const recorder = recordSentryPosts();
  let response;
  try {
    response = await __test.handleClerkUserDeleted('user_beta_test', env);
  } finally { recorder.restore(); }
  assert.equal(response.status, 500);
  assert.deepStrictEqual(await response.json(), { error: 'Clerk account cleanup failed.' });
  assertSentryReport(recorder.calls, 'clerk-deletion-cleanup-failed', ['cus_123456', 'test@example.com']);
});

test('TSTM status cron is skipped when Auto-TSTM is disabled on the deployment', async () => {
  let bucketReads = 0;
  let dbTouched = false;
  const db = {
    prepare: () => {
      dbTouched = true;
      return { run: async () => {} };
    },
  };
  const env = {
    ...createEnv(db),
    TSTM_BUCKET: {
      get: async () => {
        bucketReads += 1;
        return null;
      },
      put: async () => {},
    },
    TSTM_GENERATION_ENABLED: 'false',
  };
  delete env.STRIPE_SECRET_KEY;
  await worker.scheduled({ cron: TSTM_STATUS_SYNC_CRON }, env, { waitUntil: async () => {} });
  assert.equal(bucketReads, 0);
  assert.equal(dbTouched, false);
});

test('TSTM status teardown failures reach Sentry and log a distinct skip', async () => {
  const bucket = tstmBucketWith({
    'tstm/v1/ops/betterstack-state.json': JSON.stringify({ monitorOutageReportId: 'down-open' }),
  });
  bucket.put = async () => {};
  const env = {
    ...tstmEnv(bucket),
    TSTM_GENERATION_ENABLED: 'false',
    SENTRY_DSN: BETA_SENTRY_DSN,
    BETTERSTACK_API_TOKEN: 'token-test',
    BETTERSTACK_STATUS_PAGE_ID: 'sp-1',
    BETTERSTACK_TSTM_RESOURCE_ID: 'res-1',
    BETTERSTACK_TSTM_MONITOR_ID: 'mon-1',
    BETTERSTACK_REQUESTER_EMAIL: 'ops@example.com',
  };
  delete env.STRIPE_SECRET_KEY;
  const recorder = recordSentryPosts(() => Promise.reject(new Error('update failed')));
  const logs = [];
  const originalInfo = console.info;
  const originalError = console.error;
  console.info = (...args) => { logs.push(args.join(' ')); };
  console.error = (...args) => { logs.push(args.join(' ')); };
  const waits = [];
  try {
    await worker.scheduled({ cron: TSTM_STATUS_SYNC_CRON }, env, { waitUntil: (promise) => waits.push(promise) });
    await Promise.all(waits);
  } finally {
    console.info = originalInfo;
    console.error = originalError;
    recorder.restore();
  }
  assertSentryReport(recorder.calls, 'scheduled-tstm-status-teardown-failed');
  assert.ok(logs.some((line) => line.includes('teardown failed')));
  assert.ok(!logs.some((line) => line.includes('TSTM status sync skipped after tracked-state teardown')));
});

test('TSTM status cron tears down tracked state while emergency-disabled without full sync', async () => {
  const bucket = tstmBucketWith({
    'tstm/v1/ops/betterstack-state.json': JSON.stringify({ monitorOutageReportId: 'down-open' }),
  });
  let bucketReads = 0;
  const originalGet = bucket.get;
  bucket.get = (key) => {
    bucketReads += 1;
    return originalGet(key);
  };
  bucket.put = async () => {};
  const env = {
    ...tstmEnv(bucket),
    EMERGENCY_DISABLED_CAPABILITIES: 'TSTM_GENERATION_ENABLED',
    BETTERSTACK_API_TOKEN: 'token-test',
    BETTERSTACK_STATUS_PAGE_ID: 'sp-1',
    BETTERSTACK_TSTM_RESOURCE_ID: 'res-1',
    BETTERSTACK_TSTM_MONITOR_ID: 'mon-1',
    BETTERSTACK_REQUESTER_EMAIL: 'ops@example.com',
  };
  delete env.STRIPE_SECRET_KEY;
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    calls.push({ method: init?.method ?? 'GET', host: url.hostname, path: url.pathname });
    if (url.pathname.endsWith('/status-updates')) return new Response('{}', { status: 201 });
    return Response.json({ data: [] });
  };
  try {
    await worker.scheduled({ cron: TSTM_STATUS_SYNC_CRON }, env, { waitUntil: async () => {} });
  } finally { globalThis.fetch = originalFetch; }
  assert.ok(bucketReads > 0, 'emergency-disabled cron must still read tracked state');
  assert.ok(
    calls.some((call) => call.method === 'POST' && call.path.endsWith('/status-updates')),
    'emergency-disabled cron must resolve tracked reports',
  );
  assert.ok(
    !calls.some((call) => call.host === 'incidents.betterstack.com' && call.path === '/api/v8/incidents'),
    'emergency-disabled cron must not run full Better Stack sync',
  );
});

test('TSTM status cron tears down tracked Better Stack state when deployment-disabled', async () => {
  const calls = [];
  const env = {
    ...createEnv({ prepare: () => ({ run: async () => {} }) }),
    TSTM_GENERATION_ENABLED: 'false',
    TSTM_BUCKET: {
      get: async (key) => {
        if (key !== 'tstm/v1/ops/betterstack-state.json') return null;
        const body = JSON.stringify({ lateDegradedReportId: 'late-open' });
        return { text: async () => body };
      },
      put: async () => {},
    },
    BETTERSTACK_API_TOKEN: 'token-test',
    BETTERSTACK_STATUS_PAGE_ID: 'sp-1',
    BETTERSTACK_TSTM_RESOURCE_ID: 'res-1',
    BETTERSTACK_TSTM_MONITOR_ID: 'mon-1',
    BETTERSTACK_REQUESTER_EMAIL: 'ops@example.com',
  };
  delete env.STRIPE_SECRET_KEY;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    calls.push(`${init?.method ?? 'GET'} ${url.pathname}`);
    if (url.pathname.endsWith('/status-updates')) return new Response('{}', { status: 201 });
    return Response.json({ data: [] });
  };
  try {
    await worker.scheduled({ cron: TSTM_STATUS_SYNC_CRON }, env, { waitUntil: async () => {} });
  } finally { globalThis.fetch = originalFetch; }
  assert.ok(
    calls.some((call) => call === 'POST /api/v4/status-pages/sp-1/status-reports/late-open/status-updates'),
    'deployment-disabled cron must still resolve tracked status reports',
  );
});

test('TSTM status cron dispatches the TSTM sync instead of Stripe or retention cleanup', async () => {
  const dbQueries = [];
  const db = {
    prepare: (sql) => {
      dbQueries.push(sql);
      if (!sql.includes('tstm_status_sync_locks')) throw new Error('retention should not run');
      const statement = {
        bind: () => statement,
        run: async () => ({ meta: { changes: 1 } }),
      };
      return statement;
    },
  };
  let bucketReads = 0;
  const env = {
    ...createEnv(db),
    TSTM_GENERATION_ENABLED: 'true',
    TSTM_BUCKET: {
      get: async (key) => {
        bucketReads += 1;
        if (key === 'tstm/v1/ops/betterstack-state.json') {
          const body = JSON.stringify({ monitorOutageReportId: 'down-open' });
          return { size: Buffer.byteLength(body), text: async () => body };
        }
        return null;
      },
      put: async () => {},
    },
    BETTERSTACK_API_TOKEN: 'token-test',
    BETTERSTACK_STATUS_PAGE_ID: 'sp-1',
    BETTERSTACK_TSTM_RESOURCE_ID: 'res-1',
    BETTERSTACK_TSTM_MONITOR_ID: 'mon-1',
    BETTERSTACK_REQUESTER_EMAIL: 'ops@example.com',
  };
  delete env.STRIPE_SECRET_KEY;
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    calls.push({ method: init?.method ?? 'GET', host: url.hostname, path: url.pathname });
    if (url.pathname.endsWith('/status-updates')) return new Response('{}', { status: 201 });
    return Response.json({ data: [] });
  };
  try {
    await worker.scheduled({ cron: TSTM_STATUS_SYNC_CRON }, env, { waitUntil: async () => {} });
  } finally { globalThis.fetch = originalFetch; }
  assert.ok(dbQueries.length >= 1);
  assert.ok(
    dbQueries.every((sql) => sql.includes('tstm_status_sync_locks')),
    'TSTM cron must only touch the sync lease in D1',
  );
  assert.ok(bucketReads > 0, 'TSTM scheduled sync must read Auto-TSTM objects from the bucket');
  assert.ok(
    calls.some((call) => call.host === 'incidents.betterstack.com' && call.path === '/api/v8/incidents'),
    'TSTM sync must list Better Stack incidents',
  );
  assert.ok(
    calls.some((call) => call.method === 'POST' && call.path.endsWith('/status-updates')),
    'TSTM sync must reconcile the tracked monitor outage report',
  );
});

test('TSTM status sync failures reach Sentry with the scheduled source tag', async () => {
  const bucket = tstmBucketWith({
    'tstm/v1/day1/full.json': storedTstm(),
    'tstm/v1/day2/full.json': storedTstm({ day: 2 }),
    'tstm/v1/ops/betterstack-state.json': JSON.stringify({ monitorOutageReportId: 'down-open' }),
  });
  bucket.put = async () => {};
  const env = {
    ...tstmEnv(bucket),
    SENTRY_DSN: BETA_SENTRY_DSN,
    BETTERSTACK_API_TOKEN: 'token-test',
    BETTERSTACK_STATUS_PAGE_ID: 'sp-1',
    BETTERSTACK_TSTM_RESOURCE_ID: 'res-1',
    BETTERSTACK_TSTM_MONITOR_ID: 'mon-1',
    BETTERSTACK_REQUESTER_EMAIL: 'ops@example.com',
  };
  delete env.STRIPE_SECRET_KEY;
  let statusUpdates = 0;
  const recorder = recordSentryPosts((input) => {
    if (String(input).startsWith('https://incidents.betterstack.com/api/v8/incidents')) {
      return Promise.resolve(Response.json({ data: [] }));
    }
    if (String(input).includes('/status-updates')) {
      statusUpdates += 1;
      return Promise.reject(new Error('update failed with Bearer token-test'));
    }
    return Promise.resolve(new Response(null, { status: 404 }));
  });
  const logs = [];
  const originalError = console.error;
  console.error = (...args) => { logs.push(args.join(' ')); };
  const waits = [];
  try {
    await worker.scheduled({ cron: TSTM_STATUS_SYNC_CRON }, env, { waitUntil: (promise) => waits.push(promise) });
    await Promise.all(waits);
  } finally {
    console.error = originalError;
    recorder.restore();
  }
  assert.equal(statusUpdates, 1);
  assertSentryReport(recorder.calls, 'scheduled-tstm-status-sync-failed', ['token-test']);
  const betaError = logs.find((line) => line.includes('[beta-worker] TSTM status sync failed'));
  assert.ok(betaError, 'beta worker logs the TSTM sync failure');
  assert.match(betaError, /Bearer \[redacted\]/);
  for (const line of logs) {
    assert.ok(!line.includes('token-test'), `console logs must not include the API token: ${line}`);
  }
});

const postTstmStatusSync = (env, {
  authorization = 'Bearer trigger-secret',
  method = 'POST',
  ctx = { waitUntil: async () => {} },
} = {}) => worker.fetch(new Request('https://beta.gfcweather.com/api/internal/tstm-status-sync', {
  method,
  ...(authorization === null ? {} : { headers: { Authorization: authorization } }),
}), env, ctx);

const betterStackEnv = {
  BETTERSTACK_API_TOKEN: 'token-test',
  BETTERSTACK_STATUS_PAGE_ID: 'sp-1',
  BETTERSTACK_TSTM_RESOURCE_ID: 'res-1',
  BETTERSTACK_TSTM_MONITOR_ID: 'mon-1',
  BETTERSTACK_REQUESTER_EMAIL: 'ops@example.com',
};

test('TSTM status sync trigger rejects missing, wrong, or unset credentials without side effects', async () => {
  const bucket = tstmBucketWith({
    'tstm/v1/day1/full.json': storedTstm(),
    'tstm/v1/day2/full.json': storedTstm({ day: 2 }),
  });
  bucket.put = async () => {};
  let fetchCalls = 0;
  const env = {
    ...tstmEnv(bucket),
    ...betterStackEnv,
    OPS_HEARTBEAT_SECRET: 'trigger-secret',
  };
  delete env.STRIPE_SECRET_KEY;
  const missingSecretEnv = { ...env };
  delete missingSecretEnv.OPS_HEARTBEAT_SECRET;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return Response.json({ data: [] });
  };
  try {
    const cases = [
      [env, null],
      [env, 'Bearer wrong'],
      [env, 'Basic trigger-secret'],
      [env, 'Bearer '],
      [{ ...env, OPS_HEARTBEAT_SECRET: '' }, 'Bearer trigger-secret'],
      [missingSecretEnv, 'Bearer trigger-secret'],
    ];
    for (const [caseEnv, authorization] of cases) {
      const response = await postTstmStatusSync(caseEnv, { authorization });
      assert.equal(response.status, 403);
      assert.equal(response.headers.get('Cache-Control'), 'no-store');
      assert.deepEqual(await response.json(), { ok: false });
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(fetchCalls, 0);
  assert.equal(bucket.reads.length, 0);
});

test('TSTM status sync trigger only accepts POST', async () => {
  const bucket = tstmBucketWith({});
  let fetchCalls = 0;
  const env = {
    ...tstmEnv(bucket),
    ...betterStackEnv,
    OPS_HEARTBEAT_SECRET: 'trigger-secret',
  };
  delete env.STRIPE_SECRET_KEY;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return Response.json({ data: [] });
  };
  let response;
  try {
    response = await postTstmStatusSync(env, { method: 'GET' });
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('Allow'), 'POST');
  assert.deepEqual(await response.json(), { ok: false });
  assert.equal(bucket.reads.length, 0);
  assert.equal(fetchCalls, 0);
});

const freshSyncFetch = (calls) => async (input, init) => {
  const url = new URL(String(input));
  const method = init?.method ?? 'GET';
  const body = init?.body ? JSON.parse(init.body) : null;
  calls.push({ method, path: url.pathname, body });
  const route = {
    'GET /api/v8/incidents': () => Response.json({ data: [], pagination: { page: 1, total_pages: 1 } }),
    'GET /api/v4/status-pages/sp-1/status-reports': () => Response.json({ data: [], pagination: { next: null } }),
    'POST /api/v4/status-pages/sp-1/status-reports/late-open/status-updates': () => new Response('{}', { status: 201 }),
    'POST /api/v8/incidents/late-inc/resolve': () => new Response('{}', { status: 200 }),
  }[`${method} ${url.pathname}`];
  if (!route) throw new Error(`unexpected ${method} ${url.pathname}`);
  return route();
};

test('TSTM status sync trigger runs sync and closes late reports after fresh publish', async () => {
  const bucket = tstmBucketWith({
    'tstm/v1/day1/full.json': storedTstm(),
    'tstm/v1/day2/full.json': storedTstm({ day: 2 }),
    'tstm/v1/ops/betterstack-state.json': JSON.stringify({
      lateDegradedReportId: 'late-open',
      lateInternalIncidentId: 'late-inc',
    }),
  });
  const writes = new Map();
  bucket.put = async (key, body) => { writes.set(key, body); };
  const db = new D1Mock();
  const env = {
    ...tstmEnv(bucket, db),
    ...betterStackEnv,
    OPS_HEARTBEAT_SECRET: 'trigger-secret',
  };
  delete env.STRIPE_SECRET_KEY;
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = freshSyncFetch(calls);
  let response;
  try {
    response = await postTstmStatusSync(env);
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(db.tstmStatusSyncLocks.size, 0);
  const updates = calls.filter((call) => call.path.endsWith('/late-open/status-updates'));
  assert.equal(updates.length, 1);
  assert.match(updates[0].body.message, /fresh again/);
  assert.equal(updates[0].body.affected_resources[0].status, 'resolved');
  assert.equal(calls.filter((call) => call.path === '/api/v8/incidents/late-inc/resolve').length, 1);
  const saved = JSON.parse(writes.get('tstm/v1/ops/betterstack-state.json'));
  assert.deepEqual(saved, {
    lateDegradedReportId: null,
    lateInternalIncidentId: null,
    monitorOutageReportId: null,
    trackedMonitorIncidentId: null,
  });
});

test('TSTM status sync trigger and cron skip while another run holds the D1 lease', async () => {
  const db = new D1Mock();
  const lockName = 'betterstack-status-sync';
  db.tstmStatusSyncLocks.set(lockName, {
    lock_name: lockName,
    owner: 'other-run',
    expires_at: Date.now() + 60_000,
  });
  const bucket = tstmBucketWith({
    'tstm/v1/day1/full.json': storedTstm(),
    'tstm/v1/day2/full.json': storedTstm({ day: 2 }),
  });
  bucket.put = async () => {};
  const env = {
    ...tstmEnv(bucket, db),
    ...betterStackEnv,
    OPS_HEARTBEAT_SECRET: 'trigger-secret',
  };
  delete env.STRIPE_SECRET_KEY;
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = freshSyncFetch(calls);
  let triggerResponse;
  try {
    triggerResponse = await postTstmStatusSync(env);
    await worker.scheduled({ cron: TSTM_STATUS_SYNC_CRON }, env, { waitUntil: async () => {} });
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(triggerResponse.status, 200);
  assert.deepEqual(await triggerResponse.json(), { ok: true, skipped: true });
  assert.equal(bucket.reads.length, 0);
  assert.equal(calls.length, 0);
  assert.equal(db.tstmStatusSyncLocks.get(lockName).owner, 'other-run');
});

test('TSTM status sync trigger takes over an expired D1 lease and releases it', async () => {
  const db = new D1Mock();
  const lockName = 'betterstack-status-sync';
  db.tstmStatusSyncLocks.set(lockName, {
    lock_name: lockName,
    owner: 'stale-run',
    expires_at: Date.now() - 1,
  });
  const bucket = tstmBucketWith({
    'tstm/v1/day1/full.json': storedTstm(),
    'tstm/v1/day2/full.json': storedTstm({ day: 2 }),
  });
  bucket.put = async () => {};
  const env = {
    ...tstmEnv(bucket, db),
    ...betterStackEnv,
    OPS_HEARTBEAT_SECRET: 'trigger-secret',
  };
  delete env.STRIPE_SECRET_KEY;
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = freshSyncFetch(calls);
  let response;
  try {
    response = await postTstmStatusSync(env);
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.deepEqual(calls.map((call) => `${call.method} ${call.path}`), [
    'GET /api/v8/incidents',
    'GET /api/v4/status-pages/sp-1/status-reports',
    'GET /api/v4/status-pages/sp-1/status-reports',
    'GET /api/v8/incidents',
  ]);
  assert.equal(db.tstmStatusSyncLocks.size, 0);
});

test('TSTM status sync still runs when the D1 lease cannot be acquired', async () => {
  const brokenDb = { prepare: () => { throw new Error('no such table: tstm_status_sync_locks'); } };
  const bucket = tstmBucketWith({
    'tstm/v1/day1/full.json': storedTstm(),
    'tstm/v1/day2/full.json': storedTstm({ day: 2 }),
  });
  bucket.put = async () => {};
  const env = { ...tstmEnv(bucket, brokenDb), ...betterStackEnv, OPS_HEARTBEAT_SECRET: 'trigger-secret' };
  delete env.STRIPE_SECRET_KEY;
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = freshSyncFetch(calls);
  let response;
  try {
    response = await postTstmStatusSync(env);
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(calls.length, 4);
});

test('TSTM status sync trigger reports skipped when the bucket cannot persist or ops state is unreadable', async () => {
  const corrupt = tstmBucketWith({
    'tstm/v1/day1/full.json': storedTstm(),
    'tstm/v1/day2/full.json': storedTstm({ day: 2 }),
    'tstm/v1/ops/betterstack-state.json': 'not-json',
  });
  corrupt.put = async () => {};
  const readOnly = tstmBucketWith({
    'tstm/v1/day1/full.json': storedTstm(),
    'tstm/v1/day2/full.json': storedTstm({ day: 2 }),
  });
  let fetchCalls = 0;
  const originalFetch = globalThis.fetch;
  const originalError = console.error;
  console.error = () => {};
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return Response.json({ data: [], pagination: { page: 1, total_pages: 1 } });
  };
  try {
    for (const bucket of [corrupt, readOnly]) {
      const env = {
        ...tstmEnv(bucket),
        ...betterStackEnv,
        OPS_HEARTBEAT_SECRET: 'trigger-secret',
      };
      delete env.STRIPE_SECRET_KEY;
      const response = await postTstmStatusSync(env);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { ok: true, skipped: true });
    }
  } finally {
    console.error = originalError;
    globalThis.fetch = originalFetch;
  }
  assert.equal(fetchCalls, 0);
});

test('TSTM status sync trigger respects disabled capability with tracked-state teardown only', async () => {
  const bucket = tstmBucketWith({
    'tstm/v1/ops/betterstack-state.json': JSON.stringify({ lateDegradedReportId: 'late-open' }),
  });
  bucket.put = async () => {};
  const env = {
    ...tstmEnv(bucket),
    ...betterStackEnv,
    OPS_HEARTBEAT_SECRET: 'trigger-secret',
    TSTM_GENERATION_ENABLED: 'false',
  };
  delete env.STRIPE_SECRET_KEY;
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    calls.push(`${init?.method ?? 'GET'} ${url.pathname}`);
    if (url.pathname.endsWith('/status-updates')) return new Response('{}', { status: 201 });
    throw new Error(`unexpected ${url.pathname}`);
  };
  let response;
  try {
    response = await postTstmStatusSync(env);
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, skipped: true });
  assert.deepEqual(calls, ['POST /api/v4/status-pages/sp-1/status-reports/late-open/status-updates']);
});

/** Runs the trigger with Auto-TSTM disabled and one tracked late report, returning the Better Stack calls. */
const triggerDisabledTeardown = async (db) => {
  const bucket = tstmBucketWith({
    'tstm/v1/ops/betterstack-state.json': JSON.stringify({ lateDegradedReportId: 'late-open' }),
  });
  bucket.put = async () => {};
  const env = {
    ...tstmEnv(bucket, db),
    ...betterStackEnv,
    OPS_HEARTBEAT_SECRET: 'trigger-secret',
    TSTM_GENERATION_ENABLED: 'false',
  };
  delete env.STRIPE_SECRET_KEY;
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    calls.push(`${init?.method ?? 'GET'} ${new URL(String(input)).pathname}`);
    return new Response('{}', { status: 201 });
  };
  try {
    await postTstmStatusSync(env);
  } finally {
    globalThis.fetch = originalFetch;
  }
  return calls;
};

test('TSTM disabled teardown skips while another run holds the D1 lease', async () => {
  const db = new D1Mock();
  db.tstmStatusSyncLocks.set('betterstack-status-sync', {
    lock_name: 'betterstack-status-sync',
    owner: 'other-run',
    expires_at: Date.now() + 60_000,
  });
  assert.deepEqual(await triggerDisabledTeardown(db), []);
});

test('TSTM disabled teardown still runs when the D1 lease cannot be acquired', async () => {
  const brokenDb = { prepare: () => { throw new Error('no such table: tstm_status_sync_locks'); } };
  assert.equal((await triggerDisabledTeardown(brokenDb)).length, 1);
});

test('TSTM status sync trigger failures reach Sentry with a triggered source tag', async () => {
  const bucket = tstmBucketWith({
    'tstm/v1/day1/full.json': storedTstm(),
    'tstm/v1/day2/full.json': storedTstm({ day: 2 }),
    'tstm/v1/ops/betterstack-state.json': JSON.stringify({ monitorOutageReportId: 'down-open' }),
  });
  bucket.put = async () => {};
  const env = {
    ...tstmEnv(bucket),
    ...betterStackEnv,
    OPS_HEARTBEAT_SECRET: 'trigger-secret',
    SENTRY_DSN: BETA_SENTRY_DSN,
  };
  delete env.STRIPE_SECRET_KEY;
  const recorder = recordSentryPosts((input) => {
    if (String(input).startsWith('https://incidents.betterstack.com/api/v8/incidents')) {
      return Promise.resolve(Response.json({ data: [], pagination: { page: 1, total_pages: 1 } }));
    }
    if (String(input).includes('/status-updates')) {
      return Promise.reject(new Error('update failed with Bearer token-test'));
    }
    return Promise.resolve(new Response(null, { status: 404 }));
  });
  const logs = [];
  const originalError = console.error;
  console.error = (...args) => { logs.push(args.join(' ')); };
  const waits = [];
  let response;
  try {
    response = await postTstmStatusSync(env, { ctx: { waitUntil: (promise) => waits.push(promise) } });
    await Promise.all(waits);
  } finally {
    console.error = originalError;
    recorder.restore();
  }
  assert.equal(response.status, 500);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await response.json(), { ok: false });
  assertSentryReport(recorder.calls, 'triggered-tstm-status-sync-failed', ['token-test']);
  assert.ok(logs.some((line) => line.includes('triggered TSTM status sync failed')));
  for (const line of logs) {
    assert.ok(!line.includes('token-test'), `console logs must not include the API token: ${line}`);
  }
});

test('unknown scheduled cron is reported to Sentry and skips Stripe and retention cleanup', async () => {
  let retentionRuns = 0;
  let bucketReads = 0;
  const db = { prepare: () => ({ run: async () => { retentionRuns += 1; } }) };
  const env = {
    ...createEnv(db),
    SENTRY_DSN: BETA_SENTRY_DSN,
    TSTM_GENERATION_ENABLED: 'true',
    TSTM_BUCKET: { get: async () => { bucketReads += 1; return null; }, put: async () => {} },
  };
  delete env.STRIPE_SECRET_KEY;
  const recorder = recordSentryPosts();
  try {
    await worker.scheduled({ cron: '99 99 * * *' }, env);
  } finally {
    recorder.restore();
  }
  assert.equal(retentionRuns, 0);
  assert.equal(bucketReads, 0);
  assertSentryReport(recorder.calls, 'scheduled-unknown-cron');
});

function cleanupRecorder() {
  return {
    retentionRuns: 0,
    purgeRuns: 0,
    prepare(sql) {
      return { run: async () => {
        if (sql.startsWith('DELETE FROM share_links')) this.purgeRuns += 1;
        if (/^DELETE FROM (product_metric_events|stripe_events) /.test(sql)) this.retentionRuns += 1;
      } };
    },
  };
}

test('scheduled handler without a cron still runs Stripe retention cleanup', async () => {
  const db = cleanupRecorder();
  const env = { ...createEnv(db) };
  delete env.STRIPE_SECRET_KEY;
  await worker.scheduled({}, env);
  assert.equal(db.retentionRuns, 2);
  assert.equal(db.purgeRuns, 1);
});

test('daily cleanup cron still runs retention and not TSTM sync', async () => {
  const db = cleanupRecorder();
  let bucketReads = 0;
  const env = {
    ...createEnv(db),
    TSTM_GENERATION_ENABLED: 'true',
    TSTM_BUCKET: { get: async () => { bucketReads += 1; return null; }, put: async () => {} },
  };
  delete env.STRIPE_SECRET_KEY;
  assert.equal(STRIPE_CLEANUP_CRON, '0 4 * * *');
  const config = parseJsonc(await readFile(new URL('./wrangler.beta.clerk-d1.jsonc', import.meta.url), 'utf8'));
  assert.ok(config.triggers.crons.includes(STRIPE_CLEANUP_CRON));
  assert.ok(config.triggers.crons.includes(TSTM_STATUS_SYNC_CRON));
  await worker.scheduled({ cron: STRIPE_CLEANUP_CRON }, env);
  assert.equal(db.retentionRuns, 2);
  assert.equal(db.purgeRuns, 1);
  assert.equal(bucketReads, 0);
});

test('daily cleanup reports a missing reminder delivery migration and still runs retention', async () => {
  const steps = [];
  const db = {
    prepare(query) {
      if (query.startsWith('DELETE FROM share_links')) {
        return { run: async () => { steps.push('share-link purge'); } };
      }
      if (query.includes('INSERT INTO premium_trial_reminders')) {
        return { bind: () => ({ run: async () => { steps.push('queue'); } }) };
      }
      if (query.includes("delivery_status = 'pending'")) {
        steps.push('delivery');
        throw new Error('no such column: delivery_status');
      }
      return { run: async () => { steps.push('retention'); } };
    },
  };
  const env = {
    ...createEnv(db),
    SENTRY_DSN: BETA_SENTRY_DSN,
    PUBLIC_ORIGIN: 'https://gfcweather.com',
    PREMIUM_TRIAL_ENABLED: 'true',
    PREMIUM_TRIAL_EMAIL: { send: async () => {} },
  };
  delete env.STRIPE_SECRET_KEY;
  const recorder = recordSentryPosts();
  try {
    await worker.scheduled({ cron: STRIPE_CLEANUP_CRON }, env);
  } finally { recorder.restore(); }
  assert.deepEqual(steps, ['queue', 'delivery', 'retention', 'retention', 'share-link purge']);
  assertSentryReport(recorder.calls, 'scheduled-trial-reminder-delivery-failed');
});

test('with the trial flag off the daily job queues and sends no trial reminders', async () => {
  const queries = [];
  const sent = [];
  const db = {
    prepare(query) {
      queries.push(query);
      return { bind: () => ({ run: async () => ({}) }), run: async () => ({}), all: async () => ({ results: [] }) };
    },
  };
  const env = {
    ...createEnv(db),
    PUBLIC_ORIGIN: 'https://gfcweather.com',
    PREMIUM_TRIAL_EMAIL: { send: async (message) => { sent.push(message); } },
  };
  delete env.PREMIUM_TRIAL_ENABLED;
  delete env.STRIPE_SECRET_KEY;
  await worker.scheduled({ cron: STRIPE_CLEANUP_CRON }, env);
  assert.equal(queries.some((query) => query.includes('premium_trial')), false);
  assert.deepEqual(sent, []);
  assert.ok(queries.some((query) => query.includes('DELETE FROM product_metric_events')));
});

test('the billing config omits the trial flag while it is off', async () => {
  const env = createEnv();
  delete env.PREMIUM_TRIAL_ENABLED;
  const response = await worker.fetch(new Request('https://beta.gfcweather.com/api/billing/config'), env);
  assert.equal(response.status, 200);
  assert.equal('premiumTrialEnabled' in (await response.json()), false);
});

test('scheduled retention cleanup failures reach Sentry scrubbed without failing the handler', async () => {
  const db = { prepare: () => ({ run: async () => { throw new Error('retention delete failed for user_999 test@example.com'); } }) };
  const env = { ...createEnv(db), SENTRY_DSN: BETA_SENTRY_DSN };
  delete env.STRIPE_SECRET_KEY;
  const recorder = recordSentryPosts();
  try {
    await worker.scheduled({ cron: STRIPE_CLEANUP_CRON }, env);
  } finally { recorder.restore(); }
  const eventCalls = (source) => recorder.calls.filter((call) => parseSentryEnvelope(call.init.body).payload.tags.source === source);
  assertSentryReport(eventCalls('scheduled-share-link-purge-failed'), 'scheduled-share-link-purge-failed', ['user_999', 'test@example.com']);
  assertSentryReport(eventCalls('scheduled-retention-cleanup-failed'), 'scheduled-retention-cleanup-failed', ['user_999', 'test@example.com']);
});

test('cloud cycle writes accept a Winter envelope only when metadata names the same workspace', async () => {
  const db = new D1Mock();
  db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
  const env = createEnv(db);
  const payloadJson = JSON.stringify({
    schemaVersion: 1,
    workspaceId: 'winter',
    forecast: { discussion: 'Snow', amountUnit: 'inches', windows: [], layers: [], areas: [], timeline: [] },
  });
  const cycle = { id: 'winter-1', label: 'Winter', cycleDate: '2026-12-21', payloadJson };
  const winterMetadata = (workspaceId) => clientCycleMetadata({ id: 'winter-1', label: 'Winter', cycleDate: '2026-12-21', workspaceId });
  await withClerkFetch(async () => {
    const untagged = await call('/api/cloud-cycles', env, { method: 'POST', body: { ...cycle, metadata: winterMetadata(undefined) } });
    assert.equal(untagged.status, 400);
    const mismatched = await call('/api/cloud-cycles', env, { method: 'POST', body: { ...cycle, metadata: winterMetadata('severe') } });
    assert.equal(mismatched.status, 400);
    assert.equal(db.cloudCycles.has('user_beta_test:winter-1'), false);
    const matched = await call('/api/cloud-cycles', env, { method: 'POST', body: { ...cycle, metadata: winterMetadata('winter') } });
    // Follow the live beta flag: when winterWorkspace is off for beta, a Winter save must be refused.
    const winterEnabled = resolveFlag('winterWorkspace', 'beta') === true;
    assert.equal(matched.status, winterEnabled ? 200 : 400, await matched.clone().text());
    if (winterEnabled) assert.equal(JSON.parse(db.cloudCycles.get('user_beta_test:winter-1').metadata_json).workspaceId, 'winter');
  });
});

// Only reachable while winterWorkspace is on for beta: with the flag off the flag gate refuses first and the schema is never exercised.
// The schema itself is covered with winterEnabled set in server/cloud-cycle-payload.test.js.
const winterFlagOnForBeta = resolveFlag('winterWorkspace', 'beta') === true;
test('cloud cycle writes reject a Winter envelope that breaks the Winter schema', { skip: winterFlagOnForBeta ? false : 'winterWorkspace is off for beta; schema covered in server/cloud-cycle-payload.test.js' }, async () => {
  const db = new D1Mock();
  db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
  const env = createEnv(db);
  const payloadJson = JSON.stringify({
    schemaVersion: 1,
    workspaceId: 'winter',
    forecast: { discussion: 'Snow', amountUnit: 'miles', windows: [], layers: [], areas: [], timeline: [] },
  });
  await withClerkFetch(async () => {
    const response = await call('/api/cloud-cycles', env, { method: 'POST', body: { id: 'winter-bad', label: 'Winter', cycleDate: '2026-12-21', payloadJson, metadata: clientCycleMetadata({ id: 'winter-bad', label: 'Winter', cycleDate: '2026-12-21', workspaceId: 'winter' }) } });
    assert.equal(response.status, 400);
    assert.equal(db.cloudCycles.has('user_beta_test:winter-bad'), false);
  });
});

const outlookVersion = (version, overrides = {}) => ({ version, status: 'completed', createdAt: '2026-10-01T00:00:00.000Z', ...overrides });
const workflowMetadata = (overrides = {}) => ({
  id: 'workflow-1', workflowId: 'workflow-1', cycleDate: '2026-10-15', status: 'completed',
  outlookVersions: [outlookVersion(1)], createdAt: '2026-10-01T00:00:00.000Z', updatedAt: '2026-10-01T00:00:00.000Z', ...overrides,
});

const cycleMetadataRefusals = [
  ['forecastDays above 8', { forecastDays: 9 }],
  ['negative forecastDays', { forecastDays: -1 }],
  ['fractional forecastDays', { forecastDays: 1.5 }],
  ['string forecastDays', { forecastDays: '3' }],
  ['totalOutlooks above 100000', { totalOutlooks: 100001 }],
  ['negative totalFeatures', { totalFeatures: -1 }],
  ['non-boolean isReadOnly', { isReadOnly: 'no' }],
  ['payloadHash over 128', { payloadHash: 'x'.repeat(129) }],
  ['missing createdAt', { createdAt: undefined }],
  ['updatedAt over 64', { updatedAt: 'x'.repeat(65) }],
  ['metadata id that is not the cycle id', { id: 'other-cycle' }],
  ['metadata label over 200', { label: 'x'.repeat(201) }],
  ['unknown workspaceId', { workspaceId: 'bogus' }],
  ['unknown metadata key', { extraField: true }],
  ['workflow cycleDate that differs from the cycle', { workflowMetadata: workflowMetadata({ cycleDate: '2026-10-16' }) }],
  ['workflow status outside the enum', { workflowMetadata: workflowMetadata({ status: 'done' }) }],
  ['workflow with the awareness key cycleId', { workflowMetadata: { ...workflowMetadata(), cycleId: 'cycle-refused' } }],
  ['33 outlook versions', { workflowMetadata: workflowMetadata({ outlookVersions: Array.from({ length: 33 }, (_, index) => outlookVersion(index + 1)) }) }],
  ['outlook status outside the enum', { workflowMetadata: workflowMetadata({ outlookVersions: [outlookVersion(1, { status: 'pending' })] }) }],
];

test('cloud cycle saves refuse metadata the Firestore rule refuses and store nothing', async () => {
  await withClerkFetch(async () => {
    for (const [name, override] of cycleMetadataRefusals) {
      const db = new D1Mock();
      db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
      const metadata = clientCycleMetadata({ id: 'cycle-refused', ...override });
      const response = await saveCycle(createEnv(db), cycleBody({ metadata }));
      assert.equal(response.status, 400, name);
      assert.equal(db.cloudCycles.size, 0, `${name} stored a row`);
    }
  });
});

test('cloud cycle saves accept client-shaped metadata at the rule boundaries', async () => {
  const db = new D1Mock();
  db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
  const metadata = clientCycleMetadata({
    id: 'cycle-edge', label: 'x'.repeat(200), forecastDays: 8, totalOutlooks: 100000, totalFeatures: 0, payloadHash: 'h'.repeat(128),
    workflowMetadata: workflowMetadata({ outlookVersions: [outlookVersion(1), outlookVersion(2, { status: 'skipped', derivedFrom: 1 })] }),
  });
  await withClerkFetch(async () => {
    const response = await saveCycle(createEnv(db), cycleBody({ id: 'cycle-edge', metadata }));
    assert.equal(response.status, 200, await response.clone().text());
  });
});

// Workers Rate Limiting bindings: a refusing binding must stop the request before any D1 or Stripe work,
// and the key must be the signed-in Clerk user, so one user's budget never spends another's.
const refusingLimiter = (keys) => ({
  limit: async ({ key }) => {
    keys.push(key);
    return { success: false };
  },
});

test('cloud cycle saves past the save limit answer 429 before any D1 write, keyed by the signed-in user', async () => {
  const db = new D1Mock();
  db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
  const keys = [];
  const env = { ...createEnv(db), CLOUD_CYCLE_SAVE_RATE_LIMIT: refusingLimiter(keys) };
  const cycle = { id: 'cycle-limited', label: 'Morning', cycleDate: '2026-10-15', metadata: clientCycleMetadata({ id: 'cycle-limited' }), payloadJson: '{}' };
  await withClerkFetch(async () => {
    const response = await call('/api/cloud-cycles', env, { method: 'POST', body: cycle });
    assert.equal(response.status, 429);
    assert.equal(response.headers.get('Retry-After'), '60');
    assert.deepEqual(await response.json(), { error: 'Too many cloud cycle saves right now. Please wait a moment and try again.' });
    assert.deepEqual(keys, ['user_beta_test']);
    assert.equal(db.cloudCycles.has('user_beta_test:cycle-limited'), false);
  });
});

test('cloud cycle saves go through when the rate limit binding fails, so an outage never blocks a legitimate save', async () => {
  const db = new D1Mock();
  db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
  const env = { ...createEnv(db), CLOUD_CYCLE_SAVE_RATE_LIMIT: { limit: async () => { throw new Error('binding offline'); } } };
  const cycle = { id: 'cycle-outage', label: 'Morning', cycleDate: '2026-10-15', metadata: clientCycleMetadata({ id: 'cycle-outage' }), payloadJson: '{}' };
  await withClerkFetch(async () => {
    assert.equal((await call('/api/cloud-cycles', env, { method: 'POST', body: cycle })).status, 200);
    assert.equal(db.cloudCycles.has('user_beta_test:cycle-outage'), true);
  });
});

test('billing checkout past the checkout limit answers 429 before any Stripe call, keyed by the signed-in user', async () => {
  const keys = [];
  const env = {
    ...createEnv(),
    STRIPE_SECRET_KEY: 'sk_test',
    STRIPE_PRICE_MONTHLY: 'price_monthly',
    BILLING_CHECKOUT_RATE_LIMIT: refusingLimiter(keys),
  };
  await withClerkFetch(async () => {
    await withStripeFetch(async () => {
      const response = await call('/api/billing/checkout', env, { method: 'POST', body: { plan: 'monthly' } });
      assert.equal(response.status, 429);
      assert.equal(response.headers.get('Retry-After'), '60');
      assert.deepEqual(keys, ['user_beta_test']);
    }, () => {
      throw new Error('Stripe must not be called while checkout is rate limited');
    });
  });
});

test('billing portal past the portal limit answers 429 before any D1 or Stripe work, keyed by client IP', async () => {
  const keys = [];
  const env = {
    ...createEnv(),
    STRIPE_SECRET_KEY: 'sk_test',
    BILLING_PORTAL_RATE_LIMIT: refusingLimiter(keys),
  };
  const response = await worker.fetch(new Request('https://beta.gfcweather.com/api/billing/portal', {
    method: 'POST', headers: { 'cf-connecting-ip': '203.0.113.7' },
  }), env);
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('Retry-After'), '60');
  assert.deepEqual(keys, ['203.0.113.7']);
});

test('metrics events over the 2kb VPS body cap answer 413 before any D1 write', async () => {
  const db = new D1Mock();
  const oversized = { event: 'cycle_saved', installationId: 'x'.repeat(2100) };
  await withClerkFetch(async () => {
    const response = await call('/api/metrics/event', createEnv(db), { method: 'POST', body: oversized });
    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: 'Request body is too large.' });
  });
});

test('the Stripe webhook past its per-IP limit answers 429 before reading the body, keyed by the client IP', async () => {
  const keys = [];
  const env = { ...createEnv(), STRIPE_WEBHOOK_SECRET: 'whsec_test', BILLING_WEBHOOK_RATE_LIMIT: refusingLimiter(keys) };
  const response = await worker.fetch(new Request('https://beta.gfcweather.com/api/billing/webhook', {
    method: 'POST', headers: { 'cf-connecting-ip': '203.0.113.7' }, body: '{}',
  }), env);
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('Retry-After'), '60');
  assert.deepEqual(keys, ['203.0.113.7']);
});

// A JSON body of exactly `bytes` bytes once serialized, padded with a field the route ignores.
const bodyOfBytes = (base, bytes) => ({ ...base, pad: 'x'.repeat(bytes - JSON.stringify({ ...base, pad: '' }).length) });

test('billing checkout accepts a body of exactly its 8kb cap and refuses one byte more before any Stripe call', async () => {
  const env = { ...createEnv(), STRIPE_SECRET_KEY: 'sk_test', STRIPE_PRICE_MONTHLY: 'price_monthly' };
  const atCap = bodyOfBytes({ plan: 'monthly' }, 8192);
  const overCap = bodyOfBytes({ plan: 'monthly' }, 8193);
  assert.equal(JSON.stringify(atCap).length, 8192);
  assert.equal(JSON.stringify(overCap).length, 8193);
  const stripeUrls = [];
  await withClerkFetch(async () => {
    const accepted = await call('/api/billing/checkout', env, { method: 'POST', body: atCap });
    assert.equal(accepted.status, 200, await accepted.clone().text());
    const refused = await call('/api/billing/checkout', env, { method: 'POST', body: overCap });
    assert.equal(refused.status, 413);
    assert.deepStrictEqual(await refused.json(), { error: 'Request body is too large.' });
    assert.equal(stripeUrls.length, 1);
  }, (url) => {
    stripeUrls.push(url);
    return Response.json({ url: 'https://checkout.stripe.test/session' });
  });
});

test('billing portal accepts a body of exactly its 8kb cap and refuses one byte more before any Stripe call', async () => {
  const db = new D1Mock();
  db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true, stripeCustomerId: 'cus_beta' }));
  const env = { ...createEnv(db), STRIPE_SECRET_KEY: 'sk_test' };
  const atCap = bodyOfBytes({ returnUrl: 'https://beta.gfcweather.com/account' }, 8192);
  const overCap = bodyOfBytes({ returnUrl: 'https://beta.gfcweather.com/account' }, 8193);
  assert.equal(JSON.stringify(atCap).length, 8192);
  assert.equal(JSON.stringify(overCap).length, 8193);
  const stripeUrls = [];
  await withClerkFetch(async () => {
    const accepted = await call('/api/billing/portal', env, { method: 'POST', body: atCap });
    assert.equal(accepted.status, 200, await accepted.clone().text());
    const refused = await call('/api/billing/portal', env, { method: 'POST', body: overCap });
    assert.equal(refused.status, 413);
    assert.deepStrictEqual(await refused.json(), { error: 'Request body is too large.' });
    assert.equal(stripeUrls.length, 1);
  }, (url) => {
    stripeUrls.push(url);
    return Response.json({ url: 'https://billing.stripe.test/portal' });
  });
});

test('cloud cycle saves accept a wrapped request over the 750kb payload cap, up to the 800kb VPS body cap', async () => {
  const db = new D1Mock();
  db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
  const env = createEnv(db);
  // The payload stays within the 750,000-byte D1 trigger. The wrapped request is larger than that and within 819,200.
  const payloadJson = `{"pad":"${'x'.repeat(749_790)}"}`;
  const body = { id: 'cycle-wrapped', label: 'Morning', cycleDate: '2026-10-15', metadata: clientCycleMetadata({ id: 'cycle-wrapped' }), payloadJson };
  const wrappedBytes = JSON.stringify(body).length;
  assert.ok(new TextEncoder().encode(payloadJson).length <= 750_000);
  assert.ok(wrappedBytes > 750_000 && wrappedBytes <= 819_200, `wrapped request is ${wrappedBytes} bytes`);
  await withClerkFetch(async () => {
    const response = await call('/api/cloud-cycles', env, { method: 'POST', body });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal(db.cloudCycles.has('user_beta_test:cycle-wrapped'), true);
  });
});

test('cloud cycle saves refuse a request over the 800kb VPS body cap before any D1 write', async () => {
  const db = new D1Mock();
  db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
  const payloadJson = `{"pad":"${'x'.repeat(819_200)}"}`;
  const body = { id: 'cycle-over-cap', label: 'Morning', cycleDate: '2026-10-15', metadata: clientCycleMetadata({ id: 'cycle-over-cap' }), payloadJson };
  assert.ok(JSON.stringify(body).length > 819_200);
  await withClerkFetch(async () => {
    const response = await call('/api/cloud-cycles', createEnv(db), { method: 'POST', body });
    assert.equal(response.status, 413);
    assert.deepStrictEqual(await response.json(), { error: 'Request body is too large.' });
    assert.equal(db.cloudCycles.has('user_beta_test:cycle-over-cap'), false);
  });
});

test('HEAD on Auto-TSTM reads is refused once the read budget is spent, before any R2 read', async () => {
  const bucket = tstmBucketWith({ 'tstm/v1/day1/full.json': storedTstm() });
  const keys = [];
  const env = { ...tstmEnv(bucket), TSTM_READ_RATE_LIMIT: refusingLimiter(keys) };
  for (const path of ['/api/tstm/latest?day=1&period=full', '/api/tstm/status']) {
    const response = await worker.fetch(new Request(`https://beta.gfcweather.com${path}`, {
      method: 'HEAD', headers: { 'cf-connecting-ip': '203.0.113.7' },
    }), env);
    assert.equal(response.status, 429, `HEAD ${path}`);
  }
  assert.deepEqual(keys, ['203.0.113.7', '203.0.113.7']);
  assert.deepEqual(bucket.reads, []);
});

test('an Auto-TSTM 429 carries the same CORS headers as its data answers, so an allowed browser origin can read the refusal', async () => {
  const bucket = tstmBucketWith({ 'tstm/v1/day1/full.json': storedTstm() });
  const env = { ...tstmEnv(bucket), TSTM_READ_RATE_LIMIT: refusingLimiter([]) };
  const origin = 'https://beta.gfcweather.com';
  const refused = await worker.fetch(new Request('https://beta.gfcweather.com/api/tstm/status', {
    headers: { Origin: origin, 'cf-connecting-ip': '203.0.113.7' },
  }), env);
  assert.equal(refused.status, 429);
  assert.equal(refused.headers.get('Access-Control-Allow-Origin'), origin);
  assert.match(refused.headers.get('Vary') ?? '', /Origin/);
  assert.equal(refused.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(refused.headers.get('Retry-After'), '60');
});

test('a disabled Auto-TSTM deployment answers 404 before the read limiter, so it spends no read budget', async () => {
  const bucket = tstmBucketWith({ 'tstm/v1/day1/full.json': storedTstm() });
  const keys = [];
  const env = { ...tstmEnv(bucket), TSTM_GENERATION_ENABLED: 'false', TSTM_READ_RATE_LIMIT: refusingLimiter(keys) };
  const response = await worker.fetch(new Request('https://beta.gfcweather.com/api/tstm/latest?day=1&period=full', {
    headers: { 'cf-connecting-ip': '203.0.113.7' },
  }), env);
  assert.equal(response.status, 404);
  assert.deepStrictEqual(await response.json(), { error: 'Auto-TSTM is not enabled on this deployment.' });
  assert.deepEqual(keys, []);
  assert.deepEqual(bucket.reads, []);
});

test('cloud cycle saves refuse with 400 a payload over the 750kb cap inside an accepted request body', async () => {
  const db = new D1Mock();
  db.entitlements.set('user_beta_test', JSON.stringify({ premiumActive: true }));
  const payloadJson = `{"pad":"${'x'.repeat(750_000)}"}`;
  const body = { id: 'cycle-big-payload', label: 'Morning', cycleDate: '2026-10-15', metadata: clientCycleMetadata({ id: 'cycle-big-payload' }), payloadJson };
  assert.ok(JSON.stringify(body).length <= 819_200);
  await withClerkFetch(async () => {
    const response = await call('/api/cloud-cycles', createEnv(db), { method: 'POST', body });
    assert.equal(response.status, 400, await response.clone().text());
    assert.equal(db.cloudCycles.has('user_beta_test:cycle-big-payload'), false);
  });
});

test('a deleted account is not re-imported from the migration snapshot', async () => {
  const db = new D1Mock();
  const env = createEnv(db, {
    uid: 'firebase_old_uid', email: 'test@example.com', userSettings: { darkMode: true },
    cloudCycles: [{ id: 'cycle-old', label: 'Old cycle', cycleDate: '2026-10-15', payloadJson: '{}', metadata: {} }],
    workflowAwareness: [], customProducts: [],
  });
  const secret = Buffer.from('clerk-webhook-test-secret');
  env.CLERK_WEBHOOK_SIGNING_SECRET = `whsec_${secret.toString('base64')}`;
  const deleteUser = () => {
    const body = JSON.stringify({ type: 'user.deleted', data: { id: 'user_beta_test' } });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', secret).update(`msg_1.${timestamp}.${body}`).digest('base64');
    return worker.fetch(new Request('https://beta.gfcweather.com/api/webhooks/clerk', {
      method: 'POST', body,
      headers: { 'svix-id': 'msg_1', 'svix-timestamp': timestamp, 'svix-signature': `v1,${signature}` },
    }), env, { waitUntil() {} });
  };

  await withClerkFetch(async () => {
    assert.equal((await call('/api/me/bootstrap', env)).status, 200);
    assert.equal(db.cloudCycles.size, 1);
    const deleted = await deleteUser();
    assert.equal(deleted.status, 200, await deleted.clone().text());
    assert.equal((await call('/api/me/bootstrap', env)).status, 200);
    assert.equal(db.cloudCycles.size, 0);
    assert.equal(db.users.get('user_beta_test').legacy_uid ?? null, null);
    assert.ok(db.deletedSnapshots.has('uid:firebase_old_uid'));
    // An email changed since the import leaves only the legacy uid to match on.
    db.users.delete('user_beta_test');
    db.deletedSnapshots.clear();
    db.deletedSnapshots.add('uid:firebase_old_uid');
    assert.equal((await call('/api/me/bootstrap', env)).status, 200);
    assert.equal(db.cloudCycles.size, 0);
  });
});

test('account deletion ends the Stripe customer right away, not at the next cron', async () => {
  const db = new D1Mock();
  const env = createEnv(db);
  const secret = Buffer.from('clerk-webhook-test-secret');
  env.CLERK_WEBHOOK_SIGNING_SECRET = `whsec_${secret.toString('base64')}`;
  env.STRIPE_SECRET_KEY = 'sk_test_unit';
  const calls = [];
  const background = [];
  await withClerkFetch(async () => {
    assert.equal((await call('/api/me/bootstrap', env)).status, 200);
    db.entitlements.set('user_beta_test', JSON.stringify({ stripeCustomerId: 'cus_delete_now' }));
    const clerkFetch = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      if (!String(input).startsWith('https://api.stripe.com/')) return clerkFetch(input, init);
      calls.push(`${init.method} ${new URL(String(input)).pathname}`);
      return Response.json({ deleted: true });
    };
    const body = JSON.stringify({ type: 'user.deleted', data: { id: 'user_beta_test' } });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', secret).update(`msg_2.${timestamp}.${body}`).digest('base64');
    const response = await worker.fetch(new Request('https://beta.gfcweather.com/api/webhooks/clerk', {
      method: 'POST', body,
      headers: { 'svix-id': 'msg_2', 'svix-timestamp': timestamp, 'svix-signature': `v1,${signature}` },
    }), env, { waitUntil: (promise) => background.push(promise) });
    assert.equal(response.status, 200, await response.clone().text());
    await Promise.all(background);
  });
  assert.deepEqual(calls, ['DELETE /v1/customers/cus_delete_now']);
});

/** Stubs Clerk's sign-in token endpoint for the desktop handoff tests and leaves profile lookups to withClerkFetch. */
const withSignInTokenFetch = (handler, action) => withClerkFetch(async () => {
  const profileFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => (String(input) === 'https://api.clerk.com/v1/sign_in_tokens' ? handler(input, init) : profileFetch(input, init));
  try { return await action(); } finally { globalThis.fetch = profileFetch; }
});

const DESKTOP_TICKET = 'ticket_desktop_test_0123456789abcdef';

test('desktop sign-in ticket returns a one-minute Clerk sign-in token for the caller only', async () => {
  const env = createEnv(new D1Mock());
  const seen = [];
  await withSignInTokenFetch((input, init) => {
    seen.push({ init, body: JSON.parse(init.body) });
    return Response.json({ id: 'sit_test', object: 'sign_in_token', user_id: 'user_beta_test', token: DESKTOP_TICKET });
  }, async () => {
    // A body naming another user must not change whose token is minted.
    const response = await call('/api/desktop/sign-in-ticket', env, { method: 'POST', body: { user_id: 'user_someone_else' } });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ticket: DESKTOP_TICKET });
  });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].init.method, 'POST');
  assert.equal(seen[0].init.headers.Authorization, 'Bearer sk_test_worker');
  assert.deepEqual(seen[0].body, { user_id: 'user_beta_test', expires_in_seconds: 60 });
});

test('desktop sign-in ticket requires a verified Clerk session', async () => {
  const env = createEnv(new D1Mock());
  const response = await worker.fetch(new Request('https://beta.gfcweather.com/api/desktop/sign-in-ticket', { method: 'POST' }), env);
  assert.equal(response.status, 401);
});

test('desktop sign-in ticket is refused by the write freeze before any Clerk call', async () => {
  const env = { ...createEnv(new D1Mock()), GFC_WRITE_FREEZE: 'true' };
  let clerkCalls = 0;
  await withSignInTokenFetch(() => { clerkCalls += 1; return Response.json({ token: DESKTOP_TICKET }); }, async () => {
    const response = await call('/api/desktop/sign-in-ticket', env, { method: 'POST' });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, 'write_freeze');
  });
  assert.equal(clerkCalls, 0);
});

test('desktop sign-in ticket past its limit answers 429 before any Clerk call, keyed by the signed-in user', async () => {
  const keys = [];
  const env = { ...createEnv(new D1Mock()), DESKTOP_SIGN_IN_TICKET_RATE_LIMIT: refusingLimiter(keys) };
  let clerkCalls = 0;
  await withSignInTokenFetch(() => { clerkCalls += 1; return Response.json({ token: DESKTOP_TICKET }); }, async () => {
    const response = await call('/api/desktop/sign-in-ticket', env, { method: 'POST' });
    assert.equal(response.status, 429);
    assert.equal(response.headers.get('Retry-After'), '60');
    assert.deepEqual(await response.json(), { error: 'Too many sign-in requests right now. Please wait a moment and try again.' });
  });
  assert.deepEqual(keys, ['user_beta_test']);
  assert.equal(clerkCalls, 0);
});

test('desktop sign-in ticket reports a Clerk failure in plain words and never echoes its body or the ticket', async () => {
  const env = createEnv(new D1Mock());
  const logs = [];
  const originalLog = console.log;
  const originalWarn = console.warn;
  const originalError = console.error;
  const capture = (...args) => { logs.push(args.map(String).join(' ')); };
  console.log = capture;
  console.warn = capture;
  console.error = capture;
  try {
    await withSignInTokenFetch(() => Response.json({ errors: [{ message: `leaked ${DESKTOP_TICKET}` }] }, { status: 500 }), async () => {
      const response = await call('/api/desktop/sign-in-ticket', env, { method: 'POST' });
      assert.equal(response.status, 502);
      const text = await response.text();
      assert.equal(text.includes('leaked'), false);
      assert.deepEqual(JSON.parse(text), { error: 'Could not start the desktop sign-in. Please try again in a moment.' });
    });
  } finally {
    console.log = originalLog;
    console.warn = originalWarn;
    console.error = originalError;
  }
  assert.equal(logs.some((line) => line.includes(DESKTOP_TICKET)), false);
});

test('desktop sign-in ticket treats a Clerk reply without a token as a failure', async () => {
  const env = createEnv(new D1Mock());
  await withSignInTokenFetch(() => Response.json({ id: 'sit_empty', object: 'sign_in_token' }), async () => {
    const response = await call('/api/desktop/sign-in-ticket', env, { method: 'POST' });
    assert.equal(response.status, 502);
  });
});

test('migrated accounts awaiting verification can subscribe unless they carried a subscription', async () => {
  const cases = [
    { entitlement: { billingStatus: 'pending_verification', stripeCustomerId: null, stripeSubscriptionId: null, pendingStripeSync: false }, status: 200 },
    { entitlement: { billingStatus: 'pending_verification', stripeCustomerId: 'cus_old', stripeSubscriptionId: 'sub_old', pendingStripeSync: false }, status: 409 },
  ];
  for (const { entitlement, status } of cases) {
    const db = new D1Mock();
    db.entitlements.set('user_beta_test', JSON.stringify(entitlement));
    const env = { ...createEnv(db), STRIPE_SECRET_KEY: 'sk_test', STRIPE_PRICE_MONTHLY: 'price_monthly' };
    __test.clearAuthCache();
    await withClerkFetch(async () => {
      const response = await call('/api/billing/checkout', env, { method: 'POST', body: { plan: 'monthly' } });
      assert.equal(response.status, status, `${entitlement.stripeSubscriptionId}: ${await response.clone().text()}`);
    }, () => Response.json({ url: 'https://checkout.stripe.test/session' }));
  }
});
