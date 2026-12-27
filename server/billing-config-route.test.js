const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert');
const billing = require('./billing');

/** Returns the body the registered GET /api/billing/config route responds with. */
const readPublicConfig = () => {
  const routes = new Map();
  const app = {
    get: (path, ...handlers) => routes.set(path, handlers.at(-1)),
    post: () => {},
  };
  const express = { raw: () => () => {}, json: () => () => {} };
  billing.registerBillingRoutes(app, express);
  let body;
  routes.get('/api/billing/config')({}, { json: (value) => { body = value; } });
  return body;
};

describe('GET /api/billing/config premium trial flag', () => {
  const original = process.env.PREMIUM_TRIAL_ENABLED;
  afterEach(() => {
    if (original === undefined) delete process.env.PREMIUM_TRIAL_ENABLED;
    else process.env.PREMIUM_TRIAL_ENABLED = original;
  });

  it('advertises the trial when it is enabled', () => {
    process.env.PREMIUM_TRIAL_ENABLED = 'true';
    assert.strictEqual(readPublicConfig().premiumTrialEnabled, true);
  });

  it('omits the trial when it is disabled', () => {
    process.env.PREMIUM_TRIAL_ENABLED = 'false';
    assert.strictEqual('premiumTrialEnabled' in readPublicConfig(), false);
  });
});
