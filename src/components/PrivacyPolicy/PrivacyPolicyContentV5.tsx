import React from 'react';
import ContactEmailLink from '../ContactEmailLink';
import { isProductionPrivacyPolicyBuild } from './privacyPolicyConfig';

const CLERK_PRIVACY_URL = 'https://clerk.com/legal/privacy';
const CLERK_SUBPROCESSORS_URL = 'https://clerk.com/legal/subprocessors';

/** Section 7: deletion and retention, including what stays behind from the Firebase era. */
const RetentionSection: React.FC<{ isProduction: boolean }> = ({ isProduction }) => (
  <>
    <h3>7. Data Retention &amp; Deletion</h3>
    <p>
      You own your data. You can delete your account from the Account page after confirming the request and
      authenticating again. The deletion process ends any subscription linked to the account, then permanently removes
      your cloud-hosted cycles, profile data, synced settings, user-linked progress metrics, billing linkage, and Clerk
      sign-in{isProduction ? '' : ' from the beta'}. Your local, offline saves remain untouched on your device. If deletion cannot complete,
      contact us at the address in section 10 so we can help finish the request. Stripe may retain transaction records
      it is independently required to
      keep for payment, fraud-prevention, tax, or legal purposes, and we may queue deletion of the Stripe customer record
      linked to the account. Feedback you sent through the feedback form is described in section 6 and is not removed
      automatically when you delete your account.
    </p>
    <p>
      {isProduction
        ? 'When we moved off Firebase, we exported existing hosted account data into a private snapshot on Cloudflare so it could be copied into the new database when you first sign in. Leftover Firebase records may also remain. Deleting your account does not automatically remove that snapshot or those Firebase records. We plan to remove them after this change is confirmed stable.'
        : 'When we moved the beta off Firebase, we exported some existing beta testers’ hosted account data into a private snapshot on Cloudflare so it could be copied into the new database when you first signed in. Because production still uses Firebase sign-in, leftover Firebase sign-in records from the earlier setup may also remain. Deleting your beta account does not automatically remove that snapshot or those Firebase sign-in records. We plan to remove them when we later phase Firebase out of production, after that change is released and confirmed stable.'}{' '}
      Until
      then, they may be kept. If you want us to look for a migration snapshot or an old Firebase sign-in in the meantime,
      contact us at the address in section 10.
    </p>
    <p>
      Daily visitor and active-account totals are kept as non-user-specific aggregates for product operations. The
      one-way fingerprints used to count them are deleted at the end of each UTC day. Optional feature statistics expire
      automatically after about 90 days.
    </p>
  </>
);

