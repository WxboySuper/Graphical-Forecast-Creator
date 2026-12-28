import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import worker from './beta-clerk-d1-worker.mjs';
import { createEnv, createToken, withClerkFetch, clientCycleMetadata, clientWorkflowRecord, hostedProduct } from './beta-api-fixtures.mjs';

const require = createRequire(new URL('../server/analytics-app.js', import.meta.url));
const uid = 'user_beta_test';
const session = { url: 'https://example.invalid/session' };
const billing = {
  STRIPE_SECRET_KEY: 'sk_test_fixture', STRIPE_WEBHOOK_SECRET: 'whsec_fixture',
  STRIPE_PRICE_MONTHLY: 'price_month', STRIPE_PRICE_ANNUAL_STANDARD: 'price_year',
  APP_BASE_URL: 'https://beta.gfcweather.com',
};

function firestore() {
  const rows = new Map();
  const matchingRows = (name, field, operator, value) => [...rows].filter(([key, data]) =>
    key.split('/').length === 2 && key.startsWith(name + '/')
      && (!field || (operator === '==' && data[field] === value)));
  const count = value => ({ get: () => ({ data: () => ({ count: value }) }) });
  const snapshot = key => ({ id: key.split('/').at(-1), exists: rows.has(key), data: () => rows.get(key) });
  const collection = name => ({
    count: () => count(matchingRows(name).length),
    aggregate: () => ({ get: () => ({ data: () => ({
      payloadBytes: matchingRows(name).reduce((sum, [, data]) => sum + Number(data.payloadBytes || 0), 0),
    }) }) }),
    doc: id => {
      const key = name + '/' + id;
      return { key, get: () => snapshot(key), collection: child => collection(key + '/' + child) };
    },
    where: (field, operator, value) => ({
      count: () => count(matchingRows(name, field, operator, value).length),
      select: () => ({ limit: count => ({
        docs: matchingRows(name, field, operator, value).slice(0, count).map(([key]) => snapshot(key)),
      }) }),
    }),
  });
  return {
    rows, collection, getAll: (...refs) => refs.map(ref => ref.get()),
    runTransaction: action => action({
      get: ref => ref.docs ? ref : ref.get(),
      set: (ref, data) => rows.set(ref.key, data),
    }),
  };
}

