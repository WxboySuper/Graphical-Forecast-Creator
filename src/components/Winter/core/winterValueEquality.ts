/** Deep equality for the plain JSON-shaped values the Winter adapter compares. */

type UnknownRecord = Record<string, unknown>;

const isObject = (value: unknown): value is UnknownRecord =>
  Boolean(value) && typeof value === 'object';

const isRecord = (value: unknown): value is UnknownRecord =>
  isObject(value) && !Array.isArray(value);

const sameKeys = (left: UnknownRecord, right: UnknownRecord): boolean => {
  const leftKeys = Object.keys(left);
  if (leftKeys.length !== Object.keys(right).length) return false;
  return leftKeys.every((key) => Object.prototype.hasOwnProperty.call(right, key));
};

const sameValues = (left: UnknownRecord, right: UnknownRecord): boolean =>
  Object.keys(left).every((key) => isEqual(left[key], right[key]));

const sameArrays = (left: unknown[], right: unknown[]): boolean =>
  left.length === right.length && left.every((item, index) => isEqual(item, right[index]));

/** True when both values are structurally equal. */
export const isEqual = (left: unknown, right: unknown): boolean => {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) && Array.isArray(right)) return sameArrays(left, right);
  if (!isRecord(left) || !isRecord(right)) return false;
  return sameKeys(left, right) && sameValues(left, right);
};
