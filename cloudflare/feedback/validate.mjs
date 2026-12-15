import { isFeedbackCategory } from './categories.mjs';
const TARGETS = new Set(['beta', 'production']);
const PLANS = new Set(['free', 'premium']);
const CONTROL_CHARS = new RegExp(`[${String.fromCharCode(0)}-${String.fromCharCode(31)}${String.fromCharCode(127)}]`, 'g');
// skipcq: JS-D1001 -- shared text normalizer for feedback fields.
export const clean = (value) => value.replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim();

// skipcq: JS-D1001
const isText = (value) => typeof value === 'string';
// skipcq: JS-D1001
const hasLength = (value, min, max) => value.length >= min && value.length <= max;
// Stored pages are router paths only: a leading slash and URL-path characters, so they are never usable as links or markup.
const SAFE_PAGE = /^\/(?!\/)[A-Za-z0-9\-._~!$&'()*+,;=:@%/]*$/;
// skipcq: JS-D1001
const cleanPage = (value) => clean(value.split(/[?#]/, 1)[0]);
// skipcq: JS-D1001
const validateCategoryField = (value) => isFeedbackCategory(value);
// skipcq: JS-D1001
const validateMessageField = (value) => isText(value) && hasLength(clean(value), 10, 4000);
// skipcq: JS-D1001
const validatePageField = (value) => isText(value) && hasLength(cleanPage(value), 1, 200) && SAFE_PAGE.test(cleanPage(value));
// skipcq: JS-D1001
const validateAppVersionField = (value) => isText(value) && hasLength(clean(value), 1, 40);
// skipcq: JS-D1001
const validateBuildTargetField = (value) => typeof value === 'string' && TARGETS.has(value);
// skipcq: JS-D1001
const validateContactOkField = (value) => typeof value === 'boolean';
// skipcq: JS-D1001
const validateViewportField = (value) => value === undefined || value === null || (isText(value) && clean(value).length <= 20);
// skipcq: JS-D1001
const validatePlanField = (value) => value === undefined || value === null || (typeof value === 'string' && PLANS.has(value));

const fields = {
  category: validateCategoryField,
  message: validateMessageField,
  page: validatePageField,
  appVersion: validateAppVersionField,
  buildTarget: validateBuildTargetField,
  contactOk: validateContactOkField,
  viewport: validateViewportField,
  plan: validatePlanField,
};
const allowedFields = new Set(Object.keys(fields));

/** Validates and normalizes a feedback POST JSON body. */
export function validate(body) {
  if (!body) return null;
  if (typeof body !== 'object' || Array.isArray(body)) return null;
  if (Object.keys(body).some((key) => !allowedFields.has(key))) return null;
  if (!Object.entries(fields).every(([key, check]) => check(body[key]))) return null;
  return {
    ...body,
    message: clean(body.message),
    page: cleanPage(body.page),
    appVersion: clean(body.appVersion),
    viewport: body.viewport ? clean(body.viewport) || null : null,
  };
}

/** Parses admin list `limit` with defaults and caps. */
export function validatePageLimit(value) {
  if (value === null) return 50;
  if (!/^\d+$/.test(value)) return null;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) return null;
  return Math.min(100, number);
}

/** Parses admin list `since` cursor time. */
export function validateSince(value) {
  if (value === null) return undefined;
  if (!/^\d+$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : null;
}

/** Parses compound admin pagination cursor. */
export function validateCursor(value) {
  if (value === null) return undefined;
  if (!/^(0|[1-9]\d*):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) return null;
  const time = Number(value.slice(0, value.indexOf(':')));
  return Number.isSafeInteger(time) ? { time, id: value.slice(value.indexOf(':') + 1) } : null;
}

export const isCategory = isFeedbackCategory;
// skipcq: JS-D1001
export const isTarget = (value) => TARGETS.has(value);