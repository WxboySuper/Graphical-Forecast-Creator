import { json } from './beta-worker-utils.mjs';
import { RATE_LIMIT_BINDINGS, isRateLimited, rateLimitedResponse } from './beta-worker-rate-limit.mjs';

const CLERK_SIGN_IN_TOKENS_URL = 'https://api.clerk.com/v1/sign_in_tokens';
/** The desktop app must redeem the ticket straight away, so it lives for one minute. */
export const DESKTOP_TICKET_TTL_SECONDS = 60;
const CLERK_TIMEOUT_MS = 5_000;

/**
 * Mints the one-time ticket the desktop app redeems to sign its own window in. The ticket is a Clerk sign-in token
 * for the caller's own user id, so the request body is never read for an id. The ticket is returned to the caller
 * and never logged.
 */
export async function createDesktopSignInTicket(env, user) {
  if (await isRateLimited(env, RATE_LIMIT_BINDINGS.desktopSignInTicket, user.clerk_id)) {
    return rateLimitedResponse('Too many sign-in requests right now. Please wait a moment and try again.');
  }
  if (!env.CLERK_SECRET_KEY) return json({ error: 'Desktop sign-in is not available on this deployment.' }, 503);
  const ticket = await requestSignInToken(env, user.clerk_id);
  if (!ticket) return json({ error: 'Could not start the desktop sign-in. Please try again in a moment.' }, 502);
  return json({ ticket });
}

function readToken(response, body) {
  if (!response.ok) return null;
  return typeof body?.token === 'string' ? body.token : null;
}

/** Asks Clerk for a sign-in token. Returns the token, or null for any refusal, timeout or malformed reply. */
async function requestSignInToken(env, clerkUserId) {
  try {
    const response = await fetch(CLERK_SIGN_IN_TOKENS_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.CLERK_SECRET_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: clerkUserId, expires_in_seconds: DESKTOP_TICKET_TTL_SECONDS }),
      signal: AbortSignal.timeout(CLERK_TIMEOUT_MS),
    });
    const body = await response.json().catch(() => null);
    const token = readToken(response, body);
    if (token) return token;
    console.warn('[beta-worker] desktop sign-in token was refused', response.status);
    return null;
  } catch (error) {
    console.warn('[beta-worker] desktop sign-in token request failed', error instanceof Error ? error.name : 'error');
    return null;
  }
}
