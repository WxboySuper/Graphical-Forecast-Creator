/** Development-only tools must never render in production builds. */
export const isReviewDrawerEnabled = (): boolean => __GFC_DEV_MODE__;
