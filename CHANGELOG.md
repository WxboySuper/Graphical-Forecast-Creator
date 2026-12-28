# Changelog
<!-- markdownlint-disable -->

All notable changes to GFC are recorded here. Entries focus on changes users can notice; internal refactors and maintenance-only work are left out.

## [Unreleased]

### Next major / beta

#### Added


<!-- Next-major work goes here. -->

### Stable v2.x hotfixes

#### Added

- **Desktop beta downloads:** The homepage now links to the newest available Windows, Linux, and unsigned macOS beta installers.

#### Changed

- **Usage counts by channel:** The daily usage report now counts the live site and the beta site separately, and no longer counts local test copies.

#### Fixed

- **Home page AI disclosure:** The default home page now shows the AI development disclosure for both signed-in and signed-out users, including ways to report problems through feedback, Discord, or GitHub Issues.
- **Please-update prompt for the v3 cutover:** When the server says writes are frozen for the move to v3, or a cloud write is refused after v3 is published, this version asks you to reload GFC. Ordinary server and network errors do not show the prompt.
- **Server write freeze:** The API can refuse new writes with a clear message while account data moves to v3. It is off unless the operator switches it on.
- **Legacy cloud copy deletion:** Deleting an older cloud copy now removes it from the Cloud Library list immediately instead of leaving it displayed after the delete succeeds.
- **Hidden legacy copy refusal:** When an older cloud copy cannot be deleted because hidden stored entries would also be removed, the error now explains that reason instead of blaming other listed copies.
- **Cross-tab autosave conflict:** Loading the other tab's saved forecast version no longer writes it back and triggers another conflict in the source tab, while edits made afterward still autosave normally.
- **Deleting older cloud copies:** Cloud Library no longer says an older cloud copy was deleted when it was not. A lone older copy is now removed; otherwise you see why it cannot be deleted or renamed.
- **Autosave conflict recovery:** Loading another tab's saved version now refreshes the editor fields and clears the cloud forecast selection from this tab so the workspace matches the version that was loaded.
- **Discussion drafts:** After loading the other tab's autosaved version, the discussion editor resets to that version's text instead of retaining this tab's unsaved drafts.
- **Severe tabs no longer overwrite each other's autosave:** When another tab changes the saved Severe forecast, this tab pauses autosave and asks you to choose: load the other tab's version, or keep this tab's version.
- **Significant polygons across day switches:** A significant outlook polygon drawn on one day now keeps its significant flag if the forecast day is switched before the drawn geometry finishes processing.
- **Stale categorical outlooks:** Deleting the last probabilistic tornado, wind, hail, or Day 3 total severe polygon now clears the auto-generated categorical risk areas instead of leaving them behind, while preserving manual TSTM and imported categorical areas.
- **Legacy categorical outlook areas:** Opening a saved cycle or switching to a day with no probabilistic source now keeps its categorical areas instead of deleting them. They become ordinary areas you can edit or delete. Generated areas are still cleared when you delete the last polygon they came from.
- **Stale derivation errors:** Removing the last probabilistic source also clears any leftover automatic categorical generation error, including errors from an initial failed derivation.
- **Day-switch outlook reset:** Switching to a forecast day that does not support the currently selected outlook type now selects an allowed type with its default probability and clears any carried-over significant flag, so the next drawn polygon is saved.
- **Stale verification grades:** Changing the forecast day, report date, or use-today setting while a grade is still loading now discards that run, so its late results and progress no longer replace the user's current selection.
- **DAT survey requests:** A discarded grade run no longer cancels the NOAA DAT survey request started by a newer grade run.
- **Forecast Grade map on phones:** The Forecast Grade map now has a visible height at phone and narrow widths, so the basemap and overlays render after a forecast package loads.
- **Forecast Grade survey window:** NOAA DAT survey evidence for Forecast Grade now uses the SPC report day (12Z to 12Z the following day), and "Use today" resolves to the current SPC report day, matching the storm reports.
- **Monitor NWS alert rendering:** Skip malformed or unsupported NWS alert geometries instead of crashing, so the remaining active alerts still display on the map.
- **Error reports:** A file that fails to load because your connection dropped is no longer reported as an app error. Failures while GFC's server is reachable are still reported.
- **Cloud Library notice:** Signed-in free users now see that saved cycles remain available to open while saving to the cloud requires Premium.

<!-- Add stable-line changes here. -->

## v2.6.0

#### Added

- **Security reports:** The contact page now lists how to report a security problem privately by email or through GitHub, and gfcweather.com publishes a security.txt file and security policy.

<!-- Add stable-line changes here. -->

#### Changed

- **Marketing homepage:** gfcweather.com now describes GFC as the place to make forecasts for every skill level, sends plain HTTP visits to HTTPS, and loads the decorative MapLibre maps only after the page is ready, with smaller minified assets.

#### Fixed

- **Error reporting:** Harmless errors raised when someone clears site data while Firebase is writing to IndexedDB are no longer sent as error reports, even when they include stack details.

## v2.5.0

#### Fixed

- **Auto-categorical worker loop:** If the background script that derives categorical risks cannot load, GFC now stops retrying after a few attempts instead of requesting it endlessly. This removes the runaway request traffic some browsers produced.
- **Missing app files:** Requests for missing app asset files now return a 404 error instead of the app's HTML page.

<!-- Add stable-line changes here. -->

## v2.4.0

#### Fixed

- **Error reporting:** A harmless browser console error from Google's sign-in helper is no longer reported as an app crash, so error reports stay focused on problems that affect the forecast workspace.
- **Forecast history retention:** GFC keeps about 13 months of grade history and a small on-device record of each saved forecast, so a full year of forecasting is still available for the year-end report. The grade list still shows your latest 25 grades, and Cycle History still shows your latest 50 saved forecasts.
- **Loading after an update:** If GFC is updated while your tab is open, Forecast Grade and the Monitor mesoscale panel and legend now refresh the page once instead of showing an error.
- **Quick-exit autosave:** Forecast edits made just before closing or reloading are now saved and restored when you reopen the editor.
- **Discussion text on exit:** Discussion text typed just before closing or reloading is now saved and restored when you reopen the editor.

