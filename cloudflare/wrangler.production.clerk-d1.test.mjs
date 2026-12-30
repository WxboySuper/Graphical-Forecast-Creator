import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseJsonc } from './jsonc-test-helper.mjs';

// The production Clerk+D1 config must run the same Worker with the same bindings as beta. It may differ only in
// names, hostnames, placeholders and the cron list, all listed below. Nothing deploys it yet (see the file header).

const readConfig = async (name) => readFile(new URL(name, import.meta.url), 'utf8');
const beta = parseJsonc(await readConfig('./wrangler.beta.clerk-d1.jsonc'));
const productionSource = await readConfig('./wrangler.production.clerk-d1.jsonc');
const production = parseJsonc(productionSource);

const bindingNames = (list) => list.map((entry) => entry.binding).sort();
const byBinding = (list, key) => Object.fromEntries(list.map((entry) => [entry.binding, entry[key]]));

test('production Clerk+D1 config runs the same Worker entry point and compatibility date as beta', () => {
  assert.equal(production.main, beta.main);
  assert.equal(production.compatibility_date, beta.compatibility_date);
  assert.deepEqual(production.assets, beta.assets);
  assert.deepEqual(production.observability, beta.observability);
});

test('production Clerk+D1 config binds the same D1, R2 and asset bindings as beta', () => {
  assert.deepEqual(bindingNames(production.d1_databases), bindingNames(beta.d1_databases));
  assert.deepEqual(byBinding(production.d1_databases, 'migrations_dir'), byBinding(beta.d1_databases, 'migrations_dir'));
  assert.deepEqual(bindingNames(production.r2_buckets), bindingNames(beta.r2_buckets));
  assert.equal(production.assets.binding, beta.assets.binding);
});

test('production Clerk+D1 config serves the same asset-routing paths as beta', () => {
  assert.deepEqual(production.assets.run_worker_first, beta.assets.run_worker_first);
  assert.ok(production.assets.run_worker_first.includes('/api/*'));
});

test('production Clerk+D1 config declares the same var names as beta, plus the production-only Premium trial', () => {
  assert.deepEqual(Object.keys(production.vars).sort(), [...Object.keys(beta.vars), 'PREMIUM_TRIAL_ENABLED'].sort());
});

test('production Clerk+D1 config keeps its own Worker name and claims only the production app hostname', () => {
  assert.notEqual(production.name, beta.name);
  assert.notEqual(production.name, 'gfc-production');
  const hostnames = production.routes.map((route) => route.pattern);
  assert.equal(hostnames.length, 1);
  assert.equal(hostnames[0], 'app.gfcweather.com');
  assert.equal(production.vars.PUBLIC_ORIGIN, 'https://app.gfcweather.com');
  assert.equal(production.vars.CORS_ALLOWED_ORIGINS, 'https://app.gfcweather.com');
  assert.equal(production.workers_dev, false);
});

test('production Clerk+D1 config has no committed Cloudflare account id', () => {
  assert.equal(production.account_id, undefined);
  assert.doesNotMatch(productionSource, /[0-9a-f]{32}/);
});

test('production Clerk+D1 config uses only the placeholders that cutover must replace', () => {
  const placeholders = [...new Set(productionSource.match(/SET_[A-Z0-9_]+/g) ?? [])].sort();
  assert.deepEqual(placeholders, [
    'SET_AFTER_CREATING_PRODUCTION_D1',
  ]);
  assert.equal(production.d1_databases[0].database_id, 'SET_AFTER_CREATING_PRODUCTION_D1');
});

test('production Clerk+D1 config binds the production R2 buckets that exist today', () => {
  assert.deepEqual(byBinding(production.r2_buckets, 'bucket_name'), {
    FIRESTORE_SNAPSHOT: 'gfc-production-firestore-migration-snapshot',
    TSTM_BUCKET: 'gfc-production-tstm',
  });
});

test('production Clerk+D1 config turns Auto-TSTM on and registers only the daily Stripe cleanup cron', () => {
  assert.equal(production.vars.TSTM_GENERATION_ENABLED, 'true');
  assert.deepEqual(production.triggers.crons, ['0 4 * * *']);
  for (const cron of production.triggers.crons) assert.ok(beta.triggers.crons.includes(cron));
});

test('production Clerk+D1 config enables hosted custom products like beta', () => {
  assert.equal(production.vars.CUSTOM_PRODUCTS_HOSTED_ENABLED, 'true');
  assert.equal(production.vars.CUSTOM_PRODUCTS_HOSTED_ENABLED, beta.vars.CUSTOM_PRODUCTS_HOSTED_ENABLED);
});

test('production Clerk+D1 config uses D1 and R2 names that differ from beta', () => {
  for (const [list, key] of [['d1_databases', 'database_name'], ['r2_buckets', 'bucket_name']]) {
    const betaNames = byBinding(beta[list], key);
    for (const [binding, name] of Object.entries(byBinding(production[list], key))) {
      assert.notEqual(name, betaNames[binding], binding);
    }
  }
});
