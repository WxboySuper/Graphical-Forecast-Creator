import { createHmac } from 'node:crypto';
import worker from './beta-clerk-d1-worker.mjs';

/** Creates the bindings required by signed Stripe webhook tests. */
export const createWebhookEnv = (DB, overrides = {}) => ({
  DB,
  STRIPE_WEBHOOK_SECRET: 'whsec_beta_test',
  STRIPE_SECRET_KEY: 'sk_test_beta',
  CLERK_SECRET_KEY: 'sk_test_worker',
  ...overrides,
});

/** Sends one signed Stripe webhook delivery to the Worker. */
export const sendSignedStripeEvent = (env, event) => {
  const raw = JSON.stringify(event);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', env.STRIPE_WEBHOOK_SECRET).update(`${timestamp}.${raw}`).digest('hex');
  return worker.fetch(new Request('https://beta.gfcweather.com/api/billing/webhook', {
    method: 'POST', headers: { 'Stripe-Signature': `t=${timestamp},v1=${signature}` }, body: raw,
  }), env);
};

/** Stubs network calls during a test and rejects every URL without an explicit fixture. */
export const withMockFetch = async (action, route) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const response = route(String(input), init);
    if (response === undefined) throw new Error(`Unmocked outbound request: ${String(input)}`);
    return Promise.resolve(response);
  };
  try { return await action(); } finally { globalThis.fetch = originalFetch; }
};

/** Routes mocked requests by method and pathname, returning undefined for an unmocked request. */
export const createStrictRequestRouter = (routes) => {
  const routeMap = new Map(routes);
  return (url, init) => routeMap.get(`${init?.method || 'GET'} ${new URL(url).pathname}`)?.(url, init);
};

/** Runs an action with Stripe API calls answered by a stub and all non-Stripe calls unchanged. */
export const withStripeFetch = async (action, stripeFetch) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => String(input).startsWith('https://api.stripe.com/v1/')
    ? stripeFetch(String(input), init) : originalFetch(input, init);
  try { return await action(); } finally { globalThis.fetch = originalFetch; }
};
