const REDACTED = '[redacted]';
const UNPRINTABLE = '[unprintable error]';
export const UNSAFE_CODE_PREFIXES = Object.freeze(['acct_', 'cus_', 'evt_', 'in_', 'pi_', 'pm_', 're_', 'sess_', 'sub_', 'user_']);
export const SECRET_CODE_PREFIXES = Object.freeze(['sk_', 'pk_', 'rk_', 'whsec_']);
const UNSAFE_ID_PATTERN = new RegExp(`\\b(?:${UNSAFE_CODE_PREFIXES.map((prefix) => prefix.replace(/_$/, '')).join('|')})_[A-Za-z0-9_-]+`, 'gi');
const SECRET_ID_PATTERN = new RegExp(`\\b(?:${SECRET_CODE_PREFIXES.map((prefix) => prefix.replace(/_$/, '')).join('|')})_[A-Za-z0-9_-]+`, 'gi');

/**
 * Removes emails, account and Stripe identifiers, bearer tokens, secrets, and URL query strings from log text.
 * Collapses whitespace and truncates to `maxLength` characters (default 512), matching the Sentry payload cap.
 */
export function scrubLogText(value, maxLength = 512) {
  const limit = Number.isFinite(maxLength) && maxLength > 0 ? maxLength : 512;
  return safeString(value)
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

function safeString(value) {
  if (value === null || value === undefined) return '';
  try {
    return String(value);
  } catch {
    return UNPRINTABLE;
  }
}

function formatSubError(item, maxLength) {
  try {
    return formatErrorForLog(item, maxLength);
  } catch {
    return UNPRINTABLE;
  }
}

/**
 * Formats an arbitrary thrown value for scrubbed logging with bounded AggregateError details.
 * Output is whitespace-normalized by `scrubLogText`; put concise fields before long stacks so truncation keeps them.
 */
export function formatErrorForLog(error, maxLength = 2048) {
  if (error instanceof Error) {
    if (error instanceof AggregateError && Array.isArray(error.errors)) {
      const details = error.errors.slice(0, 4).map((item) => formatSubError(item, 160)).join('; ');
      const summary = details ? `${error.message}: ${details}` : error.message;
      const stack = error.stack ? ` | ${error.stack}` : '';
      return scrubLogText(`${summary}${stack}`, maxLength);
    }
    const stack = error.stack ? ` | ${error.stack}` : '';
    return scrubLogText(`${error.message}${stack}`, maxLength);
  }
  if (error && typeof error === 'object') {
    try {
      return scrubLogText(JSON.stringify(error) ?? UNPRINTABLE, maxLength);
    } catch {
      return UNPRINTABLE;
    }
  }
  return scrubLogText(safeString(error), maxLength);
}
