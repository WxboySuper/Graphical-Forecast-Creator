// Port of the hosted custom product checks in firestore.rules (isValidCustomProduct,
// isValidCustomProductUpdate, isCustomProductsHostedEnabled). Keep these in step with the rules.

const PRODUCT_KEYS = ['schemaVersion', 'id', 'userId', 'label', 'description', 'version', 'status', 'categories', 'createdAt', 'updatedAt'];
const REQUIRED_PRODUCT_KEYS = PRODUCT_KEYS.filter((key) => key !== 'description');
const PRODUCT_SCHEMA_VERSION = '1.0.0';
const PRODUCT_STATUSES = ['active', 'archived'];
// A status restore or archive may only touch these keys; everything else is locked while archived.
const STATUS_TRANSITION_KEYS = ['status', 'version', 'updatedAt'];
const MAX_PRODUCT_ID_LENGTH = 128;
const MAX_PRODUCT_LABEL_LENGTH = 64;
const MAX_PRODUCT_DESCRIPTION_LENGTH = 500;
const MAX_PRODUCT_CATEGORIES = 12;
const TIMESTAMP_PATTERN = /^([0-9]{4}-((0[13578]|1[02])-(0[1-9]|[12][0-9]|3[01])|(0[469]|11)-(0[1-9]|[12][0-9]|30)|02-(0[1-9]|1[0-9]|2[0-8]))|([0-9]{2}(0[48]|[2468][048]|[13579][26])|(0[48]|[2468][048]|[13579][26])00)-02-29)T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]\.[0-9]{3}Z$/;

// The rule is an allow-list: a deployment with the flag unset or set to anything but 'true' stays closed.
export function isHostedCustomProductsEnabled(env) {
  return env?.CUSTOM_PRODUCTS_HOSTED_ENABLED === 'true';
}

export function isValidCustomProductCreate(product, userId) {
  return isValidCustomProduct(product, userId) && product.status === 'active';
}

export function isValidCustomProductRevision(next, current, userId) {
  return isValidCustomProduct(next, userId)
    && next.schemaVersion === current.schemaVersion && next.id === current.id
    && next.userId === current.userId && next.createdAt === current.createdAt
    && next.version === current.version + 1 && next.updatedAt > current.updatedAt
    && hasValidStatusTransition(next, current);
}

function isValidCustomProduct(product, userId) {
  return hasValidProductKeys(product) && product.schemaVersion === PRODUCT_SCHEMA_VERSION && product.userId === userId
    && hasValidProductText(product) && hasValidProductVersion(product)
    && isTimestamp(product.createdAt) && isTimestamp(product.updatedAt);
}

function hasValidProductKeys(product) {
  return isPlainObject(product) && Object.keys(product).every((key) => PRODUCT_KEYS.includes(key))
    && REQUIRED_PRODUCT_KEYS.every((key) => Object.hasOwn(product, key));
}

function hasValidProductText(product) {
  return isTextWithin(product.id, 1, MAX_PRODUCT_ID_LENGTH) && isTextWithin(product.label, 1, MAX_PRODUCT_LABEL_LENGTH)
    && isOptionalDescription(product.description) && isValidCategoryList(product.categories);
}

function hasValidProductVersion(product) {
  return Number.isInteger(product.version) && product.version >= 1 && PRODUCT_STATUSES.includes(product.status);
}

function isOptionalDescription(description) {
  return description === undefined || isTextWithin(description, 0, MAX_PRODUCT_DESCRIPTION_LENGTH);
}

// The rules only count categories; their internal style and order rules live in src/lib/customCategoryValidation.ts.
function isValidCategoryList(categories) {
  return Array.isArray(categories) && categories.length >= 1 && categories.length <= MAX_PRODUCT_CATEGORIES;
}

// Mirrors the rule's affectedKeys() check: a status change is allowed only when nothing else changed.
function hasValidStatusTransition(next, current) {
  if (current.status === 'active' && next.status === 'active') return true;
  return next.status !== current.status
    && changedProductKeys(next, current).every((key) => STATUS_TRANSITION_KEYS.includes(key));
}

function changedProductKeys(next, current) {
  const keys = new Set([...Object.keys(next), ...Object.keys(current)]);
  return [...keys].filter((key) => canonicalJson(next[key]) !== canonicalJson(current[key]));
}

// Structural comparison with sorted object keys, matching the rule's == on maps and lists.
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (isPlainObject(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

// The rules measure strings in code points, not UTF-16 units, so an emoji counts as one character.
function isTextWithin(value, min, max) {
  if (typeof value !== 'string') return false;
  const length = [...value].length;
  return length >= min && length <= max;
}

function isTimestamp(value) {
  return typeof value === 'string' && TIMESTAMP_PATTERN.test(value);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
