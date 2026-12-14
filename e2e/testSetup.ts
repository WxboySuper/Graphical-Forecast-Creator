import type { Page } from '@playwright/test';

const privacyPolicyAcceptedVersion =
  process.env.GFC_E2E_BETA_AUTH_BACKEND === 'clerk-d1' ? '5' : '4';

/** Prepares app-level browser state so route and UI tests can exercise their target behavior. */
export const prepareAppState = async (page: Page): Promise<void> => {
  await page.addInitScript((privacyVersion: string) => {
    localStorage.setItem('gfc-local-beta-bypass', 'true');
    localStorage.setItem('gfc-tos-accepted', '4');
    localStorage.setItem('gfc-privacy-policy-accepted', privacyVersion);
    localStorage.setItem('gfc-telemetry-consent', 'denied');
  }, privacyPolicyAcceptedVersion);
};

/** Selects the default Forecast workspace through the Forecast menu. */
export const navigateToSevereForecast = async (page: Page): Promise<void> => {
  await page.getByRole('button', { name: /^Forecast menu(?:,|$)/ }).click();
  await page.getByRole('menuitem', { name: 'Severe forecast workspace' }).click();
};

/**
 * Opens Discussion in the Severe workspace. The Severe menu link always drops the
 * `surface` query parameter, so wait for that before choosing the Discussion tab;
 * checking earlier would read the stale URL of the page being left.
 */
export const navigateToDiscussion = async (page: Page): Promise<void> => {
  await navigateToSevereForecast(page);
  await page.waitForURL((url) => url.pathname === '/forecast/severe' && url.searchParams.get('surface') !== 'discussion');
  await page.getByRole('tab', { name: 'Discussion', exact: true }).click();
  await page.waitForURL((url) => url.pathname === '/forecast/severe' && url.searchParams.get('surface') === 'discussion');
  await page.getByRole('heading', { name: 'Forecast Discussion' }).waitFor();
};
