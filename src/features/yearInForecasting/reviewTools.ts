/** Development-only tools must never render in production builds. */
export const isReviewDrawerEnabled = (): boolean => __GFC_DEV_MODE__;

/** Development-only sample fixtures must never be selected in production builds. */
export const isFixtureDataEnabled = (): boolean => __GFC_DEV_MODE__;

/** Generic public recap preview is only reachable from a development query switch. */
export const isGenericYearPreviewEnabled = (search: string): boolean =>
  __GFC_DEV_MODE__ && new URLSearchParams(search).get('view') === 'generic';