#### Added

- **Service health checks:** Public health endpoints now report when the marketing site, app shell, API, feedback service, or telemetry service is unavailable, and name the failing part.
- **Premium upgrade survey:** Paying Premium users see a one-time in-app prompt asking why they upgraded and what would make Premium worth more. Answers go through the existing feedback service with a dedicated category so the team can filter them. The prompt introduces itself as a short optional question, explains in plain language how answers are used, and offers a clear Not now choice alongside Don't ask again. Its footer actions wrap on very narrow screens instead of overflowing the dialog edge.

## v2.3.0

#### Added

<!-- Add stable-line changes here. -->

#### Fixed

- **Population estimate:** Invalid outlook geometry now shows an error instead of crashing while forecast polygons are combined.
- **Monitor alert refresh:** Replacing the loading status after a refresh no longer crashes if browser translation has wrapped its text.

## v2.2.0

#### Dependencies

- **Cross-spawn security update:** Updates the transitive cross-spawn dependency to 7.1.2 to resolve a security advisory in build tooling with no change to app behavior.

- **Server security updates:** Patched server dependencies clear the critical and moderate audit findings without changing application behavior.

#### Fixed

- **Screen-reader controls:** Discussion formatting and cycle-date controls are clearly labeled; forecast-day controls announce which day is selected and whether forecast data is available.
- **Toast dismissal:** Notifications now provide a dismiss button and stay visible while keyboard focus is inside them.
- **Cloud save recovery:** Workspace autosave stays with the active forecast. Returning to a visible tab no longer re-enables sync unless it was paused while hidden.
- **Sentry source maps:** Upload source maps from the final production build output so release artifacts match the shipped JavaScript.
- **Coastal outlook trimming:** Editing an outlook along the shoreline keeps the valid land area instead of failing when land-mask clipping leaves a tiny sliver.
- **Usage reporting:** Opted-in counts for the first drawn shape, JPEG map exports, and mesoscale workspace opens are now accepted and shown with readable names on the usage dashboard.
- **Toast focus return:** Keyboard focus returns to the previous control when a focused notification is removed by the queue instead of being dropped.
- **Accessible day and error announcements:** Forecast day buttons are announced as Day 1 through Day 8, and error messages are announced assertively for screen-reader users.
- **Documentation drawer focus:** Tab stays inside the open Documentation drawer and focus returns to the More actions button after closing it with Escape.
- **Cycle history focus:** Tab stays inside the open cycle history modal and focus returns to the History button that opened it after closing with Escape.
- **Keyboard focus on buttons:** Buttons now show a visible focus outline when navigated to with a keyboard.

## v2.1.0

#### Changed

- **Terms of Service:** Version 4 names Alexander Miller as the GFC operator and prompts existing users to accept the updated terms again.

#### Added

- **Send feedback:** Send feedback is now available in the production app from the Resources menu.
- **Home page testimonial:** The home page shows a second GFC user testimonial alongside the existing one.

#### Fixed

- **Custom workspace map:** The Custom forecast workspace map now fills its pane instead of shrinking to its content width.
- **Monitor alerts:** Monitor again loads active weather alerts instead of failing the refresh.
- **Mesoscale session:** Opening the Mesoscale page restores the saved areas and discussion and keeps saving edits on this device.
- **Send feedback:** The production app hides Send feedback until the feedback service is live. The beta site keeps it.

## v2.0.0

#### Added

- **Marketing site:** gfcweather.com becomes the public home of Graphical Forecast Creator, with Features, Learn (a beginner walkthrough and an experienced-forecaster guide), Pricing, What's new, About, Contact, Terms of Service, and Privacy Policy pages. The app moves to app.gfcweather.com.
- **Mesoscale workspace:** A new Forecast workspace for mesoscale analysis. Browse HRRR, RAP, and RRFS model fields (CAPE, helicity, composite reflectivity, and more) by run and forecast hour with readable names, then draw and style your own areas on top. It has a matching panel in Monitor.
- **Mesoscale areas and discussion:** Draw polygons, circles, ellipses, and rectangles with forecaster hazard styling, reshape them vertex by vertex with the mouse or keyboard (stepping, arrow-key nudging, add and delete), and write a mesoscale discussion alongside them. Areas and discussion save on your device and keep working when model data is unavailable.
- **Mesoscale radar and satellite context:** Overlay MRMS reflectivity and GOES satellite imagery beneath drawn areas, with per-layer opacity and freshness labels.
- **Fixed-layer Significant Tornado Parameter:** A derived HRRR and RRFS index calculated from verified model fields. It appears alongside the other mesoscale model fields.
- **Outlook editing:** Paint-bucket and Step/Set editing for probabilistic outlooks, with undo and redo and geometry copy between hazards.
- **Population and cities:** A WorldPop estimate for the active day's outlook polygons, including the cities inside them from a bundled public-domain places dataset.
- **KMZ/KML export:** Export forecast products as KMZ or KML files for use in Google Earth and other mapping tools.
- **Send feedback on beta:** On beta.gfcweather.com, signed-in users can send bugs, ideas, and questions from the Resources menu, and the site shows a beta notice with an always-visible feedback button.

#### Changed

