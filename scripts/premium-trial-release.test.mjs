import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseJsonc } from '../cloudflare/jsonc-test-helper.mjs';
import { renderProductionClerkD1Config } from './prepare-production-clerk-d1-config.mjs';
import trial from '../server/premium-trial.js';
import worker from '../cloudflare/beta-clerk-d1-worker.mjs';

const readConfig = (name) => readFileSync(new URL('../cloudflare/' + name, import.meta.url), 'utf8');

const productionEnv = () => {
  const rendered = renderProductionClerkD1Config(
    readConfig('wrangler.production.clerk-d1.jsonc'),
    '0f1e2d3c-4b5a-4968-8778-6a5b4c3d2e1f',
  );
  return { ...parseJsonc(rendered).vars };
};

const billingConfig = async (env) => {
  const response = await worker.fetch(
    new Request('https://app.gfcweather.com/api/billing/config'),
    { ...env, PUBLIC_ORIGIN: 'https://app.gfcweather.com', ASSETS: { fetch: async () => new Response('asset') } },
    { waitUntil() {}, passThroughOnException() {} },
  );
  assert.equal(response.status, 200);
  return response.json();
};

test('the generated v3 production Worker enables both Premium trial checkout options', async () => {
  const env = productionEnv();
  assert.equal(env.SERVER_TARGET, undefined);
  assert.equal((await billingConfig(env)).premiumTrialEnabled, true);
  assert.equal(trial.trialChoice(env, 'no_card'), true);
  assert.equal(trial.trialChoice(env, 'with_card'), true);
  const disabled = { ...env, PREMIUM_TRIAL_ENABLED: 'false' };
  assert.equal((await billingConfig(disabled)).premiumTrialEnabled, undefined);
  assert.equal(trial.trialChoice(disabled, 'no_card'), false);
});

test('beta enables the Premium trial with production', async () => {
  const env = { ...parseJsonc(readConfig('wrangler.beta.clerk-d1.jsonc')).vars };
  assert.equal((await billingConfig(env)).premiumTrialEnabled, true);
  assert.equal(trial.trialChoice(env, 'no_card'), true);
});
