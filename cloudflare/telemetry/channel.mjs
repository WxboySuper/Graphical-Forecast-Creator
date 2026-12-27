// Beta pings come from the beta origin. Every other allowed production origin, and a ping without an
// Origin header (which is counted today), is live. Local development origins are accepted but never counted.
export const BETA_ORIGIN = 'https://beta.gfcweather.com';

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

function isLocalOrigin(origin) {
  try { return LOCAL_HOSTNAMES.has(new URL(origin).hostname); }
  catch { return false; }
}

/**
 * Chooses the channel for a visit or active ping from its Origin header.
 *
 * @param {Request} request The incoming ping. CORS checks have already rejected unlisted origins.
 * @returns {'live' | 'beta' | null} The channel to count under, or null to accept the ping without counting it.
 */
export function pingChannel(request) {
  const origin = request.headers.get('origin');
  if (!origin) return 'live';
  if (origin === BETA_ORIGIN) return 'beta';
  if (isLocalOrigin(origin)) return null;
  return 'live';
}

/** D1 kind for a channel. Live keeps the original kinds so existing rows and dedupe hashes stay valid. */
export const countKind = (channel, kind) => (channel === 'beta' ? `beta_${kind}` : kind);
