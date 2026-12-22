import { json } from './beta-worker-utils.mjs';

/**
 * Workers Rate Limiting bindings for the routes the VPS also limits. Each limit and its 60-second period live in
 * wrangler config (`ratelimits[].simple`), so the code names a binding and a key and nothing else.
 *
 * Counts are kept per Cloudflare location and are eventually consistent. That is close to the VPS limiter, which
 * counts per process, and it is not a single global cap.
 */
export const RATE_LIMIT_BINDINGS = Object.freeze({
  sentryTunnel: 'SENTRY_TUNNEL_RATE_LIMIT',
  cloudCycleSave: 'CLOUD_CYCLE_SAVE_RATE_LIMIT',
  billingCheckout: 'BILLING_CHECKOUT_RATE_LIMIT',
});

/**
 * Returns true only when the binding explicitly refuses the key. A missing binding, or one that throws, allows the
 * request and logs a warning, so a limiter outage never blocks a legitimate save or checkout.
 */
export async function isRateLimited(env, bindingName, key) {
  const limiter = env?.[bindingName];
  if (typeof limiter?.limit !== 'function') {
    console.warn(`[beta-worker] ${bindingName} is not configured; allowing request`);
    return false;
  }
  try {
    const { success } = await limiter.limit({ key });
    return success === false;
  } catch (error) {
    console.warn(`[beta-worker] ${bindingName} unavailable; allowing request`, error instanceof Error ? error.name : 'error');
    return false;
  }
}

/** The 429 that every limited route returns. The 60-second period is the longest a refused client waits. */
export function rateLimitedResponse(message) {
  return json({ error: message }, 429, { 'Retry-After': '60' });
}