- **Legal policies and telemetry consent:** Terms of Service version 3 and Privacy Policy version 4 take effect November 21, 2026, and existing users are asked to accept them again. The policies describe the Cloudflare telemetry, Sentry scrubbing, the Send feedback form, the device identifier and short-lived records behind daily active counts, retention, weather-data providers and safety limits, billing terms, service providers, and your privacy rights. Earlier Umami opt-ins are reset so you see the new prompt; explicit opt-outs stay denied.
- **Privacy-first telemetry:** Replaces self-hosted Umami with a Cloudflare-hosted client that sends consent-free visit and daily-active counts and, only if you allow it, allowlisted feature events with the event name, an optional short detail, your country, and the app version. A one-time "Help improve GFC?" prompt offers equal Allow and No thanks choices, and you can change your choice any time from More > Usage data.
- **Pricing and What's new:** These pages now live on the marketing site. Old `/pricing` and `/updates` links in the app redirect there, and upgrading to Premium happens from your Account page.
- **Forecast workspaces:** Forecast routes, autosave, session restore, and cloud saves now belong to the active workspace, including a Custom workspace at `/forecast/custom` where custom layers and reusable products now live. Existing saved cycles, layers, and exports keep working. The Cloud Library organizes saved forecasts with workspace tabs and shareable links.
- **Forecast menu:** The header Forecast tab opens a workspace showcase with an icon, description, and focus chips for each workspace, marks the current one, previews upcoming workspaces, and keeps Discussion one click away.
- **Severe discussion workspace:** Edit the severe forecast map and discussion together with a Map, Discussion, and Review / Export switcher. Discussion opens full width or in a resizable side panel, the choice is remembered, and narrow panels switch between Edit and Preview. Existing `/discussion` links open here with their query parameters and hash preserved.
- **Open beta:** `beta.gfcweather.com` is open to everyone. Sign in with your existing account and your current plan applies. Old beta sign-in and invite links redirect to the home page.
- **Verification:** Archived dates are graded against SPC-filtered storm reports only, with an unavailable message when the filtered archive cannot be used.
- **Monitor NWS alerts:** After a refresh fails, the Monitor shows when the displayed alert polygons were last fetched and keeps the retry action clear.
- **Map basemaps:** Forecast, verification, and monitor maps use OpenStreetMap instead of CARTO tiles; saved Carto styles select OpenStreetMap.
- **Auto-TSTM:** Automatic thunderstorm guidance is temporarily off while the SPC HREF source is retired. The forecast page explains the planned replacement.
- **Contact:** GFC has one contact address, contact@gfcweather.com, shown in the menu and in the Terms of Service and Privacy Policy.

#### Fixed

- **Outlook editing:** Dragging a polygon's vertices until it collapses no longer triggers an auto-trim error, and categorical generation failures are now reported so they can be traced and fixed.
- **Mesoscale:**
  - Composite reflectivity leaves areas below 5 dBZ transparent instead of painting the map with the lowest legend color.
  - The map shows model layers at the default zoom on the standard basemap instead of a blank map.
  - The map, area tools, and Areas and Discussion tabs stay usable with a retry action and model switcher when model data is loading or unavailable.
  - The area toolbar no longer overlaps the Data toggle on phones.
- **Discussions:** Keep the selected map day when the Discussion URL changes inside a multi-day grouping. Treat non-string imported content as empty, and insert H1/H2/H3 headings at the start of the current line instead of splitting text at the cursor.
- **Verification:** Show zero misses when no reports are available instead of a 100% miss rate. Reject empty or malformed report dates before requesting SPC reports, and clear loaded reports (and ignore in-flight requests) when a different forecast is loaded. Restoring a saved grade snapshot makes storm report evidence visible again, and corrupted snapshots show a notice instead of crashing.
- **Monitor alerts:**
  - Keep a selected alert popup open while animation frames advance.
  - Keep playback following new snapshots after the 12-frame window fills.
  - Show background refresh failures while keeping the last frames visible, and avoid overlapping refreshes.
  - Preserve partial and cleared radar-site values and apply the active map theme once state boundaries load.
- **Forecast geometry and editing:**
  - Reject malformed geometry before map snapping and keep the last valid shape when derivation fails.
  - Limit vertex changes to the selected outlook and record multi-vertex edits as one undo step.
  - Recover auto-categorical generation after worker failures or timeouts without retrying unchanged failed geometry.
  - Apply total severe-event thresholds, preserve significant-outlook state, and keep significant-threat markers from breaking probability category lookup.
  - Use a probability's nearest lower mapped CIG category when a valid CIG combination has no explicit rule.
  - Validate copied forecast files before import and keep generated downloads available long enough to save.
- **Tabbed forecast toolbar:** Section labels, day controls, layer chips, and custom draw panels no longer overlap around 1024px wide.
- **Maps and layers:** Restore saved reference-layer settings, keep the selected basemap after hosted settings sync, remove the broken Carto dark basemap, and prevent late loads from replacing a newer map choice. Preserve significant-threat colors in KMZ exports and apply the map theme to state outlines.
- **Cloud and accounts:**
  - Enforce ownership when overwriting saved cycles, cap saved history, and reject empty cycle ids and dates with a 400 instead of a 500.
  - Allow up to twelve reusable categories per hosted custom product and surface save failures in the editor.
  - Retry final cleanup when account deletion finds the identity already removed, while reporting incomplete billing or data cleanup as a failure.
  - Repair existing beta entitlement records and preserve subscription data when an invite is claimed.
- **Beta site:** Google Sign-In, Stripe checkout and portal returns, and opted-in analytics now work on `beta.gfcweather.com`.
- **App stability:**
  - Pages reload once automatically instead of staying stuck loading when the cached app references outdated files, including when a stale chunk request returns HTML.
  - Allow closing the population estimate dialog while it calculates, and keep the Documentation drawer's tab and scroll position when the layout updates.
  - Keep keyboard focus inside open dialogs.
  - Ignore invalid autosave timestamps, apply alert banner start and expiry times after validating them, and fall back to defaults for invalid Auto-TSTM timeout settings.

#### Security

- **Account and request security:** Require sign-in for product analytics, validate billing redirects, hide internal billing errors, enforce the production content security policy, and keep sensitive error details out of Sentry breadcrumbs.
- **Dependency advisories:** Patched versions of minimatch, glob, the gRPC library used by Firebase, browserslist, fast-uri, qs, uuid, OpenTelemetry core, and body-parser (CVE-2026-111181) replace vulnerable ones in the app and hosted server.

#### Dependencies

- **App libraries:** React and React DOM 19.3, Firebase 13.3, Sentry React 11.12, Redux Toolkit 2.14, Vite 8.3, Lucide icons 1.72, React Router 8.5, OpenLayers 10.11, Radix UI primitives, and related build and test tools.
- **Server libraries:** Sentry Node 11.12, Firebase Admin 14.5, Stripe 23.1, Express 5.3, and express-rate-limit 8.7.
<!-- dependabot-automation -->

