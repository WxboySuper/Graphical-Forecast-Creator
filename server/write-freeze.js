'use strict';

/**
 * Cutover write freeze for the VPS API.
 *
 * With GFC_WRITE_FREEZE on, every mutating request is refused with a 503 before
 * it reaches a route, so no Firestore write happens during the cutover window.
 * Reads (GET/HEAD) keep working. The Stripe webhook is refused with a 503 too:
 * Stripe treats non-2xx responses as failures and retries the event later, so
 * nothing is acknowledged and lost. The switch defaults to off, and when off the
 * middleware calls next() and changes nothing.
 */

const WRITE_FREEZE_ENV = 'GFC_WRITE_FREEZE';
const WRITE_FREEZE_RETRY_AFTER_SECONDS = 300;
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const WEBHOOK_PATH = '/api/billing/webhook';
// Telemetry only: forwards Sentry envelopes and stores no product data, so it
// stays open to keep cutover errors visible.
const EXEMPT_PATHS = new Set(['/api/sentry-tunnel']);
const TRUTHY_VALUES = new Set(['1', 'true', 'yes', 'on']);

/** Returns true only when the operator has explicitly switched the freeze on. */
const isWriteFreezeEnabled = (env = process.env) =>
  TRUTHY_VALUES.has(String(env[WRITE_FREEZE_ENV] ?? '').trim().toLowerCase());

const freezeBody = (req) => {
  if (req.path === WEBHOOK_PATH) {
    return 'Writes are frozen for the Clerk+D1 cutover, so this Stripe event was not processed. Stripe will retry it automatically.';
  }
  return 'Writes are frozen for the Clerk+D1 cutover. Reads still work; retry the request after the freeze ends.';
};

/** True for requests the freeze never refuses: reads and exempt paths. */
const isAllowedDuringFreeze = (req) => READ_METHODS.has(req.method) || EXEMPT_PATHS.has(req.path);

/** Builds the Express middleware. Pass enabled: false (the default) for a pure pass-through. */
const createWriteFreezeMiddleware = ({ enabled = false } = {}) => (req, res, next) => {
  if (!enabled) {
    next();
    return;
  }
  if (isAllowedDuringFreeze(req)) {
    next();
    return;
  }
  res
    .status(503)
    .set('Retry-After', String(WRITE_FREEZE_RETRY_AFTER_SECONDS))
    .json({ error: freezeBody(req), code: 'write_freeze' });
};

/** Logs the freeze state once at startup so an enabled freeze is visible in server logs. */
const logWriteFreezeState = (env = process.env) => {
  if (isWriteFreezeEnabled(env)) {
    console.warn(`[analytics] ${WRITE_FREEZE_ENV} is on: mutating API requests are refused with 503.`);
  }
};

module.exports = {
  WRITE_FREEZE_ENV,
  WRITE_FREEZE_RETRY_AFTER_SECONDS,
  createWriteFreezeMiddleware,
  isWriteFreezeEnabled,
  logWriteFreezeState,
};
