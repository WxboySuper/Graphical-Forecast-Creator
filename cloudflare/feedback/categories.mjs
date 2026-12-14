/** Allowed feedback categories stored in D1 and listed in the admin inbox. */
export const FEEDBACK_CATEGORIES = new Set([
  'bug',
  'idea',
  'praise',
  'question',
  'other',
  'premium-upgrade-survey',
]);

/** Ordered list for admin summary rollups and filter dropdowns. */
export const FEEDBACK_CATEGORY_ORDER = [
  'bug',
  'idea',
  'praise',
  'question',
  'other',
  'premium-upgrade-survey',
];

/** Returns true when the value is a supported feedback category string. */
export const isFeedbackCategory = (value) => typeof value === 'string' && FEEDBACK_CATEGORIES.has(value);