/** Build-time privacy policy version, changelog, and helpers for the in-app modal. */

export const STORAGE_KEY = 'gfc-privacy-policy-accepted';

/** True when the build bundles the beta Clerk+D1 sign-in and D1 API path. */
export function isClerkD1PrivacyPolicyBuild(): boolean {
  return typeof __GFC_BETA_CLERK_D1__ !== 'undefined' && __GFC_BETA_CLERK_D1__;
}

/** True for the production build, where Clerk+D1 wording must not say "beta". */
export function isProductionPrivacyPolicyBuild(): boolean {
  return typeof __GFC_BUILD_TARGET__ !== 'undefined' && __GFC_BUILD_TARGET__ === 'production';
}

/** Returns the in-app privacy policy version string for the active build. */
export function getPrivacyPolicyVersion(): string {
  return isClerkD1PrivacyPolicyBuild() ? '6' : '5';
}

/** Returns the human-readable last-updated date for the active in-app policy. */
export function getPrivacyPolicyLastUpdated(): string {
  return 'December 20, 2026';
}

export const PRIVACY_POLICY_CHANGELOG: Record<string, string[]> = {
  '1.2.0': [
    'We added a disclosure for hosted error monitoring (Sentry) on production and beta deployments.',
    'Error monitoring does not use session replay and does not send IP addresses or cookies by default.',
    'Forecast map data is not attached to error reports; only limited diagnostic data is collected to fix bugs.',
  ],
  '1.3.0': [
    'We now use Google Analytics (GA4) to measure aggregate traffic on the production site.',
    'GA4 is loaded only on the hosted production domain, not on localhost development builds.',
  ],
  '1.4.0': [
    'We replaced Google Analytics and the previous hosted metrics collector with self-hosted Umami product analytics.',
    'Production and beta analytics are kept in separate reporting zones, and the same local preference can disable non-essential analytics for both.',
  ],
  '1.5.0': [
    'We clarified that cookie-free product analytics use a pseudonymous visitor/session identifier, not account identity.',
    'We added a clearer description of the coarse technical and IP-derived location information visible in our self-hosted analytics.',
  ],
  '1.6.0': [
    'Non-essential product analytics are now disabled by default and require a separate, optional opt-in.',
    'You can withdraw that telemetry permission at any time without affecting access to GFC.',
  ],
  '1.7.0': [
    'We minimized new product-analytics location collection and documented how to request access or deletion help for pseudonymous telemetry.',
    'We clarified that a fixed event-level telemetry retention period is still an unresolved operational decision.',
  ],
  '1.8.0': [
    'We added a section describing the optional Send feedback form: what it collects, where it is stored (Cloudflare and a private Discord channel), and how long it is kept.',
    'Feedback is kept until we delete it and is not removed automatically when you delete your account; you can ask us to delete it at any time.',
    'We now list Cloudflare among the infrastructure providers that process requests for the beta site and feedback service.',
    'Our contact address for privacy questions and deletion requests is now contact@gfcweather.com.',
  ],
  '2': [
    'The Privacy Policy now uses the flat Version 2 label for the v2 release. You will need to accept this updated version before continuing.',
  ],
  '3': [
    'We replaced our self-hosted Umami analytics with Cloudflare-hosted usage counts and optional feature statistics.',
    'Daily visitor and active-account totals are counted without cookies. Only the totals are kept, and the one-way fingerprints used to avoid double counting are deleted at the end of each day.',
    'A new one-time "Help improve GFC?" prompt replaces the setting that used to sit at the top of this policy. Optional feature statistics stay off until you allow them, and you can change the choice any time from the More menu under Usage data.',
    'Optional statistics are stored by Cloudflare and expire automatically after about 90 days. Error reports are now scrubbed more thoroughly, including performance traces.',
  ],
  '4': [
    'We now explain that your browser loads map tiles and public weather data directly from providers such as OpenFreeMap, Esri, NOAA/National Weather Service, and WorldPop, which see your IP address but not your forecasts.',
    'Feedback you send is stored with Cloudflare only; we removed the mention of a Discord copy because that feature is not turned on.',
    'We now list every service provider we use: Google Firebase, Stripe, Cloudflare, Sentry, Hostinger, and PurelyMail.',
    'We added your privacy rights (access, correction, deletion), a statement that we do not sell or share personal information for advertising, and a 30-day response target.',
  ],
  '5': [
    'We added a disclosure that GFC may publish combined totals from account progress metrics when the totals do not identify anyone.',
  ],
};

