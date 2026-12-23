/**
 * Cutover write freeze for the Worker, the counterpart of server/write-freeze.js.
 *
 * While GFC_WRITE_FREEZE is on, nothing may change D1. Signing in can create or
 * migrate rows even on a GET, so every API request is refused except the public
 * reads. Webhooks get the same 503 so Stripe and Clerk retry them later.
 */
const TRUTHY_VALUES = new Set(['1', 'true', 'yes', 'on']);
const RETRY_AFTER_SECONDS = 300;

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
// Telemetry only: it stores no product data and keeps cutover errors visible.
const EXEMPT_PATHS = new Set(['/api/sentry-tunnel']);

/** True for a request that may write, while the freeze is on. */
export function isFrozenWrite(env, request, path) {
  return isWriteFreezeEnabled(env) && !READ_METHODS.has(request.method) && !EXEMPT_PATHS.has(path);
}

export function isWriteFreezeEnabled(env) {
  return TRUTHY_VALUES.has(String(env?.GFC_WRITE_FREEZE ?? '').trim().toLowerCase());
}

export function writeFreezeResponse() {
  return Response.json(
    { error: 'The service is paused for maintenance. Please retry in a few minutes.', code: 'write_freeze' },
    { status: 503, headers: { 'Retry-After': String(RETRY_AFTER_SECONDS), 'Cache-Control': 'no-store' } },
  );
}
