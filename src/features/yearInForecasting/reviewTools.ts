/** Development-only tools must never render in production builds. */
export const isReviewDrawerEnabled = (): boolean => __GFC_DEV_MODE__;

/** Development-only sample fixtures must never be selected in production builds. */
export const isFixtureDataEnabled = (): boolean => __GFC_DEV_MODE__;