const BETA_PRIVACY_POLICY_CHANGELOG: Record<string, string[]> = {
  ...PRIVACY_POLICY_CHANGELOG,
  '5': [
    'This update applies to the GFC beta. The production site is unchanged and still uses the previous policy.',
    'On the beta, we now use Clerk for sign-in instead of Firebase Authentication, and we store hosted account data and cloud saves on Cloudflare instead of Firestore.',
    'You can sign in with Google or with email and password. Existing beta accounts are linked by verified email. Passwords from the old Firebase sign-in do not move to Clerk, so if you used email and password before, choose Create account with the same email.',
    'Clerk uses essential session cookies to keep you signed in, may send verification or password-reset email, may host your profile image, and may use bot and fraud checks (including Cloudflare Turnstile). See Clerk’s privacy policy at https://clerk.com/legal/privacy.',
    'Deleting your beta account removes your Clerk sign-in and your data in our beta database. A migration snapshot, and any leftover Firebase sign-in from the earlier setup, may remain until we later phase Firebase out of production; we plan to remove them as part of that cleanup.',
  ],
  '6': ['We may publish combined totals from account progress metrics when the totals do not identify anyone.'],
};

// Production users come from Version 5 (Firebase), so their Version 6 notes must describe the move.
const PRODUCTION_CLERK_PRIVACY_POLICY_CHANGELOG: Record<string, string[]> = {
  ...PRIVACY_POLICY_CHANGELOG,
  '6': [
    'We now use Clerk for sign-in instead of Firebase Authentication, and we store hosted account data and cloud saves on Cloudflare instead of Firestore.',
    'You can sign in with Google or with email and password. Existing accounts are linked by verified email. Passwords do not move, so if you used email and password before, choose Create account with the same email.',
    'Clerk uses essential session cookies, may send verification or password-reset email, may host your profile image, and may use bot and fraud checks (including Cloudflare Turnstile). See https://clerk.com/legal/privacy.',
    'Deleting your account removes your Clerk sign-in and your data in our database. A migration snapshot and leftover Firebase records may remain until we remove them after the move is stable.',
  ],
};

/** Compares flat or dotted privacy policy version labels for ordering. */
export function comparePolicyVersions(left: string, right: string): number {
  if (!/^\d+(?:\.\d+)*$/.test(left) || !/^\d+(?:\.\d+)*$/.test(right)) return 1;
  const leftParts = left.split('.').map(Number);
  const rightParts = right.split('.').map(Number);
  const length = Math.max(leftParts.length, rightParts.length);

  for (let index = 0; index < length; index += 1) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (difference !== 0) return difference;
  }

  return 0;
}

/** Returns the ordered list of changelog entries newer than `lastAcceptedVersion`. */
export function getWhatsNewItems(lastAcceptedVersion: string | null): string[] {
  const activeVersion = getPrivacyPolicyVersion();
  const clerkChangelog = isProductionPrivacyPolicyBuild()
    ? PRODUCTION_CLERK_PRIVACY_POLICY_CHANGELOG
    : BETA_PRIVACY_POLICY_CHANGELOG;
  const changelog = isClerkD1PrivacyPolicyBuild() ? clerkChangelog : PRIVACY_POLICY_CHANGELOG;
  const items: string[] = [];
  for (const [version, entries] of Object.entries(changelog)) {
    if (comparePolicyVersions(version, activeVersion) > 0) continue;
    if (lastAcceptedVersion == null || comparePolicyVersions(version, lastAcceptedVersion) > 0) {
      items.push(...entries);
    }
  }
  return items;
}
