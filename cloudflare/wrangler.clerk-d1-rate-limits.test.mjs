import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseJsonc } from './jsonc-test-helper.mjs';

// Pins the VPS-matched Workers Rate Limiting bindings (#2285) in both Clerk+D1 configs. Beta and production
// use the same binding names, limits and 60-second period, but separate namespace IDs so their counters never mix.

const readConfig = async (name) => readFile(new URL(name, import.meta.url), 'utf8');
const beta = parseJsonc(await readConfig('./wrangler.beta.clerk-d1.jsonc'));
const production = parseJsonc(await readConfig('./wrangler.production.clerk-d1.jsonc'));

const findLimit = (config, name) => config.ratelimits.find((entry) => entry.name === name);

// [binding, VPS limit per minute, beta namespace, production namespace]
const VPS_LIMITS = [
  ['BILLING_PORTAL_RATE_LIMIT', 10, '2104', '2204'],
  ['ADMIN_METRICS_RATE_LIMIT', 30, '2105', '2205'],
  ['METRICS_EVENT_RATE_LIMIT', 120, '2106', '2206'],
  ['CAPABILITIES_STATUS_RATE_LIMIT', 120, '2107', '2207'],
  ['TSTM_READ_RATE_LIMIT', 120, '2108', '2208'],
  ['BILLING_WEBHOOK_RATE_LIMIT', 100, '2109', '2209'],
];

for (const [name, limit, betaNamespace, productionNamespace] of VPS_LIMITS) {
  test(`beta pins ${name} to ${limit} per 60 seconds in its own namespace`, () => {
    assert.deepEqual(findLimit(beta, name), { name, namespace_id: betaNamespace, simple: { limit, period: 60 } });
  });

  test(`production pins ${name} to the same ${limit} per 60 seconds in a separate namespace`, () => {
    assert.deepEqual(findLimit(production, name), { name, namespace_id: productionNamespace, simple: { limit, period: 60 } });
  });
}

test('beta and production declare the same rate limit bindings and keep the existing ones', () => {
  const names = (config) => config.ratelimits.map((entry) => entry.name).sort();
  assert.deepEqual(names(production), names(beta));
  for (const name of ['SENTRY_TUNNEL_RATE_LIMIT', 'CLOUD_CYCLE_SAVE_RATE_LIMIT', 'BILLING_CHECKOUT_RATE_LIMIT']) {
    assert.ok(findLimit(beta, name), name);
  }
});

test('no rate limit namespace ID is shared between beta and production, or reused within either config', () => {
  const ids = [...beta.ratelimits, ...production.ratelimits].map((entry) => entry.namespace_id);
  assert.equal(new Set(ids).size, ids.length);
});
