const REDACTED = '[redacted]';
const UNPRINTABLE = '[unprintable error]';
const SENTRY_MESSAGE_MAX_LENGTH = 512;
const AGGREGATE_MAX_PARTS = 4;
const AGGREGATE_MAX_DEPTH = 2;
const UNSAFE_CODE_PREFIXES = Object.freeze(['acct_', 'cus_', 'evt_', 'in_', 'pi_', 'pm_', 're_', 'sess_', 'sub_', 'user_']);
const SECRET_CODE_PREFIXES = Object.freeze(['sk_', 'pk_', 'rk_', 'whsec_']);
const UNSAFE_ID_PATTERN = new RegExp(`\\b(?:${UNSAFE_CODE_PREFIXES.map((prefix) => prefix.replace(/_$/, '')).join('|')})_[A-Za-z0-9_-]+`, 'gi');
const SECRET_ID_PATTERN = new RegExp(`\\b(?:${SECRET_CODE_PREFIXES.map((prefix) => prefix.replace(/_$/, '')).join('|')})_[A-Za-z0-9_-]+`, 'gi');

function safeString(value) {
  if (value === null || value === undefined) return '';
  try {
    return String(value);
  } catch {
    return UNPRINTABLE;
  }
}

/** True when an exception type name starts with an account/Stripe identifier prefix. */
export function isUnsafeSentryTypeName(value) {
  const lower = safeString(value).toLowerCase();
  return UNSAFE_CODE_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

/** True when an error code starts with a secret or account identifier prefix. */
export function isUnsafeSentryCode(value) {
  const lower = safeString(value).toLowerCase();
  return [...UNSAFE_CODE_PREFIXES, ...SECRET_CODE_PREFIXES].some((prefix) => lower.startsWith(prefix));
}

/**
 * Removes emails, account and Stripe identifiers, bearer tokens, secrets, and URL query strings from log text.
 * Collapses whitespace and truncates to `maxLength` characters (default 512; Infinity disables truncation).
 */
export function scrubLogText(value, maxLength = 512) {
  const limit = maxLength === Number.POSITIVE_INFINITY
    ? Number.POSITIVE_INFINITY
    : Number.isFinite(maxLength) && maxLength > 0 ? maxLength : 512;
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

function formatSubError(item, maxLength, depth) {
  try {
    return formatErrorForLog(item, maxLength, depth);
  } catch {
    return UNPRINTABLE;
  }
}

function safeAggregateMessage(item) {
  try {
    if (item instanceof Error) return safeString(item.message);
    return typeof item === 'string' ? item : '';
  } catch {
    return '';
  }
}

/**
 * Builds a scrubbed Sentry exception message from the error text only (no stacks or arbitrary object fields),
 * including bounded AggregateError sub-error messages and capped to 512 characters.
 */
export function formatSentryMessage(error) {
  if (error instanceof Error) {
    let base;
    let details = '';
    try {
      base = safeString(error.message);
      if (error instanceof AggregateError && Array.isArray(error.errors)) {
        details = error.errors.slice(0, AGGREGATE_MAX_PARTS)
          .map((item) => scrubLogText(safeAggregateMessage(item), 120))
          .filter(Boolean)
          .join('; ');
      }
    } catch {
      return '';
    }
    if (!details) return scrubLogText(base, SENTRY_MESSAGE_MAX_LENGTH);
    const suffix = `: ${details}`;
    const budget = Math.max(0, SENTRY_MESSAGE_MAX_LENGTH - suffix.length);
    return scrubLogText(`${base.slice(0, budget)}${suffix}`, SENTRY_MESSAGE_MAX_LENGTH);
  }
  return typeof error === 'string' ? scrubLogText(error, SENTRY_MESSAGE_MAX_LENGTH) : '';
}

/**
 * Formats an arbitrary thrown value for local log output with scrubbed stack text and bounded AggregateError details.
 */
export function formatErrorForLog(error, maxLength = 2048, depth = 0) {
  if (error instanceof Error) {
    if (depth < AGGREGATE_MAX_DEPTH && error instanceof AggregateError && Array.isArray(error.errors)) {
      const details = error.errors.slice(0, AGGREGATE_MAX_PARTS)
        .map((item) => formatSubError(item, 160, depth + 1))
        .join('; ');
      const stack = error.stack ? ` [stack: ${error.stack}]` : '';
      return scrubLogText(`${error.message} (${details})${stack}`, maxLength);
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