## v1.7.7

### Fixed

- **Beta entitlements:** Restore reliable premium access for beta users on the stable 1.7 line.

## v1.7.6

### Fixed

- **Basemap availability:** Disable the broken Carto dark basemap in production.

## v1.7.5

### Fixed

- **Auto-categorical recovery:** Recover from failed worker runs without losing the last valid outlook geometry.
- **Malformed geometry:** Prevent invalid outlook shapes from crashing map rendering and snapping.
- **Custom product handoff:** Handle unavailable iOS session storage without losing the pending handoff.

## v1.7.2

### Fixed

- **Hosted custom products:** Restore the server capability at startup so authorized product saves work on the stable 1.7 line.

## v1.7.1

### Fixed

- **Auto-TSTM production runtime:** Run the production worker with its verified Python runtime and fail deployment if the required capability is unavailable.

## v1.7.0

### Added

- **Forecast Grade:** Add the verification workspace with scoring, report-quality checks, share cards, trends, premium snapshots, and NOAA DAT damage-point evidence.
- **Custom products:** Add local and hosted forecast products with styling, import/export, snapshots, and owner-scoped storage.
- **Forecast workflows:** Add reusable templates, saved workflow metadata, scoped discussion drafts, package review, and completion flows.
- **Auto-TSTM:** Add cached HREF guidance with preview, apply, and cancel controls.
- **Reference products:** Add built-in Excessive Rainfall Outlook and Tropical AOI layers, plus an opt-in SPC mesoscale discussion layer.
- **Account controls:** Add recent-authentication account deletion with subscription cleanup and hosted-data removal.
- **Forecast controls:** Add per-outlook opacity and day-by-day forecast workflow support.

### Changed

- **Forecast and verification:** Rework workflow data, event capture, severity intent, spatial scoring, and false-alarm reporting.
- **Analytics and privacy:** Replace legacy analytics with privacy-gated Umami and reduce collected tracking data.
- **Server platform:** Move the analytics service to Express 5 and Stripe Node 22, with shared capability checks.
- **Pricing:** Use one free/premium copy contract across Pricing, Account, and Cloud Library.

### Fixed

- **Forecast reliability:** Repair legacy map data, exports, map teardown, keyboard shortcuts, and browser reconnect behavior.
- **Editor performance:** Lazy-load feature routes and move expensive categorical geometry work into a cancellable worker.
- **Import safety:** Validate file size, structure, strings, arrays, and coordinates before changing forecast state.
- **Geometry editing:** Preserve valid outlooks when categorical geometry derivation fails or times out.
- **Monitoring:** Stabilize alert, radar, satellite, storm-report, and source metadata handling.
- **Hosted data and billing:** Harden authorization, entitlement updates, webhook replay handling, account deletion races, and public status responses.
- **Verification reports:** Use live SPC feeds during publication windows so current-day and previous-day grading works.
- **Accessibility and layout:** Improve keyboard handling, dialog focus, labels, page headings, and mobile controls.
- **Session restore:** Prevent duplicate restores and notifications, and keep saved work scoped to the active account.

### Security

- **Authorization and release safety:** Tighten Firestore and capability boundaries, validate release configuration, and verify production sourcemap uploads before deleting local artifacts.

### Dependencies

- **App and server:** Update Firebase, OpenLayers, Turf, React tooling, Stripe, Express rate limiting, and related build and test dependencies.

### Stable 1.6.x hotfixes

<!-- Production hotfix entries only. Do not put next-major work in this lane. -->

#### Fixed

- **GFC-WEB-P Sentry noise:** Filter no-stack `AbortError` DOMException promise-rejection noise from the Firebase SDK's IndexedDB heartbeat storage before it reaches Sentry, even when breadcrumbs are present, while preserving actionable exceptions.

## v1.6.6

### Dependencies
<!-- dependabot-automation -->

- **uuid:** ^14.0.0 → ^14.0.1

### Security
- **Dependency vulnerability remediation:** Upgraded `protobufjs` to 7.6.4 across the browser and analytics server dependency graphs, `js-yaml` to 4.2.0 in test tooling, and `ws` to 8.21.0 in jsdom tooling to resolve Dependabot denial-of-service and schema-name collision advisories.
## v1.6.4

