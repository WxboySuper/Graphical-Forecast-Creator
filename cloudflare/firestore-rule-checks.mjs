// Shared checks that mirror helper functions in firestore.rules. The Worker's workflow awareness
// and cloud cycle validators both import these, so string sizes and key sets are measured one way.

export const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function hasExactKeys(value, required, optional = []) {
  return required.every((key) => Object.hasOwn(value, key))
    && Object.keys(value).every((key) => required.includes(key) || optional.includes(key));
}

export const isIntegerInRange = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

// Firestore's string.size() counts characters, so measure code points rather than UTF-16 units.
export const isBoundedText = (value, max) => typeof value === 'string' && [...value].length > 0 && [...value].length <= max;

const WORKFLOW_OUTLOOK_STATUSES = ['in-progress', 'completed', 'skipped', 'omitted'];

// Mirrors isValidOutlookVersion in firestore.rules.
export function isValidWorkflowOutlookVersion(version) {
  return isPlainObject(version) && hasExactKeys(version, ['version', 'status', 'createdAt'], ['derivedFrom'])
    && isIntegerInRange(version.version, 1, 32)
    && WORKFLOW_OUTLOOK_STATUSES.includes(version.status)
    && isBoundedText(version.createdAt, 64)
    && (!Object.hasOwn(version, 'derivedFrom') || isIntegerInRange(version.derivedFrom, 1, 32));
}
