const REDACTED = '[redacted]';
export const UNSAFE_CODE_PREFIXES = ['acct_', 'cus_', 'evt_', 'in_', 'pi_', 'pm_', 're_', 'sess_', 'sub_', 'user_'];
export const SECRET_CODE_PREFIXES = ['sk_', 'pk_', 'rk_', 'whsec_'];
const UNSAFE_ID_PATTERN = new RegExp(`\\b(?:${UNSAFE_CODE_PREFIXES.map((prefix) => prefix.replace(/_$/, '')).join('|')})_[A-Za-z0-9_-]+`, 'gi');
const SECRET_ID_PATTERN = new RegExp(`\\b(?:${SECRET_CODE_PREFIXES.map((prefix) => prefix.replace(/_$/, '')).join('|')})_[A-Za-z0-9_-]+`, 'gi');

/**
 * Removes emails, account and Stripe identifiers, bearer tokens, secrets, and URL query strings from log text.
 * Collapses whitespace and truncates to `maxLength` characters (default 512), matching the Sentry payload cap.
 */
export function scrubLogText(value, maxLength = 512) {
  const limit = Number.isFinite(maxLength) && maxLength > 0 ? maxLength : 512;
  return String(value ?? '')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, REDACTED)
    .replace(SECRET_ID_PATTERN, REDACTED)
    .replace(UNSAFE_ID_PATTERN, REDACTED)
    .replace(/\b((?:clerk|user|legacy|stripe|customer|subscription|account)(?:_?id)?\s*[:=]\s*)[A-Za-z0-9_-]+/gi, `$1${REDACTED}`)
    .replace(/\bBearer\s+\S+/gi, `Bearer ${REDACTED}`)
    .replace(/https?:\/\/[^\s"']+/g, (url) => {
      try { return new URL(url).origin; } catch { return REDACTED; }
    })
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, limit);
}
