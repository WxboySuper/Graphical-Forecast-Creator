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
  billingPortal: 'BILLING_PORTAL_RATE_LIMIT',
  adminMetrics: 'ADMIN_METRICS_RATE_LIMIT',
  metricsEvent: 'METRICS_EVENT_RATE_LIMIT',
  capabilitiesStatus: 'CAPABILITIES_STATUS_RATE_LIMIT',
  tstmRead: 'TSTM_READ_RATE_LIMIT',
  billingWebhook: 'BILLING_WEBHOOK_RATE_LIMIT',
  desktopSignInTicket: 'DESKTOP_SIGN_IN_TICKET_RATE_LIMIT',
  shareLinkCreate: 'SHARE_LINK_CREATE_RATE_LIMIT',
  shareLinkRead: 'SHARE_LINK_READ_RATE_LIMIT',
  shareLinkReport: 'SHARE_LINK_REPORT_RATE_LIMIT',
});

/**
 * Per-IP limits that run before authentication, as the VPS limiters do, so a refused request does no D1 or Stripe
 * work. Keys are `METHOD /path`. Limits are pinned in wrangler.*.clerk-d1.jsonc, not here.
 */
const TSTM_LIMIT_MESSAGE = 'Too many Auto-TSTM requests right now. Please wait a moment and try again.';

export const IP_RATE_LIMITED_ROUTES = Object.freeze({
  'POST /api/billing/portal': { binding: RATE_LIMIT_BINDINGS.billingPortal, message: 'Too many billing portal requests right now. Please wait a moment and try again.' },
  'GET /api/admin/metrics': { binding: RATE_LIMIT_BINDINGS.adminMetrics, message: 'Too many admin metric requests right now. Please wait a moment and try again.' },
  'POST /api/metrics/event': { binding: RATE_LIMIT_BINDINGS.metricsEvent, message: 'Too many metrics events right now. Please wait a moment and try again.' },
  'GET /api/capabilities/status': { binding: RATE_LIMIT_BINDINGS.capabilitiesStatus, message: 'Too many capability requests right now. Please wait a moment and try again.' },
  // HEAD is served by the same read path as GET (tstm-worker.mjs strips only the body), so it shares the budget.
  'GET /api/tstm/latest': { binding: RATE_LIMIT_BINDINGS.tstmRead, message: TSTM_LIMIT_MESSAGE },
  'HEAD /api/tstm/latest': { binding: RATE_LIMIT_BINDINGS.tstmRead, message: TSTM_LIMIT_MESSAGE },
  'GET /api/tstm/status': { binding: RATE_LIMIT_BINDINGS.tstmRead, message: TSTM_LIMIT_MESSAGE },
  'HEAD /api/tstm/status': { binding: RATE_LIMIT_BINDINGS.tstmRead, message: TSTM_LIMIT_MESSAGE },
  'POST /api/billing/webhook': { binding: RATE_LIMIT_BINDINGS.billingWebhook, message: 'Too many billing webhook requests right now. Please wait a moment and try again.' },
});

/** The per-IP key. Cloudflare sets cf-connecting-ip on every request that reaches the Worker. */
export const clientIpKey = (request) => request.headers.get('cf-connecting-ip')?.trim() || 'unknown-client';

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

/**
 * The period, in seconds, of every Workers Rate Limiting binding in wrangler.*.clerk-d1.jsonc. Wrangler cannot be
 * imported at runtime, so beta-worker-rate-limit.test.mjs fails if a config period drifts from this value.
 */
export const RATE_LIMIT_PERIOD_SECONDS = 60;

/** The 429 that every limited route returns. The period is the longest a refused client waits. */
export function rateLimitedResponse(message) {
  return json({ error: message }, 429, { 'Retry-After': String(RATE_LIMIT_PERIOD_SECONDS) });
}

/** Returns the 429 when the request's route is per-IP limited and the limiter refuses it, otherwise null. */
export async function routeRateLimitResponse(request, env, path) {
  const route = IP_RATE_LIMITED_ROUTES[`${request.method} ${path}`];
  if (!route) return null;
  return (await isRateLimited(env, route.binding, clientIpKey(request))) ? rateLimitedResponse(route.message) : null;
}