/** Clerk+D1 in-app privacy policy body (Version 6), used by the beta and by production after the move. */
export const PrivacyPolicyContentV5: React.FC = () => {
  const isProduction = isProductionPrivacyPolicyBuild();
  return (
  <>
    <p>
      {isProduction
        ? 'This Version 6 applies to GFC (app.gfcweather.com), which now uses Clerk for sign-in and Cloudflare for hosted account data.'
        : 'This Version 6 applies to the GFC beta (beta.gfcweather.com). The production site remains on Version 5 and still uses Firebase Authentication and Firestore.'}
    </p>

    <p>
      <strong>TL;DR:</strong> Your local forecasts stay on your device. If you choose to make an account, we only
      collect what is strictly necessary to sync your work and securely manage your subscription.
    </p>

    <p>GFC is operated by Alexander Miller (&quot;Alex,&quot; also known as wxboysuper).</p>

    <p>
      <strong>Usage data:</strong> GFC counts daily visitors and active accounts without storing who they are, and
      offers an optional, anonymous feature-statistics setting that is off until you choose it. See section 5.
    </p>

    <h3>1. Local-First by Default</h3>
    <p>
      If you use Graphical Forecast Creator (GFC) without creating an account, all of your forecast data, preferences,
      and cycle history remain stored locally on your device. We do not have access to this data. To show maps and
      weather data, your browser loads map tiles and public data directly from providers such as OpenFreeMap, Esri,
      NOAA/National Weather Service, and (for population estimates) WorldPop. Those providers receive your IP address
      and normal browser request information under their own privacy policies; they do not receive your forecasts.
    </p>

    <h3>2. Account &amp; Authentication Data</h3>
    <p>
      If you choose to create an account to sync your settings or use premium features, we authenticate you through
      Clerk, Inc. (&quot;Clerk&quot;), which provides sign-in for {isProduction ? 'GFC' : 'the beta'}. Clerk processes this information on our behalf as a
      processor (or &quot;service provider&quot;) to operate authentication. Clerk&apos;s own privacy policy is at{' '}
      <a href={CLERK_PRIVACY_URL} target="_blank" rel="noopener noreferrer">
        {CLERK_PRIVACY_URL}
      </a>
      . We use essential session cookies, set by Clerk, strictly to keep you logged in, and we store:
    </p>
    <ul>
      <li>Your email address.</li>
      <li>Your authentication provider (Google or Email/Password).</li>
      <li>Basic profile information (name and avatar; profile images may be served from Clerk&apos;s image host).</li>
      <li>Your synced settings needed to keep the hosted account experience working across devices.</li>
    </ul>
    <p>
      You can sign in with Google (including Google&apos;s one-tap prompt, when shown) or with email and password. If you
      sign in with Google, Google receives the information needed to complete that sign-in under Google&apos;s privacy
      policy. Clerk may send you email to verify your address or reset your password; those messages are sent for us by
      Clerk, using mail records on gfcweather.com. To help block bots and abuse, Clerk may use its fraud-protection tools
      and Cloudflare Turnstile, which can receive your IP address and ordinary browser or device signals. Clerk and its
      subprocessors may process this information in the United States and other countries. Clerk&apos;s current subprocessor
      list is described at{' '}
      <a href={CLERK_SUBPROCESSORS_URL} target="_blank" rel="noopener noreferrer">
        {CLERK_SUBPROCESSORS_URL}
      </a>
      .
    </p>
    <p>
      If you already had {isProduction ? 'an account' : 'a beta account'} under the earlier Firebase sign-in, your hosted data is meant to carry over when
      you sign in to Clerk with the same verified email. Passwords from the old Firebase sign-in are not moved to Clerk.
      If you used email and password before, choose Create account with that same email and set a new password (or use
      Google sign-in if that is how you signed in before). If your account was migrated, we may also keep the previous
      account identifier so billing and entitlements stay connected.
    </p>

    <h3>3. Premium Cloud Storage &amp; Encryption</h3>
    <p>
      If you subscribe to GFC Premium and actively use Cloud Saves, your forecast cycles, metadata, and discussions are
      stored securely, encrypted in transit and at rest, on Cloudflare (D1). This data is stored strictly to provide
      cross-device synchronization. We do not sell this data or use it for advertising. Forecasts, discussions, and
      verification sessions that you do not save to the cloud remain on your device.
    </p>

    <h3>4. Payment Information</h3>
    <p>
      All payments are processed securely by Stripe. GFC does not collect, process, or store your credit card numbers
      or banking details. To operate subscriptions, we store limited billing metadata such as your subscription status,
      billing interval, renewal/cancellation state, and Stripe-linked customer or subscription identifiers needed to
      unlock and manage premium features.
    </p>

    <h3>5. Usage Counts, Optional Feature Statistics &amp; Progress Metrics</h3>
    <p>We collect usage information in three separate layers so you can see exactly what each one does. GFC may publish combined totals from account progress metrics when the totals do not identify anyone.</p>
    <p>
      <em>Always on (no cookies and no identifier stored on your device).</em> GFC counts how many people use it each day.
      When GFC opens, it sends a request to our telemetry service, which runs on Cloudflare. The service combines your
      IP address and browser user-agent with a secret value tied to the current date, turns that into a one-way
      fingerprint, and uses it only to count each browser once per UTC day. If you are signed in, GFC also sends a
      once-a-day &quot;active&quot; signal that is verified with your sign-in token; the service counts your account the same
      way, using your account identifier and the same date-based secret. The service keeps only the per-day totals. The
      one-way fingerprints used to avoid double counting are kept only for the current UTC day and are deleted by a
      scheduled job at the start of the next day. We do not store your IP address, user-agent, or account identifier in
      these counts, and the counts are not linked to your forecasts, your account, or the optional statistics below.
      Your browser keeps only the date of the last daily signal it sent, so the signal is not sent twice in a day.
      Cloudflare may also keep routine technical logs, such as IP address and timestamps, for requests to this service
      under its own policies.
    </p>
    <p>
      <em>Error reports (Sentry).</em> On production and beta hosted deployments, we use Sentry (a third-party error
      monitoring service) to capture application errors and limited performance data so we can fix bugs quickly. We do
      not use Sentry for advertising or the sale of personal data. Reports are designed to be scrubbed before they leave
      your browser: email addresses, IP addresses, account identifiers, request URLs and query strings, cookies, and
      similar sensitive values are removed from messages, page names, and performance traces, and forecast map payloads
      are not attached. We do not use session replay, and events are tagged by environment (production or beta) so
      staging issues stay separate from production.
    </p>
    <p>
      <em>Optional feature statistics (off until you choose).</em> A one-time prompt asks &quot;Help improve GFC?&quot; and offers
      to share anonymous counts of which features get used. Allow and No thanks are equal choices, nothing is
      preselected, and closing the prompt without choosing counts as No thanks. Nothing in this layer is sent unless you
      choose Allow. If you do, when you use certain features (for example opening a page, creating, exporting, or saving
      a forecast, using verification, opening a mesoscale layer, changing a map layer, using a premium feature, or seeing
      an error), GFC sends only the name of the event, an optional short non-personal detail (such as a page name, layer
      name, or error type, never text you typed), the GFC version, and, in the desktop app, which operating system it is
      running on. Our service adds your country, taken from
      Cloudflare. We do not send or store your account identifier, a fingerprint, your IP address, a session identifier,
      free text, or any forecast contents, coordinates, or filenames with these events. They are stored in
      Cloudflare&apos;s analytics service, which automatically expires them after about 90 days. You can change your choice
      at any time from the More (&hellip;) menu under Usage data. Because these statistics and the daily counts are not
      linked to you or your account, we cannot find or delete one person&apos;s entries; to stop contributing, turn the
      setting off.
    </p>
    <p>
      Neither choice affects access to GFC, and we do not use any of this for advertising, cross-site tracking, or the
      sale of personal data. Earlier versions of GFC used a self-hosted analytics tool (Umami); it has been replaced by
      the services described here.
    </p>
    <p>
      If you are signed in, we also store limited progress metrics tied to your account so we can show you your own
      activity inside GFC. This may include values such as active-day streak, total active days, forecast saves, cloud
      saves, discussions written, and verification sessions run. Your individual account metrics are visible only to you inside
      your account view. To avoid counting the same device twice for the same account, the hosted app keeps a random
      device identifier in your browser&apos;s local storage. When you are signed in, our server stores short daily
      de-duplication records for your account to count active devices (up to five per day). They contain your account
      identifier, the date, and either a one-way hash that combines the device identifier with your account identifier
      or the number of devices active that day. These records are intended to expire automatically after about 35 days,
      and they are removed with your account data when you delete your account. When you are not signed in, the device
      identifier is not stored on our server.
    </p>
    <p>
      For a privacy question or an access or deletion request about usage data, contact us at the address in section 10
      with the approximate date, browser or device, and details of what you want us to locate.
    </p>

    <h3>6. Feedback You Send Us</h3>
    <p>
      The Send feedback form is optional and available to signed-in users; you can share feedback in our Discord instead
      if you prefer not to use it. When you send feedback we collect:
    </p>
    <ul>
      <li>The message you write and the type you choose (bug, idea, praise, question, or other).</li>
      <li>
        Technical context added automatically: the page you were on (path only, without query strings or fragments), the
        GFC version, whether you were using beta or production, your screen size, and your browser user-agent. We do not
        attach your forecast data.
      </li>
      <li>
        A one-way hash of your account identifier, created with a secret value. We use it only to limit spam and duplicate
        submissions; it is not your account identifier.
      </li>
      <li>
        Your email address, only if you tick &quot;You can email me about this feedback&quot; and your email address is verified. We
        contact you only if you opted in.
      </li>
    </ul>
    <p>
      Please do not put passwords, payment details, or other sensitive personal information in your message. We use
      feedback to fix bugs and decide what to build; we do not sell it or use it for advertising. Feedback is stored with
      Cloudflare (our feedback service and database). Only GFC maintainers can read it. Cloudflare also processes requests
      to the feedback service and may keep routine technical logs, such as IP address and timestamps, under its own
      policies.
    </p>
    <p>
      We keep feedback until we delete it, and we may keep useful feedback after you delete your account because it is
      stored without your profile (it includes your email only if you opted in). Deleting your account does not
      automatically remove feedback you sent. To have specific feedback deleted, contact us at the address in section 10
      and describe roughly when you sent it and what it said; we will remove it.
    </p>

    <RetentionSection isProduction={isProduction} />

    <h3>8. Age Restrictions</h3>
    <p>
      GFC is intended for general audiences and is not directed at children under the age of 13. By creating an account,
      you confirm you are 13 years of age or older.
    </p>

    <h3>9. Security &amp; Breach Notification</h3>
    <p>
      We rely on established service providers to run {isProduction ? 'GFC' : 'the GFC beta'} and keep your data safe: Clerk for sign-in; Google for
      Google sign-in; Cloudflare for hosting, the {isProduction ? '' : 'beta '}API, hosted account data and cloud saves, migration snapshots, the
      feedback service, anonymous counts, and optional analytics; Stripe for payments; Sentry for error monitoring; and
      PurelyMail for our email address. These providers are based in or process data in the United States and other
      countries. In the unlikely event of a data breach that compromises your account information, we will notify
      affected users via email as quickly as legally and technically possible.
    </p>

    <h3>10. Policy Changes &amp; Contact</h3>
    <p>
      We may update this policy as GFC evolves. Significant changes will be communicated via in-app notices or email. We
      do not sell or share your personal information for advertising. You can ask us for a copy of your account data, to
      correct it, or to delete it, and you can turn optional feature statistics off at any time from the More (&hellip;)
      menu under Usage data; we aim to respond within 30 days. For privacy questions, or to request manual data deletion,
      contact us at <ContactEmailLink />.
    </p>
  </>
  );
};
