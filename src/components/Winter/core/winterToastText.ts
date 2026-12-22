/** Longest user-typed name a Winter toast shows in full; longer names end with an ellipsis. */
export const WINTER_TOAST_NAME_LIMIT = 60;

/** Shortens a user-typed name for a toast message. The stored name is never changed. */
export const toastName = (name: string): string =>
  name.length <= WINTER_TOAST_NAME_LIMIT
    ? name
    : `${name.slice(0, WINTER_TOAST_NAME_LIMIT - 1).trimEnd()}…`;
