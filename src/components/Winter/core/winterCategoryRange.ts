/** Rules for a category's min and max when the form saves it. Loaded data is not checked against these. */

/** True when a probability bound is set and falls outside 0-100. */
const isOutsidePercent = (bound: number | null): boolean => bound !== null && (bound < 0 || bound > 100);

/** True when both bounds are set and min is above max. */
const isInverted = (min: number | null, max: number | null): boolean => min !== null && max !== null && min > max;

/** Returns the message for a category range that cannot be saved, or null when it is valid. */
export const validateCategoryRange = (mode: string, min: number | null, max: number | null): string | null => {
  if (mode === 'probabilistic' && [min, max].some(isOutsidePercent)) return 'Probabilities must be between 0 and 100%.';
  return isInverted(min, max) ? 'Min cannot be above Max.' : null;
};
