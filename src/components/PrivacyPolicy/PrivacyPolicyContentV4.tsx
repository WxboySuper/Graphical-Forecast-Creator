import React from 'react';
import ContactEmailLink from '../ContactEmailLink';

/** Firebase-era in-app privacy policy body (Version 5). */
export const PrivacyPolicyContentV4: React.FC = () => (
  <>
    <p>
      <strong>TL;DR:</strong> Your local forecasts stay on your device. If you choose to make an account, we only
      collect what is strictly necessary to sync your work and securely manage your subscription.
    </p>

    <h3>1. Local-First by Default</h3>
    <p>
      If you use Graphical Forecast Creator (GFC) without creating an account, all of your forecast data, preferences,
      and cycle history remain stored locally on your device. We do not have access to this data.
      To show maps and weather data, your browser loads map tiles and public data directly from providers such as
      OpenFreeMap, Esri, NOAA/National Weather Service, and (for population estimates) WorldPop. Those providers
      receive your IP address and normal browser request information under their own privacy policies; they do not
      receive your forecasts.
    </p>

    <h3>2. Account &amp; Authentication Data</h3>
    <p>
      If you choose to create an account to sync your settings or use premium features, we authenticate you via
      Firebase Auth. We use essential session cookies strictly to keep you logged in and we store:
    </p>
    <ul>
      <li>Your email address.</li>
      <li>Your authentication provider (Google or Email/Password).</li>
      <li>Basic profile information (name/avatar).</li>
      <li>Your synced settings needed to keep the hosted account experience working across devices.</li>
    </ul>

    <h3>3. Premium Cloud Storage &amp; Encryption</h3>
    <p>
      If you subscribe to GFC Premium and actively use Cloud Saves, your forecast cycles, metadata, and discussions are
      stored securely, encrypted in transit and at rest, via Firebase. This data is stored strictly to provide
      cross-device synchronization. We do not sell this data or use it for advertising.
    </p>

    <h3>4. Payment Information</h3>
    <p>
      All payments are processed securely by Stripe. GFC does not collect, process, or store your credit card numbers
      or banking details. To operate subscriptions, we store limited billing metadata such as your subscription
      status, billing interval, renewal/cancellation state, and Stripe-linked customer or subscription identifiers
      needed to unlock and manage premium features.
    </p>

    <h3>5. Usage Counts, Optional Feature Statistics &amp; Progress Metrics</h3>
    <p>
      We collect usage information in three separate layers so you can see exactly what each one does. GFC may publish combined totals from account progress metrics when the totals do not identify anyone.
    </p>
    <p>
      <em>Always on (no cookies and no identifier stored on your device).</em> GFC counts how many people use it each day. When
      GFC opens, it sends a request to our telemetry service, which runs on Cloudflare. The service combines your IP
      address and browser user-agent with a secret value tied to the current date, turns that into a one-way
      fingerprint, and uses it only to count each browser once per UTC day. If you are signed in, GFC also sends a
      once-a-day &quot;active&quot; signal that is verified with your sign-in token; the service counts your account the
      same way, using your account identifier and the same date-based secret. The service keeps only the per-day
      totals. The one-way fingerprints used to avoid double counting are kept only for the current UTC day and are
      deleted by a scheduled job at the start of the next day. We do not store your IP address, user-agent, or account
      identifier in these counts, and the counts are not linked to your forecasts, your account, or the optional
      statistics below. Your browser keeps only the date of the last daily signal it sent, so the signal is not sent
      twice in a day. Cloudflare may also keep routine technical logs, such as IP address and timestamps, for
      requests to this service under its own policies.
    </p>
    <p>
      <em>Error reports (Sentry).</em> On production and beta hosted deployments, we use Sentry (a third-party error
      monitoring service) to capture application errors and limited performance data so we can fix bugs quickly. We do
      not use Sentry for advertising or the sale of personal data. Reports are designed to be scrubbed before they leave
      your browser: email addresses, IP addresses, account identifiers, request URLs and query strings, cookies, and
      similar sensitive values are removed from messages, page names, and performance traces, and forecast map
      payloads are not attached. We do not use session replay, and events are tagged by environment (production or
      beta) so staging issues stay separate from production.
    </p>
    <p>
      <em>Optional feature statistics (off until you choose).</em> A one-time prompt asks &quot;Help improve GFC?&quot; and
      offers to share anonymous counts of which features get used. Allow and No thanks are equal choices, nothing is
      preselected, and closing the prompt without choosing counts as No thanks. Nothing in this layer is sent unless
      you choose Allow. If you do, when you use certain features (for example opening a page, creating, exporting, or
      saving a forecast, using verification, opening a mesoscale layer, changing a map layer, using a premium feature,
      or seeing an error), GFC sends only the name of the event, an optional short non-personal detail (such as a page
      name, layer name, or error type, never text you typed), the GFC version, and, in the desktop app, which operating
      system it is running on. Our service adds your country,
      taken from Cloudflare. We do not send or store your account identifier, a fingerprint, your IP address, a
      session identifier, free text, or any forecast contents, coordinates, or filenames with these events. They are
      stored in Cloudflare&apos;s analytics service, which automatically expires them after about 90 days. You can
      change your choice at any time from the More (&hellip;) menu under Usage data. Because these statistics and the
      daily counts are not linked to you or your account, we cannot find or delete one person&apos;s entries; to stop
      contributing, turn the setting off.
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
      identifier, the date, and either a one-way hash that combines the device identifier with your account
      identifier or the number of devices active that day. These records are intended to expire automatically after about 35 days, and they are removed with your
      account data when you delete your account. When you are not signed in, the device identifier is not stored on
      our server.
    </p>
    <p>
      For a privacy question or an access or deletion request about usage data, contact us at the address in section
      10 with the approximate date, browser or device, and details of what you want us to locate.
    </p>

    <h3>6. Feedback You Send Us</h3>
    <p>
      The Send feedback form is optional and available to signed-in users; you can share feedback in our Discord
      instead if you prefer not to use it. When you send feedback we collect:
    </p>
    <ul>
      <li>The message you write and the type you choose (bug, idea, praise, question, or other).</li>
      <li>
        Technical context added automatically: the page you were on (path only, without query strings or
        fragments), the GFC version, whether you were using beta or production, your screen size, and your browser
        user-agent. We do not attach your forecast data.
      </li>
      <li>
        A one-way hash of your account identifier, created with a secret value. We use it only to limit spam and
        duplicate submissions; it is not your account identifier.
      </li>
      <li>
        Your email address, only if you tick &quot;You can email me about this feedback&quot; and your email address is
        verified. We contact you only if you opted in.
      </li>
    </ul>
    <p>
      Please do not put passwords, payment details, or other sensitive personal information in your message. We use
      feedback to fix bugs and decide what to build; we do not sell it or use it for advertising. Feedback is stored
      with Cloudflare (our feedback service and database). Only GFC maintainers can read it. Cloudflare also processes
      requests to the feedback service and may keep routine technical logs, such as
      IP address and timestamps, under its own policies.
    </p>
    <p>
      We keep feedback until we delete it, and we may keep useful feedback after you delete your account because it
      is stored without your profile (it includes your email only if you opted in). Deleting your account does not
      automatically remove feedback you sent. To have specific feedback deleted, contact us at the address in
      section 10 and describe roughly when you sent it and what it said; we will remove it.
    </p>

    <h3>7. Data Retention &amp; Deletion</h3>
    <p>
      You own your data. You can delete your account from the Account page after confirming the request and
      authenticating again. The deletion process ends any subscription linked to the account, then permanently removes
      your cloud-hosted cycles, profile data, synced settings, user-linked progress metrics, billing linkage, and
      Firebase sign-in. Your local, offline saves remain untouched on your device. If cleanup cannot finish, the
      sign-in is kept available so you can retry. We retain a one-way hash of the deleted Firebase identifier as a
      deletion-safety marker so delayed billing events cannot recreate the account; it contains no email, profile,
      settings, metrics, or forecast content. Stripe may retain transaction records it is independently required to
      keep for payment, fraud-prevention, tax, or legal purposes. Feedback you sent through the feedback form is
      described in section 6 and is not removed automatically when you delete your account.
    </p>
    <p>
      Daily visitor and active-account totals are kept as non-user-specific aggregates for product operations. The
      one-way fingerprints used to count them are deleted at the end of each UTC day. Optional feature statistics
      expire automatically after about 90 days.
    </p>

    <h3>8. Age Restrictions</h3>
    <p>
      GFC is intended for general audiences and is not directed at children under the age of 13. By creating an
      account, you confirm you are 13 years of age or older.
    </p>

    <h3>9. Security &amp; Breach Notification</h3>
    <p>
      We rely on established service providers to run GFC and keep your data safe: Google (Firebase Authentication
      and Firestore) for accounts and cloud saves, Stripe for payments, Cloudflare for hosting, the feedback service,
      anonymous counts, and optional analytics, Sentry for error monitoring, Hostinger for the server that runs the
      GFC API, and PurelyMail for our email address. These providers are based in or process data in the United States
      and other countries. In the unlikely event of a data breach that compromises your account information, we will notify affected users via
      email as quickly as legally and technically possible.
    </p>

    <h3>10. Policy Changes &amp; Contact</h3>
    <p>
      We may update this policy as GFC evolves. Significant changes will be communicated via in-app notices or email.
      We do not sell or share your personal information for advertising. You can ask us for a copy of your account
      data, to correct it, or to delete it, and you can turn optional feature statistics off at any time from the
      More (&hellip;) menu under Usage data; we aim to respond within 30 days. For privacy questions, or to request
      manual data deletion, contact us at{' '}
      <ContactEmailLink />.
    </p>
  </>
);