async function expressServer(t, db) {
  // Load the registrars only after replacing external clients in this isolated test process.
  const fixtureEnv = { SERVER_TARGET: 'beta', SENTRY_BROWSER_DSN: 'https://abc@o123.ingest.sentry.io/123', ...billing };
  const savedEnv = Object.fromEntries(Object.keys(fixtureEnv).map(key => [key, process.env[key]]));
  Object.assign(process.env, fixtureEnv);
  t.after(() => {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const admin = require('./firebase-admin');
  t.mock.method(admin, 'hasFirebaseAdminConfig', () => true);
  t.mock.method(admin, 'getAdminDb', () => db);
  t.mock.method(admin, 'getAdminAuth', () => ({ verifyIdToken: async () => ({ uid }) }));
  const Stripe = require('stripe');
  const sessions = { create: async () => session };
  class FakeStripe {
    checkout = { sessions };
    billingPortal = { sessions };
    webhooks = Stripe.webhooks;
  }
  const stripeModule = require.cache[require.resolve('stripe')];
  t.after(() => { stripeModule.exports = Stripe; });
  stripeModule.exports = FakeStripe;
  const express = require('express');
  const app = express();
  require('./analytics-app').configureApp(app, express);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}

test('production HTTP contracts', async t => {
  const db = firestore();
  const origin = await expressServer(t, db);
  const env = { ...createEnv(), ...billing };
  const localFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected outbound request'); });
  const token = createToken();
  function entitlement(data) {
    db.rows.set('userEntitlements/' + uid, data);
    env.DB.entitlements.set(uid, JSON.stringify(data));
  }
  async function check(method, path, body, expected, signedIn = true, headers = {}) {
    const options = {
      method, headers: { ...headers, ...(signedIn && { Authorization: 'Bearer ' + token }), 'Content-Type': 'application/json' },
      body: JSON.stringify(body), redirect: 'error',
    };
    const route = '/api/' + path;
    const responses = [
      await localFetch(origin + route, options),
      await worker.fetch(new Request(billing.APP_BASE_URL + route, options), env),
    ];
    const statuses = responses.map(r => r.status);
    assert.deepEqual(statuses, Array.isArray(expected) ? expected : [expected, expected], method + ' ' + path + ' VPS/Worker ' + statuses);
    return Promise.all(responses.map(async r => {
      const text = await r.text();
      return text ? JSON.parse(text) : null;
    }));
  }
  const get = (path, status = 200) => check('GET', path, undefined, status);
  const post = (path, body, status = 200) => check('POST', path, body, status);
  const only = async (method, path, body, status = 200) => (await check(method, path, body, [404, status]))[1];

  await withClerkFetch(async () => {
    await t.test('public routes and disabled guidance', async () => {
      assert.deepEqual(await get('health'), [{ ok: true }, { ok: true }]);
      for (const result of await get('capabilities/status')) assert.equal(result.capabilities.TSTM_GENERATION_ENABLED.available, false);
      await get('tstm/latest', 404);
      await get('tstm/status', 404);
      await post('sentry-tunnel', {}, 400);
    });

    const metric = { event: 'cycle_saved', installationId: 'install-test-123' };
    const cycle = { ...clientCycleMetadata(), metadata: clientCycleMetadata(), payloadJson: '{}' };
    for (const [path, body] of Object.entries({
      'metrics/event': metric, 'admin/metrics': undefined, 'cloud-cycles': cycle,
      'billing/checkout': { plan: 'monthly' }, 'billing/portal': {},
    })) {
      await t.test('anonymous ' + path, () => check(body ? 'POST' : 'GET', path, body, 401, false));
    }
    await t.test('metrics validation, event write and admin denial', async () => {
      await get('admin/metrics', 403);
      await post('metrics/event', { ...metric, event: 'unknown' }, 400);
      await post('metrics/event', { ...metric, padding: 'x'.repeat(2048) }, 413);
      await post('metrics/event', metric, 204);
      assert.equal(db.rows.get('userMetrics/' + uid).cyclesCreated, 1);
      assert.equal(env.DB.metricEvents.size, 1);
      process.env.ADMIN_UID_ALLOWLIST = uid;
      env.ADMIN_UID_ALLOWLIST = uid;
      for (const result of await get('admin/metrics?window=7')) {
        assert.equal(result.window, 7);
        assert.ok(result.summary);
        assert.ok(Array.isArray(result.dailyMetrics));
      }
    });
    await t.test('billing config, sessions and webhook signature', async () => {
      const [vps, edge] = await get('billing/config');
      assert.deepEqual(edge, vps);
      await post('billing/webhook', {}, 400);
      const event = { id: 'evt_contract', type: 'unhandled.test', data: { object: {} } };
      const timestamp = Math.floor(Date.now() / 1000);
      const signature = createHmac('sha256', billing.STRIPE_WEBHOOK_SECRET)
        .update(timestamp + '.' + JSON.stringify(event)).digest('hex');
      await check('POST', 'billing/webhook', event, 200, false, { 'Stripe-Signature': 't=' + timestamp + ',v1=' + signature });
      await post('billing/checkout', { plan: 'unknown' }, 400);
      await post('billing/portal', {}, 400);
      assert.deepEqual(await post('billing/checkout', { plan: 'monthly' }), [session, session]);
      entitlement({ stripeCustomerId: 'cus_test' });
      assert.deepEqual(await post('billing/portal', {}), [session, session]);
    });
    await t.test('checkout stays disabled without a return origin', async () => {
      delete process.env.APP_BASE_URL;
      delete env.PUBLIC_ORIGIN;
      try {
        for (const result of await get('billing/config')) assert.equal(result.checkoutEnabled, false);
      } finally {
        process.env.APP_BASE_URL = billing.APP_BASE_URL;
        env.PUBLIC_ORIGIN = billing.APP_BASE_URL;
      }
    });
    await t.test('cycle premium, validation, save and Worker-only CRUD', async () => {
      entitlement({ premiumActive: false });
      await post('cloud-cycles', cycle, 403);
      entitlement({ premiumActive: true });
      await post('cloud-cycles', { ...cycle, payloadJson: '{' }, 400);
      await post('cloud-cycles', { ...cycle, payloadJson: ' '.repeat(749999) + '{}' }, 400);
      const saved = { success: true, data: cycle.id };
      assert.deepEqual(await post('cloud-cycles', cycle), [saved, saved]);
      assert.equal(db.rows.get('cloudCycles/' + cycle.id).userId, uid);
      assert.equal((await only('GET', 'cloud-cycles')).cycles.length, 1);
      const path = 'cloud-cycles/' + cycle.id;
      await only('PATCH', path, { label: 'Updated' });
      assert.equal((await only('GET', path)).cycle.label, 'Updated');
      await only('DELETE', path);
      await only('GET', path, undefined, 404);
    });
    await t.test('payload boundary: exactly 750000 bytes saves and one byte more is refused on both backends', async () => {
      entitlement({ premiumActive: true });
      const id = 'boundary-exact';
      const exact = { ...cycle, id, metadata: clientCycleMetadata({ id }), payloadJson: ' '.repeat(749998) + '{}' };
      assert.equal(new TextEncoder().encode(exact.payloadJson).length, 750000);
      const saved = { success: true, data: id };
      const over = { ...exact, id: 'boundary-over', metadata: clientCycleMetadata({ id: 'boundary-over' }), payloadJson: ' '.repeat(749999) + '{}' };
      try {
        assert.deepEqual(await post('cloud-cycles', exact), [saved, saved]);
        await post('cloud-cycles', over, 400);
      } finally {
        // Remove the row even when an assertion fails, so the quota subtest below starts from the same count on both backends.
        db.rows.delete('cloudCycles/' + id);
        env.DB.cloudCycles.delete(uid + ':' + id);
      }
    });
    await t.test('lapsed premium: Worker keeps reads and deletes and refuses rename', async () => {
      const id = 'lapse-cycle';
      const path = 'cloud-cycles/' + id;
      entitlement({ premiumActive: true });
      await post('cloud-cycles', { ...cycle, id, metadata: clientCycleMetadata({ id }) });
      try {
        entitlement({ premiumActive: false });
        // The VPS has no cloud-cycle read or rename route (Firestore rules serve those), so only the Worker is checked here.
        const listed = await only('GET', 'cloud-cycles');
        assert.ok(listed.cycles.some((row) => row.id === id), 'lapsed account still lists its cycle');
        assert.equal((await only('GET', path)).cycle.id, id, 'lapsed account still loads its cycle');
        const refused = await only('PATCH', path, { label: 'Renamed while lapsed' }, 403);
        assert.equal(refused.error, 'Premium cloud storage is required.');
        assert.equal((await only('GET', path)).cycle.label, cycle.label, 'the refused rename changed nothing');
        assert.deepEqual(await only('DELETE', path), { success: true }, 'lapsed account can still delete');
        await only('GET', path, undefined, 404);
      } finally {
        // Remove the row even when an assertion fails, so the quota subtest below does not see a stray severe cycle.
        db.rows.delete('cloudCycles/' + id);
      }
    });
    await t.test('the hundredth severe cycle fits and the next one conflicts', async () => {
      entitlement({ premiumActive: true });
      db.rows.delete('cloudCycles/' + cycle.id);
      for (let i = 0; i < 99; i++) {
        const id = 'existing-' + i;
        db.rows.set('cloudCycles/' + id, { userId: uid, workspaceId: 'severe' });
        env.DB.cloudCycles.set(uid + ':' + id, { id, user_id: uid, metadata_json: '{"workspaceId":"severe"}' });
      }
      await post('cloud-cycles', cycle);
      await post('cloud-cycles', { ...cycle, id: 'overflow', metadata: clientCycleMetadata({ id: 'overflow' }) }, 409);
    });
    await t.test('Worker account records, workflow and product versions', async () => {
      entitlement({ premiumActive: true });
      await only('PUT', 'user/settings', { settings: { darkMode: true } });
      assert.deepEqual((await only('GET', 'user/settings')).settings, { darkMode: true });
      assert.equal((await only('GET', 'user/entitlement')).entitlement.premiumActive, true);
      assert.ok('metrics' in await only('GET', 'user/metrics'));
      const workflow = 'workflow-awareness';
      await only('PUT', workflow, { record: clientWorkflowRecord() });
      assert.equal((await only('GET', workflow)).records.length, 1);
      await only('DELETE', workflow + '/cycle-1');
      assert.deepEqual((await only('GET', workflow)).records, []);
      const products = 'custom-products';
      const product = hostedProduct();
      await only('POST', products, { product });
      assert.equal((await only('GET', products)).products[0].id, product.id);
      const path = products + '/' + product.id;
      await only('PATCH', path, { product: hostedProduct({ version: 2, updatedAt: '2026-10-02T00:00:00.000Z' }), expectedVersion: 1 });
      await only('DELETE', path, { expectedVersion: 2 });
      assert.deepEqual((await only('GET', products)).products, []);
    });
    await t.test('only Express exposes account deletion', async () => {
      await post('account/delete', { confirmation: 'wrong' }, [400, 404]);
      const [denied] = await post('account/delete', { confirmation: 'DELETE' }, [401, 404]);
      assert.equal(denied.code, 'reauthentication-required');
    });
  }, () => Response.json(session));
});