### Fixed
- **OpenLayers map stability (GFC-WEB-5, GFC-WEB-9, GFC-WEB-C):** Completed the Monitor map popup fix by rendering NWS alert overlays imperatively instead of portaling React into OpenLayers-moved DOM nodes. Hardened map teardown order and marked map shells `notranslate` so Chrome auto-translate is less likely to trigger `removeChild` errors on forecast, verification, and monitor maps.
- **Build dependency security (Dependabot #128 and #129):** Replaced the transitive `esbuild` 0.27.x installation with an explicit patched `esbuild` 0.28.1 development dependency and added a `pnpm.overrides` guard to prevent the vulnerable resolution from returning.

## v1.6.1

### Dependencies
- **qs:** ^6.14.2 → ^6.15.2 (override; `server` and root)

### Fixed
- **GFC-WEB-B (Auth Persistence):** Explicitly set `browserLocalPersistence` for Firebase Auth to prevent session drops.
- **GFC-WEB-A (Firestore Sync):** Aggressive background network disconnection now waits for pending writes and uses a serialized transition pattern to prevent race conditions.
- **qs DoS in `stringify` (Dependabot #125):** Bumped `qs` to `^6.15.2` in root and analytics server to resolve the array-format DoS vulnerability.

## v1.6

### Dependencies
<!-- dependabot-automation -->

- **express-rate-limit:** ^8.5.1 → ^8.5.2 (`server`)
- **express:** ^4.21.2 → ^5.2.1 (`server`)
- **stripe:** ^22.1.1 → ^22.2.0 (`server`)
- **@types/node:** ^25.5.0 → ^25.9.1
- **@types/react-dom:** 18.2.18 → 19.2.3
- **immer:** ^11.1.4 → ^11.1.8
- **react-redux:** ^9.2.0 → ^9.3.0
- **react-router-dom:** ^7.15.1 → ^7.16.0
- **rollup:** >=4.60.4 → >=4.61.0
- **@babel/core:** ^7.29.0 → ^7.29.7
- **@babel/preset-env:** ^7.29.2 → ^7.29.7
- **@babel/preset-react:** ^7.28.5 → ^7.29.7
- **@babel/preset-typescript:** ^7.28.5 → ^7.29.7
- **ts-jest:** ^29.4.9 → ^29.4.11
- **vite:** ^8.0.14 → ^8.0.16
- **@sentry/react:** ^10.53.1 → ^10.56.0
- **@types/react:** 19.2.15 → 19.2.16
- **firebase:** ^12.12.0 → ^12.14.0
- **lucide-react:** ^1.16.0 → ^1.17.0
- **react:** ^19.2.6 → ^19.2.7
- **react-dom:** ^19.2.6 → ^19.2.7
- **web-vitals:** ^5.2.0 → ^5.3.0
- **@sentry/node:** ^10.53.1 → ^10.56.0 (`server`)

### Added
- **Monitor (`/monitor`):** Live weather workspace with radar and satellite WMS layers (site and composite modes, opacity, animation speed), read-only overlay of the active forecast cycle / saved local cycles / premium cloud library outlooks, NWS watches-warnings-advisories layer, and storm reports with hazard filters plus optional outlook-type matching. Redux `monitorSlice`, `MonitorControls` / `MonitorMap`, premium settings sync via `usePremiumMonitorSettingsSync`, and navbar route with shortcut.
- **Monitor — NWS alerts & storm reports:** `useMonitorNwsAlerts` and `useMonitorStormReports` integrations, panel toggles, and map rendering for alert polygons and report markers.
- **Monitor — outlook on map:** `buildMonitorOutlookOptions`, cloud outlook fetch hook, and OpenLayers outlook layer styling aligned with forecast outlook types.
- **What's New page:** Public `/updates` route with v1.6 copy in `src/content/updates/v1.6.ts` and screenshot directory `public/updates/v1.6/` (hero promo image and section screenshots as assets are added).
- **What's New navigation:** Navbar Resources overflow menu links to `/updates` so the release page is discoverable without typing the URL.
- **What's New images:** Release screenshots open in a full-size lightbox when clicked so promo and section images remain readable on narrow layouts.

### Changed
- **Release automation:** Post-merge beta bump after `main` releases no longer resets an in-progress beta line when `main` is still on an older stable (e.g. `1.5.3` infra merge while beta stays on `1.6.0-beta.N`). New `X.Y.0-beta.1` only after a real promotion of that line.
- **Alert banner tests:** Repair corrupted `AlertBanner.test.tsx` from release sync (syntax error and broken dismissible test).
- **Analytics server:** Land Express 5 and Stripe Node 22 on beta (`server/analytics.js` / `configureApp`) and shared smoke-test app wiring for CodeQL rate-limit coverage on `/collect`.
- **Alert banner:** Optional `linkUrl` / `linkLabel`, `startsAt` / `expiresAt` scheduling, and `id` on `public/alert-banner.json`; client normalizes config in `alertBannerConfig.ts`. See `docs/alert-banner.md`.


### Fixed
- **Monitor radar/satellite after theme change:** Keep the OpenLayers map mounted when toggling light/dark mode (update basemap tiles only) and re-apply WMS layers on theme changes so satellite and radar imagery no longer disappear or show “Latest time unavailable” until a full page refresh.
- **GFC-WEB-8 (beta routes after `/updates` split):** `BetaAccessGuard` forwards `AppLayout` outlet context so home, forecast, and other guarded routes can destructure `addToast` again.
- **Signed-in home (light mode):** Primary gradient “Resume Forecast” buttons use white text instead of `#067aff` on the concept home layout (`.home-concept-top-primary`, `.home-concept-action-primary`).
- **Analytics server tests:** Share `configureApp` with production so `/collect` stays rate-limited in server smoke tests (fixes CodeQL `js/missing-rate-limiting` on `beta`).
- **Analytics server (beta):** Restored a broken partial merge in `server/analytics.js` so the hosted collector starts again before Express 5 / Stripe 22 land.
- **Stripe subscription webhooks:** Read `current_period_end` from subscription items for Stripe API 2025-03-31+ (stripe-node v22) with fallback for older payloads.
- **Map layer transparency:** Restored `transparencyScale` on forecast map fill/stroke opacity after the main sync dropped the multiplier (fixes CI on `beta`).
- **OpenLayers popups:** Avoid `removeChild` NotFoundError when React popup nodes are moved during map teardown.
- **Forecast keyboard shortcuts (GFC-WEB-3):** Ignore `keydown` events where the browser omits `KeyboardEvent.key` (Sentry on `/forecast`) instead of throwing when normalizing the key for shortcuts. Centralized the guard in `keyboardShortcutKey` and applied it to forecast, navbar, and day-selector shortcuts.
- **Safari overnight IndexedDB disconnects:** Switched hosted Firestore to an in-memory local cache so Safari/macOS sleep no longer hits WebKit’s “Connection to Indexed Database server lost” error from Firestore’s default IndexedDB persistence. Pauses Firestore network sync while the tab is hidden and resumes it on wake to reduce failures on long-lived forecast editor tabs.
- **GFC-WEB-6 (auto-save/export crash):** Added runtime guards in `mapToArray` and `arrayToMap` so `serializeForecast`/`deserializeForecast` return fallback values instead of crashing when `OutlookData` Map fields are plain objects at runtime.
- **GFC-WEB-7 (auto-categorical crash):** Coerce legacy plain-object probability maps to `Map` before auto-categorical iteration so `/forecast` no longer throws `forEach is not a function` when loading old saved cycles from localStorage.
## v1.5.3

### Changed
- **Privacy policy v1.2.0:** Added a clear disclosure for hosted error monitoring (Sentry): what is collected, what is not (no session replay, no default IP/cookie payloads, forecast contents not sent in breadcrumbs), and separate production vs beta environments.
- **In-app privacy modal:** Bumped to v1.2.0 with the same Sentry disclosure; users who accepted an older policy version will be prompted to accept again on next visit.
- **Hosted error monitoring (Sentry):** Production and beta now use the same privacy-safe SDK settings — `sendDefaultPii: false`, session replay disabled, browser SDK routed through `/api/sentry-tunnel`, and server tunnel validation against the web project DSN (`SENTRY_BROWSER_DSN`).
- **Analytics server:** Node Sentry init uses `sendDefaultPii: false`; deploy workflows set `SENTRY_BROWSER_DSN` from the web DSN secret so the tunnel accepts browser envelopes in the recommended two-project setup.
- **Version:** Bumped package version to `1.5.3`.

### Fixed
- **Sentry tunnel security:** Removed client-controlled ingest URLs and query-string forwarding; malformed envelope bodies return 400 instead of 500.

## v1.5.2

### Fixed
- Fixed the primary button on the signed-out Home Page being incorrectly white/blank
- Fixed an issue where you couldn't export an outlook as an image

## v1.5.1

### Fixed
- Fixed an issue where maps wouldn't render on Chromebooks
- Updated package version to v1.5.1
- Removed old beta selector from account screen

## v1.5.0

### Dependencies
<!-- dependabot-automation -->

### Changed
- **PR governance labels:** Content labels are diff-applied (no strip/re-add churn); `ci:*` labels aggregate all check runs on the PR head and only change when the overall state changes.
- **Post-merge beta version:** `computeBetaVersionAfterMainRelease` preserves in-progress beta prereleases when `main` is on an older stable line; bump script accepts pre-merge beta version and restores `package.json` after `main` merge; skips duplicate beta GitHub releases when unchanged.
- **Timed production rollout:** `deploy/production-release.json` drives stage-vs-live deploys; staged builds land under `releases/<version>/` until `rolloutAt`, then VPS cron runs `promote-release.sh`. Staging preview at `staging-gfc.weatherboysuper.com` (beta access gate). See `docs/hosted-rollout.md`.
- **Dependabot grouping:** Root and `server/` npm version updates are combined into one multi-ecosystem Dependabot PR targeting `beta` instead of one PR per package; `target-branch` is set on the `npm-beta` group (required by Dependabot when using multi-ecosystem groups).
- **Post-merge `release/*` → main:** Automation now merges `main` into `beta` after every `release/*` merge (same as `feature/release-*`), not only when `package.json` changes — prevents beta from drifting behind main.
- **Porting vs post-merge:** PR porting no longer opens `port/* → beta` when post-merge automation already syncs `main` into `beta` (beta promotion, `release/*`, and `feature/release-*` merges). CI fails redundant `port/* → beta` PRs so duplicate port work cannot merge.
- **GitHub Releases on every version bump:** Post-merge automation now publishes a release whenever `package.json` changes — stable tags on `main` (promotion, hotfix, release branch, bootstrap backfill) and prerelease tags on `beta` after each `-beta.N` integration merge.
- **Release automation:** Beta → main stays a normal PR; merge triggers stable versioning on `main`, GitHub Releases from CHANGELOG (including hotfixes), and beta prerelease bumps. CI enforces branch routing (preferred `feature/*`/`fix/*` → beta; only `hotfix/*` blocked on beta), changelog checks, and automated PR labels. Workflow definitions ship on `main` so GitHub can run them for repository pull requests.
- **Post-merge bootstrap:** `feature/release-*` → `main` syncs automation to `beta`, backfills the stable GitHub Release for `main`, starts the next `-beta.N` line, and publishes the first prerelease; manual `workflow_dispatch` recovery when bootstrap was missed.
- **Dependabot:** Version update PRs for root and `server/` npm ecosystems target `beta` (not `main`). **Dependabot changelog** workflow maintains `### Dependencies` under `[Unreleased]`; CI validates those bullets instead of skipping changelog checks.

## v1.5.2

### Fixed
- Fixed the primary button on the signed-out Home Page being incorrectly white/blank
- Fixed an issue where you couldn't export an outlook as an image

## v1.5.1

### Fixed
- Fixed an issue where maps wouldn't render on Chromebooks
- Updated package version to v1.5.1
- Removed old beta selector from account screen

## v1.5.0

### Changed
- **Forecast Page nitpicks:** Fixed UI alignment on the forecast Draw tab (spacing for sections/menus and Current Selection breathing room), ensured the tab bar touches its bottom tray properly, expanded the Cycle Date fields horizontally on the Days tab, improved Ghost Layers labels placement, eliminated duplicated basemap dropdowns favoring the toolbar, standardized tools buttons on the right side to match the new Integrated Toolbar format, and gave map control buttons neutral hover colors.
- **Home forecast workspace:** Refined the current cycle card with clearer header hierarchy, stronger status/date chips, and more balanced day and utility action tiles to reduce the cramped feel in the landing page layout.
- **Discussion editor:** Neutralized colored toolbar button backgrounds in light mode for the DIY editor toolbar and leveled/centered the DIY/Guided tabs to fix alignment issues (files: src/pages/DiscussionPage.css, src/pages/DiscussionPage.tsx, src/components/DiscussionEditor/DIYDiscussionEditor.tsx).
- **Verification header:** Compacted the verification header to reduce vertical space usage and increase map/controls visible area (file: src/components/VerificationMode/VerificationMode.css).
- **Developer:** Documented local beta dev workflow and the local beta bypass option in README.md to allow running beta features locally without hosted Firebase credentials.
- **Version bump:** Updated version to `1.5.0-beta.1` for the upcoming `v1.5.0` beta release.

### Fixed
- **Dependency/security cleanup:** Updated the Firebase/OpenLayers dependency tree and server admin stack to address the reported Dependabot vulnerabilities in protobufjs, lodash, protocol-buffers-schema, and `@tootallnate/once`.
- **Lucide brand icons:** Replaced Lucide brand icon usage with inline SVGs so the UI no longer depends on Lucide's removed brand set.
- **Unused dependency cleanup:** Removed stale geoman/react-leaflet dependencies and corresponding export-only selectors that no longer matched the codebase.
- **Map export guard:** Blocked image export on OpenLayers maps and surfaced a clear warning instead of attempting the old Leaflet export path.

## [1.4.0] - 2026-04-03

### Added
- **Hosted accounts and entitlements:** Added Firebase-backed account profiles, hosted sign-in, premium entitlements, and account management flows for the `v1.4.0` hosted release.
- **Cloud forecast library:** Added hosted cloud save/load support, a dedicated cloud library page, toolbar cloud actions, and read-only handling for expired premium users.
- **User metrics and admin dashboard:** Added progress-style account metrics, aggregate admin metrics, and a hidden admin dashboard for hosted beta operations.
- **Closed beta access flow:** Added beta-only access gating, invite onboarding, beta account activation, and deployment-specific beta access checks.

### Changed
- **Cloud hosted forecasts:** Moved cloud forecast storage out of `userSettings` into a dedicated `cloudCycles` collection so forecast payloads have a long-term home separate from profile preferences.
- **Pricing and account experience:** Refined the hosted pricing, account, billing, and cloud surfaces to match the newer card/surface design language used across the app.
- **Forecast toolbar styling:** Rebalanced the forecast utility toolbar layout and brought the cloud save/cloud library buttons back into the same visual system as the rest of the tool buttons, including dark-mode compliant color treatments.
- **Map layer rendering:** Promoted the elevated vector/reference-layer basemap treatment into the released map stack and standardized released outlook fill rendering around the new layer model.
- **Beta deployment flow:** Updated the beta and production deployment workflows to support hosted env configuration, separate beta/prod webhook secrets, and a dedicated beta backend process.
- **Privacy disclosures:** Updated the privacy policy and in-app privacy modal to reflect hosted sync, billing metadata, beta metrics, and operational logging behavior.

### Fixed
- **Billing route throttling:** Added explicit rate limiting to the Stripe billing checkout, portal, and webhook endpoints so authorization-bearing billing routes are consistently protected.
- **Cloud library UX:** Rebuilt the cloud library page and save dialog into clearer operational surfaces and corrected toolbar integration issues around cloud actions.
- **Beta backend loading:** Fixed server env loading for deployed hosted backends so colocated server `.env` files are respected on VPS deployments.
- **Closed beta activation:** Fixed beta access routing and deployment wiring so invite claims, billing config, and other hosted `/api/*` routes can reach the beta backend correctly.
- **Toolbar color consistency:** Corrected recent cloud-toolbar light/dark mode regressions so the hosted cloud actions follow the same custom toolbar color standards as the rest of the forecast tools.
- **Day 3 Total Severe colors:** Corrected the Day 3 `5%` Total Severe color back to the intended brown styling instead of the incorrect green treatment.

## [1.3.0] - 2026-03-24

### Added
- **Ghost overlays:** New overlay type that shows previous outlooks as semi-transparent ghosts on the map for comparison. Toggle visibility in the toolbar, with ghost overlays defaulting to off.
- **Verification storm report windows:** Added support for loading both today's and yesterday's storm reports in the Verification panel.
- **Alert banner system:** Added configurable alert banner with info/warning/error types and dismissible behavior.

### Fixed
- **Per-day undo/redo:** Undo and redo history now persists correctly when switching between forecast days.

## [1.2.0] - 2026-03-15

### Added
- **Forecast undo/redo:** Added undo and redo controls to the forecast page toolbar, along with standard keyboard shortcuts (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Y`, and `Ctrl/Cmd+Shift+Z`) for reversible drawing edits.

### Fixed
- **Porting automation:** Updated the internal PR porting workflow so it cherry-picks only the original merged PR commits and cleans up temporary `port/*` branches after their PRs close, which keeps branch synchronization cleaner and avoids noisy port PRs.
## [1.1.0] - 2026-03-07

### Fixed
- **Discussion auto-save:** Discussion editor changes now auto-save after a short debounce by syncing local editor state back to Redux, which ensures the existing global auto-save-to-localStorage flow captures discussion updates even without clicking Save.
- **Verification storm reports:** Prevented same-day NOAA storm report fetch attempts (which often return 404 before archive publication) by detecting local "today" and showing an informational message instead of a fetch error. Also added a distinct info-state message style for "no reports found" and same-day availability notices.
- **Export (dark mode):** Fixed issue where map exports could render as a blank (black) image in dark mode. Root cause was an OpenLayers canvas being tainted by tile images requested without CORS. The fix sets `crossOrigin: 'anonymous'` on OpenLayers `OSM`/`XYZ` sources, ensures cloned images request CORS during export, and waits for the OpenLayers `rendercomplete` / tile load before capturing with `html2canvas`. Verified on branch `fix/blank-dark-mode-export`.
- **Export warnings:** Added a console warning and an on-screen export banner (for live exports) when map tiles/images fail to load before capture, so users and developers can tell when the issue is network-related rather than a bug. Verified during manual export tests.
- **Layer ordering (forecast + verification maps):** Added top overlay layers so state outlines and map labels/city names render above outlook polygons, improving readability when polygons cover dense areas.
- **Polygon snapping:** Added OpenLayers Snap interactions for both probabilistic and categorical sources so drawing and editing can snap to existing vertices/segments (disabled only in delete mode).

## [1.0.0] - 2026-03-01

### Added
- **Focus trap in modals:** Tab/Shift+Tab cycles focus within CycleHistoryModal and CopyFromPreviousModal; first focusable element auto-focused on open.
- **In-app documentation:** 4-tab help panel (Overview, How to Use, Outlook Types, Categorical Conversion) accessible via the Help (?) button in the Navbar.

### Changed
- All `window.alert()` calls replaced with toast notifications app-wide (8 calls across 3 components).
- `FileReader.onerror` handlers added to file import flows for proper error feedback.
- `OutlookPanel` component removed (dead code — superseded by `IntegratedToolbar` + `OutlookSelectorPanel`).
- Version bumped to stable 1.0.0.

## [0.11.0-beta] - 2026-02-25

### Added
- **Cycle Management:**
  - Save named forecast cycles with optional labels (e.g., "Morning", "00Z").
  - Cycle history browser — view, load, or delete any saved cycle.
  - Copy features between cycles or days (e.g., yesterday's Day 2 → today's Day 1).
  - Cycle history persists to localStorage (`gfc-cycle-history`) and hydrates on app load.
- **Discussion Editor:**
  - Two-tab system: Edit and Preview modes.
  - DIY mode: plain text editor with formatting toolbar.
  - Guided mode: question-based builder walking through synopsis, threats, and confidence.
  - Export discussion as `.txt` in GFC style (no aviation jargon, no official terminators).
- **Map Migration:**
  - Migrated from Leaflet/Geoman to OpenLayers for map rendering and drawing.
  - Map tile source swaps between Standard/Light/Satellite/Terrain/Dark styles.
  - Dark mode auto-switches the base layer to CartoDB Dark.
- **Export Package:**
  - ZIP download containing forecast JSON + discussion text + map image.
  - Export loading feedback on the image export button.
- **Verification:**
  - Isolated `verificationSlice` prevents cross-contamination when verifying old cycles while editing.
  - Statistics fix: storm reports counted only at the highest containing risk level (no double-counting).
  - Visual hit/miss overlay for tornado, wind, and hail reports.

### Changed
- App branding: `<title>` and manifest updated to "Graphical Forecast Creator" / "GFC".
- `OutlookDaySelector` completely rewritten with CSS variables — was hardcoded dark regardless of theme.
- Duplicate localStorage hydration on startup removed; `ForecastPage.tsx` is the sole authority.
- All debug `console.log` / `console.error` removed from production code across 14+ files.
- Full dark mode coverage for all UI panels (VerificationMode, VerificationPanel, DrawingTools, ExportModal, OverlayControls, Toast, Documentation, OutlookDaySelector).

## [0.10.0-alpha] - 2026-01-30

### Added
- **Snapshot Export:**
  - Export current map view to PNG via `html2canvas`.
- **Map Styles:**
  - Map style selector in toolbar: Standard (OSM), Light, Dark, Satellite (Esri), Terrain (OpenTopoMap).
- **Re-implemented Map Overlays:**
  - Migrated state/county/CWA overlays to OpenLayers GeoJSON layers.

## [0.9.0-alpha] - 2026-01-30

### Added
- **Forecast Discussion Editor:**
  - Dedicated discussion editor accessible from the toolbar.

## [0.8.0-alpha] - 2026-01-30

### Added
- **Verification Tools:**
  - "Storm Report Upload" — import NOAA storm report CSV archive by date.
  - Plot tornado (red triangles), wind (blue squares), and hail (green circles) reports over the outlook.
  - Visual hit/miss check against drawn risk areas.

## [0.7.0-alpha] - 2026-01-30

### Added
- **Categorical Logic:**
  - Risk category selector: TSTM, MRGL, SLGT, ENH, MDT, HIGH.
  - Dynamic polygon colors and labels per category.
  - Auto-categorical logic: categorical risk derived from tornado/wind/hail probabilistic outlooks.

## [0.6.0-alpha] - 2026-01-30

### Added
- **Map Overlays:**
  - State borders overlay (GeoJSON).
  - County/CWA boundaries overlay (GeoJSON).
  - Toggle controls for overlay visibility.

## [0.5.0-alpha] - 2026-01-30

### Added
- **Forecast Cycle Workflow:**
  - Day 3 outlook support (totalSevere + categorical).
  - Day 4–8 outlook support (probabilistic only — 15%, 30%).
  - Day navigation: switch between Day 1–8 active outlook sets.
  - Schema supports importing older-day data into newer-day format (e.g., Day 4 → Day 3 style).
  - `Import JSON` functionality — re-upload a saved file to populate map with editable polygons.
  - Version migration handling for schema changes between releases.

## [0.4.0-alpha] - 2026-01-30

### Added

- **Load System:**
  - Implemented importing forecasts from JSON files (`.json`).
  - Added "Load Forecast" button to the toolbar.
  - Implemented automatic session restoration (auto-load) from LocalStorage on startup.
- **Map Styles:**
  - Added support for multiple base map layers.
  - Included styles: Standard (OSM), Light (Carto), Dark (Carto), Satellite (Esri), and Terrain (OpenTopoMap).
  - Added layer control to switch between styles.
- **Persistence:**
  - Added `useAutoSave` hook to automatically save work to LocalStorage every 5 seconds.
- **Save System:**
  - Defined JSON schema for GFC outlook data (`GFCForecastSaveData`).
  - Implemented `exportForecastToJson` utility to download forecasts.
  - Added schema validation (`validateForecastData`) to ensure data integrity.
- **Auto-save:**
  - Integrated auto-save logic (initially part of v0.4.0 scope, refined in v0.5.0).

### Changed

- Refactored `DrawingTools` to handle file input for loading.
- Updated `App.tsx` to manage save/load workflows using new utility functions.
- Renamed "Save Forecast" action to perform a file export (JSON).

## [0.3.0-alpha] - 2026-01-30

### Added

- **New Outlook Format:**
  - Implemented support for the updated convective outlook format (effective March 2026).
  - Added "Hatching" as a separate property/layer per probability type (Tornado, Wind, Hail).
  - Added CIG levels (CIG1, CIG2, CIG3) with specific hatching patterns.
  - Updated color mappings and categorical conversion logic (`useAutoCategorical`) to use geometric intersection with `@turf/turf`.
- **UI Updates:**
  - Updated `OutlookPanel` to support CIG selection.
  - Updated `Legend` to display mixed probability and hatching keys.
  - Removed legacy "Significant" toggle in favor of specific probability/hatching selection.

### Fixed

- Fixed bug where hatching patterns would replace fill colors (implemented as separate layers/ordering).
- Fixed categorical conversion logic to correctly account for hatching overlays.
- Fixed `SLGT%` label issue in tooltips.

## [0.2.0-alpha]

### Changed

- Switched mapping library to `@geoman-io/leaflet-geoman-free` for better drawing controls.
- Enabled polygon editing, cutting, and removal.

## [0.1.0-alpha]

### Added

- Initial project setup with React, TypeScript, and Redux Toolkit.
- Basic Leaflet map integration.
- Basic layer toggling.
