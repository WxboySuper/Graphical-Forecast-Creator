# Changelog
<!-- markdownlint-disable -->

All notable changes to GFC are recorded here. Entries focus on changes users can notice; internal refactors and maintenance-only work are left out.

## [Unreleased]

### Next major / beta

#### Fixed

- **Production redeploy:** Carries the no-version-bump production redeploy into the next major line.
- **Account page:** Carries the 3.0 billing card and empty-account notice fixes into the next major line.

#### Added

<!-- Continue next-major work here after this stable line is cut. -->

### Stable v2.x hotfixes

#### Changed

- **Terms of Service:** Version 4 names GFC's operator. You'll be asked to accept the updated Terms.

#### Fixed

- **Discussion drafts across view changes:** Unpublished discussion text kept as a draft after switching scopes or leaving the Discussion view now survives closing or reloading the app.
- **Cycle History confirmations:** The Confirm and Cancel buttons in Cycle History delete and load prompts are now clickable with a mouse or touch instead of sitting under the dimming overlay.
- **First forecast date:** A first visit to the Severe workspace now uses today's date for the cycle instead of Jan 1, so forecasts saved that day appear under the right date.
- **Signed-in cycle history:** Saving or deleting forecasts while signed in is no longer overwritten on reload by history imported from before signing in, and deleted forecasts stay deleted.
- **Quick-exit autosave:** Forecast edits made just before closing or reloading are now saved and restored when you reopen the editor.
- **Discussion text on exit:** Discussion text typed just before closing or reloading is now saved and restored when you reopen the editor.
- **Firestore sleep recovery:** Returning to a visible tab only resumes Firestore after GFC paused its network, preventing duplicate write streams during sign-in and settings saves.
- **Sentry stack traces:** Production and beta deploys now stamp debug IDs into the JavaScript files that Workers serve and upload matching source maps after post-build steps, so error reports for release `graphical-forecast-creator@2.x` symbolicate correctly again.
- **Outlook land-mask trim:** Dropping degenerate sliver rings after land-mask clip no longer fails coastal outlook edits with invalid polygon errors.
- **Usage statistics:** Count the first outlook shape in each cycle, JPEG map exports, and Mesoscale workspace opens when optional statistics are enabled.
- **Monitor alerts:** Monitor again loads active weather alerts instead of failing the refresh.
- **Monitor alert refresh:** Replacing the loading status after a refresh no longer crashes if browser translation has wrapped its text.
- **Mesoscale session:** Opening the Mesoscale page restores the saved areas and discussion and keeps saving edits on this device.

<!-- Production fixes for the stable v2.x line go here. -->

### Stable v3.x hotfixes

#### Fixed

- **Account billing card:** The billing status shows active instead of an internal verification code, the included-Premium note is in plain words, and the free trial offer has its own clear panel that you can collapse. Premium that was granted to an account is now marked as included instead of looking like a paid plan.
- **Empty account notice:** The notice for an account with no earlier data is now a quiet information note you can close, not a red error box.
- **Production redeploy:** Maintainers can redeploy the current stable release with a small fix, without a new version number.

<!-- Production fixes for the stable v3.x line go here. -->

## v3.0.0

#### Fixed

- **Year in Forecasting:** The public recap no longer says three forecasts are needed before your own recap opens.

#### Added

- **Premium trial:** A one-month trial requires a verified email and is available once per account and verified email; existing Premium subscribers can start it on their current subscription without a new card, reminder emails arrive at 7 days, 3 days, and after a pause, in-app reminders show before it ends and after it pauses, and without a card Premium pauses at the end until one is added, with a button or link to add one and resume.
- **Privacy Policy Version 6:** The public policy now covers Clerk sign-in, Cloudflare account storage and cloud saves, migration-snapshot retention, and deletion details, and Clerk sign-in builds ask users who accepted Version 5 to accept Version 6.
- **Year in Forecasting:** Your personal recap adds slides for your forecast calendar, busiest month, outlook days covered, longest streak, recorded hazard centres, grade distribution and trend, and all-time GFC activity, includes cloud-saved forecasts alongside on-device history, notes when local history, cloud history, or all-time totals cannot be read, and the SHIFT wordmark uses a narrower I with wider spacing.
- **Cloud Library and Account grid fixes:** A temporary cloud list error now clears once the list loads again while save and delete errors stay visible, and the Account page forecast activity grid supports arrow-key movement between days and weeks plus Home and End to jump to the first or last day, showing each focused day's date and forecast count.
- **Desktop Beta:** A desktop app is available as a beta, on the beta channel only. It is not part of the stable v3 release.
- **Winter workspace:** Winter forecasting is available in the production app.
- **Premium free trial:** Signed-in accounts can try Premium free for one month, with no card required to start.
- **Auto-TSTM is back:** Draft general thunderstorm areas for Day 1 and Day 2 from the SPC REFS calibrated thunder guidance, then edit them like your own.
- **Easy download links:** gfcweather.com/download lists the desktop beta downloads, and /download/windows, /download/macos and /download/linux start the newest installer. /downloads opens the download page too.
- **Clerk+D1 Worker monitoring:** The beta Worker now reports API latency and status metrics to Sentry and captures selected Worker and billing failures for the cutover monitoring gates.
- **Desktop beta downloads:** Download the newest available Windows, Linux, and unsigned macOS installer from gfcweather.com/download. The page also has install steps for each system, how to update and uninstall, and a short FAQ. The links update from GitHub releases automatically.
- **Desktop usage stats:** The optional Help improve GFC statistics now say whether an event came from the desktop app (Windows, Linux, or macOS) or the web, and count each desktop app launch. Errors reported from the desktop app carry the same platform tag.

- **Map image export:** The unofficial forecast notice and attribution now stay at the bottom of exported images instead of landing across the middle.
- **Home in the desktop app:** Choosing Home now opens the home page. The app still starts in the forecast workspace.
- **Desktop save dialogs:** Save windows in the desktop app are titled "Save As" instead of a long internal address.
- **Map and Verification layout:** The map legend no longer covers the zoom buttons, and the Verification page background reaches the bottom of the window.
- **Desktop maps:** OpenStreetMap map backgrounds, including the one on Monitor, load in the desktop app again instead of showing "403 Access blocked".
- **Tools bar at 1280px:** "Estimate population" stays on the same row as the other tools instead of wrapping alone.

- **Account dashboard:** The signed-in Account page now shows your name, plan, and account totals at the top, with preferences and billing side by side.
- **Account forecast activity:** The signed-in Account page shows a six-month activity grid with one square per day, darker for more forecasts that day. It counts the forecasts you still have saved on this device, plus your cloud saves for Premium accounts, and a forecast saved both ways counts once.
- **Saved history at sign-in switch:** Forecast history and drafts saved on this device now follow your account when the new sign-in gives it a new account ID.
- **Monitor map background:** The Monitor page map loads on the web again instead of staying blank.
- **Saved cycle dates:** History and Copy from Previous show the forecast's own date instead of the day before.
- **Winter Feedback button:** The beta Feedback button sits inside the Winter panels and no longer covers Save, JSON or the drawing controls.
- **Year in Forecasting wording:** Fixed "1 forecasts" and clarified the focus summary when there is not yet enough data.
- **Desktop for macOS:** A test build of the desktop app now runs on Apple Silicon and Intel Macs. It does not update itself yet.
- **Desktop unsaved work:** Closing the desktop app with unsaved changes now asks whether to stay or leave.
- **Desktop sign-in:** Beta desktop builds now let you finish Google sign-in in your default browser and return the session to the app.
- **Desktop updates:** Failed desktop updates now show a plain-language message instead of the raw HTTP error, with full details kept in the desktop log.
- **Winter layout choice:** Switch between sidebar and bottom-tab layouts, keep the choice on this device, and send an optional one-time preference through the existing feedback service.
- **Winter bottom-tab layout:** Added the full-width map workspace with Map, Discussion, and Timeline surfaces plus a bottom control dock for drawing, windows, layers, categories, and areas. On local and beta, open `/forecast/winter?winterLayout=bottom` to preview it; the sidebar stays the default.
- **Winter drawing and layers:** Winter now has a layer editor for renaming, deleting, and setting probabilistic probability values, an inches/centimeters amount-unit setting that updates category ranges and legend exports, open-ended category lower bounds, and a probability percent field on areas drawn on probabilistic layers. Both layouts share the same controls.
- **Winter time windows and timeline edits:** Edit or delete a time window or a timeline entry in both Winter layouts. Deleting a window with areas first says how many areas will go. Window and timeline edits now join Ctrl/Cmd+Z undo.
- **Winter undo shortcuts:** Ctrl/Cmd+Z undoes and Ctrl+Y or Ctrl/Cmd+Shift+Z redoes Winter drawing edits, as in Severe. The shortcuts leave text fields and the discussion editor alone.
- **Year in Forecasting:** Look back on your forecast year at `/year-in-forecasting`: yearly totals, monthly activity, where your focus moved, hazard mix, graded highlights, your forecaster type and share cards, built from the history saved on your device. Signed-out visitors, and accounts with no saved forecasting activity yet, see a 2026 recap of U.S. storm reports and GFC community totals through December 20. If optional usage statistics are on, GFC counts recap opens, last-scene reaches, guesses and skips, voice switches and card downloads.
- **Winter workspace (beta):** Winter forecasting opens on beta with a map-first sidebar layout. Name your own period or event time windows, add snow or ice layers with custom categories and thresholds, draw and edit areas with undo/redo, add linked storm timeline entries, write the inline discussion, and export JSON or PNG/SVG map images with a legend and an unofficial forecast notice. Autosaves on this device. Cloud save remains a local preview in this stage.
- **Premium upgrade survey:** Paying Premium users see a one-time in-app prompt asking why they upgraded and what would make Premium worth more. Answers go through the existing feedback service with a dedicated category so the team can filter them.
- **Beta privacy policy (Clerk+D1):** The beta app now shows Privacy Policy Version 5 when sign-in uses Clerk and Cloudflare D1. It describes Clerk sign-in, D1 cloud saves, and account deletion on the beta path. Production and the public privacy page stay on Version 4.
- **Mesoscale area styling:** Choose how each Mesoscale area looks. Pick the fill (none, hatch, or solid), its color and strength, and the outline color, width, and style (solid, dashed, dotted, or dash-dot) from colorblind-friendly swatches or any custom color. The legend and area list follow your choices, and **Reset to hazard default** returns an area to the color its hazard gives it. Areas you do not change look exactly as before.
- **Beta Clerk and D1 migration:** Add a beta-only Clerk sign-in and Cloudflare D1 API path, with verified-email Firestore account migration and a retained R2 snapshot source. Firebase remains the beta release default until the migration is explicitly selected; production is unchanged.
- **Auto-TSTM on beta:** The forecast editor Tools tab now offers Auto-TSTM on beta, previewing cached SPC REFS thunderstorm guidance for Day 1 or Day 2 before you apply it. Production is unchanged.

#### Changed

- **Compact forecast Tools bar:** The Tools tab on desktop now fits without sideways scrolling, Auto-TSTM being switched off shows as a small status chip, and the Feedback button moved into the toolbar header so it no longer covers Undo.
- **Winter opens to the map:** The intro popup is gone. The sample storm is still available under Save / JSON.
- **Auto-TSTM late notice (temporary):** 00Z and 12Z guidance is now marked late 3 hours 45 minutes after the model run, so the status page no longer reports a delay before the run normally posts.
- **Marketing homepage:** gfcweather.com now describes GFC as the place to make forecasts for every skill level, sends plain HTTP visits to HTTPS, and loads the decorative MapLibre maps only after the page is ready, with smaller minified assets.
- **Service health checks:** Public checks now report when app assets fail, backend databases are unreachable, or Mesoscale and Auto-TSTM data are stale or invalid. Scheduled ingest jobs and the mesoscale scheduler also report their successful runs.
- **Beta sign-in layout:** Beta sign-in now pairs the heading and account details beside Clerk's card with a Sign in and Create account switch, stacking the form under the title on narrow screens.
- **Beta account carryover:** Beta sign-in explains saved work syncs across devices, existing accounts carry over by email, and prior email-password users create an account with the same email to set a new password.
- **Beta sign-in dark mode:** Clerk's card follows GFC light and dark colors so text, divider, footer, Continue button, and the selected switch option stay readable in dark mode.
- **Send feedback:** Send feedback is now available in the production app as well as the beta site.
- **Premium survey prompt:** The one-time Premium survey now introduces itself as a short optional question, explains in plain language how answers are used, and offers a clear Not now choice alongside Don't ask again.
- **Usage digest splits live and beta:** The daily usage digest headlines live visitors, active users, features and pages, and adds a short beta section, so beta traffic no longer inflates the live numbers. Days before this change still mix both.

- **Feedback and active counts while signed in:** Sending feedback and the active-user count work with your Clerk sign-in again. They were returning an error for Clerk sign-ins.
#### Fixed

- **Production keeps the v2 tools:** Mesoscale and Custom workspaces, derived mesoscale parameters, paint bucket, KMZ export, population estimate and coastline trim stay on in v3, and Mesoscale area styling joins them.
- **Map dragging and scroll zoom:** Every map can be dragged with a mouse or finger and zoomed with the scroll wheel again, without first giving the map keyboard focus.
- **Winter undo keeps typed times:** Undo and redo of a window or timeline time now restore the exact text you typed, not the normalized time. A change that only rewords a time (same time, new text) now counts as one undo step.

- Winter window start and end fields in the desktop sidebar now have enough width to show full date and time values.

- **Account plan while loading:** The billing card on the Account page shows a "Loading plan" placeholder while your Premium status loads, instead of a Free plan badge, $0, and Upgrade buttons. Premium accounts no longer look like they lost Premium during that moment.
- **Verification report date for Day 2 and Day 3:** Forecast Grade now sets a Day 2 or Day 3 outlook's report date to the day it forecasts, one or two days after the cycle date. It used to default to the Day 1 date, so those outlooks were graded against the wrong day's reports.
- **Custom outlook auto-trim:** Drawn and edited custom layer polygons now use the enabled automatic land-mask trim.
- **Custom outlook trim preview:** Preview now shows the land-mask trim for custom layer polygons.
- **Border and coastal trim on custom layers:** Trim now removes or shortens custom outlook layer polygons outside the land mask, like the standard outlooks. Undo and redo restore them. A day with only custom polygons no longer says there is nothing to trim.
- **Winter map panning:** The Winter map pans and zooms past the Great Lakes area like the Severe map, and the box tool works wherever the map is. The map opens on the continental US, or on your areas when the forecast already has some.
- **Polygon dragging after a tier switch:** Polygons and vertices from another outlook tier or custom category can be dragged again after you switch tiers or categories, instead of the map panning when you grab them.
- **Account totals:** "Total forecasts made" and "Total cycles made" on the Account page now include cloud saves for Premium accounts, so they no longer show 0 for an account whose forecasts are only in the cloud. Each forecast saved both ways counts once, and deleting a cloud save does not lower the totals once the account has seen it.
- **AI development disclosure on home:** The AI Development Disclosure is back on the default home page. It sits as a quiet line at the bottom, under the contact line, for signed-out and signed-in visitors. Its problem-reporting line offers the feedback form first, then the GFC Support Discord and GitHub Issues.
- **Population estimate:** The app now allows requests to the WorldPop API, so affected population estimates can load.
- **Cloud Library Load button:** The Load button on each cloud card now shows white text on its blue in light mode instead of dark text that was hard to read. Its hover state and the Account page's "Open Cloud Library" button also keep white text readable in both themes.

- **Winter sidebar notices:** The sidebar layout's Winter notices now point to the Time windows and Layers sections of its Forecast tab, instead of tabs that only the bottom layout has.
- **Winter on phones:** On phones, the "Which Winter layout do you prefer?" question now floats above the bottom panels, so it no longer hides the map drawing tools or the Save, Export and layer controls.
- **Grade report date:** Forecast Grade now uses the package's cycle date as the report date. A package made in the evening no longer defaults to the next day, which had blocked grading.
- **No second subscription:** If your Premium subscription is still open (including past due or paused), starting a new upgrade now says you already have a subscription and points you to Manage Subscription, instead of opening a second checkout. Accounts whose subscription has ended can still subscribe.
- **Desktop error reports:** The desktop beta now sends error reports to Sentry, the same way the website does.
- **Desktop update channel:** Beta desktop builds stay on the Beta update channel. The Update channel choice is hidden in the ··· menu on beta builds, so a beta build can no longer move down to the old 2.x app.
- **Save to Cloud for Premium:** If you clicked Save to Cloud before your Premium plan finished loading, the save dialog no longer keeps saying you need to subscribe once your plan is active.
- The account page "Cloud saves" total now counts the saves you actually have instead of showing 0.
- **Billing checkout availability:** The hosted Worker now only advertises checkout when a public return origin is configured, so checkout is no longer offered when it cannot return the user to the app.
- **Severe map exports:** CIG1, CIG2, and CIG3 hatch swatches now render in images exported from Review.
- **Desktop map exports:** The export notice now says the download started instead of claiming it was saved before the Save As dialog finishes.
- **Severe drawing toolbar:** The bottom drawing controls now fit without horizontal scrolling at 1300px-wide windows.
- **Saved cloud cycles:** Opening a saved cloud cycle without making edits no longer triggers an automatic re-save, so its updated date stays unchanged.
- **Mesoscale status page:** Late mesoscale model data now shows as degraded on the status page instead of as downtime.
- **Desktop Google sign-in:** The desktop app no longer loads Google One Tap on account screens, preventing a Google sign-in error during desktop sign-in.
- **Desktop permissions:** The desktop app now refuses browser permission requests it does not use, such as location, notifications, camera and microphone. Clipboard writes and fullscreen are still allowed on the app's own pages.
- **Desktop app window:** The beta desktop app no longer has a plain title bar or menu bar. The navigation bar is the title bar, extra items moved to its ··· menu, sign-in is a compact panel, the window remembers its size and place, and Ctrl+O or dropping a forecast file opens import.
- **Desktop first launch:** The window buttons on the terms and privacy screens are now dark, not a white box.
- **Desktop blank window:** If the desktop app's page stops or fails to load, a dialog now offers Reload or Quit instead of leaving an empty window.
- **Beta account loading:** If your account never finishes loading, the page now says so and offers Try again. Desktop adds Reset sign-in (in the ··· menu), which keeps your forecasts, and records sign-in errors in its log.
- **Alert banner on phones:** A site alert banner no longer pushes the forecast toolbar off short phone screens.
- **Desktop beta sign-in:** The app no longer gets stuck loading after signing in. A rejected sign-in now stops retrying and offers Sign in again.
- **Cross-tab autosave conflicts:** Debounced autosave now serializes its check and write across tabs so two tabs saving simultaneously can no longer silently overwrite each other.
- **Premium survey account switch:** A late submission from a previously signed-in account no longer closes the survey for the account now signed in.
- **Premium survey cross-tab dismissal:** Dismissing or submitting the survey in another tab now closes the open survey dialog in this tab.
- **Feedback Discord threads:** Status updates and initial feedback delivery no longer overwrite or create duplicate Discord threads.
- **Winter probability threshold labels:** Switching Winter amount units now converts probability threshold labels written as a number plus an amount unit so legend labels match the selected unit, while other text and layer names stay unchanged.
- **PWA install icons:** Installing GFC now shows the GFC cloud mark, matching the site favicon, instead of the default React logo.
- **Package grade label:** In forecast verification, a Good-quality package with no grade now reads "No package grade" instead of "Package grade withheld," which remains for Limited or Blocked data.
- **Auto-categorical worker recovery:** After consecutive worker failures exhaust the restart limit, automatic categorical derivation now recovers on a later edit once a 30-second cooldown passes, without requiring a page reload.
- **Import error messages:** Invalid JSON, GFC package, and KMZ imports now show plain-language errors while the raw parser error is logged to the console.
- **Winter workspace imports:** Importing a Winter forecast file into another workspace now explains that the file belongs to Winter and should be opened there.
- **Dark-mode Live Preview:** The Discussion Live Preview text block now uses the dark panel background instead of a lighter surface in dark mode.
- **Forecast Grade button in dark mode:** The "Grade forecast" button keeps its amber primary style in dark mode instead of turning dark slate.
- **Forecast Grade wording:** The package strip shows the current formula version, SPC report-feed errors read once, missing tornado magnitudes show a dash, "Reports evaluated" counts only evaluated products, and a package with no forecast days is rejected on import.
- **Beta static asset failures:** If the beta site's static assets fail to load, the site now answers with a short, uncached 503 error instead of a raw Cloudflare Worker error page.
- **Forecast Grade package load during a restore:** Loading a new package while a restored grade card is still loading no longer shows that card's DAT error or late storm reports against the new package.
- **Day switch in emergency mode:** Switching to Day 1 or 2 from a day that allows only other types now selects Categorical when every Day 1/2 hazard is hidden, instead of a hidden Tornado outlook.
- On narrow phones, Severe now shows all eight day buttons and the next-day arrow without clipping Days 4 and 8.
- **Forecast Grade Methodology link:** The Methodology link opens the methodology page again instead of the home page, and the page now describes the current gfc-ver-4 formula.
- **Canceled Premium plan end date:** Canceling Premium through the Stripe billing portal now marks the plan as canceled on the Account page and shows when Premium access ends.
- **Cross-tab autosave conflict:** Loading the other tab's saved forecast version no longer writes it back and triggers another conflict in the source tab, while edits made afterward still autosave normally.
- **Severe autosave conflict after returning to a tab:** The conflict notice now clears once the editor restores the other tab's saved version, so autosave resumes. It stays open when that restore is skipped, so this tab does not overwrite the other tab's save.
- **Failed app asset caching:** A failed app file request (such as a temporary server error) is no longer cached for a year, so a reload fetches the real file.
- **Legacy cloud copy deletion:** Deleting an older cloud copy now removes it from the Cloud Library list immediately instead of leaving it displayed after the delete succeeds.
- **Realtime deleted older copy:** A deleted older cloud copy that also had a hosted copy no longer briefly reappears in the Cloud Library list while the list refreshes.
- **Hidden legacy copy refusal:** When an older cloud copy cannot be deleted because hidden stored entries would also be removed, the error now explains that reason instead of blaming other listed copies.
- **Winter duplicate layer names:** Adding or renaming a Winter layer to a name another layer already uses (ignoring case and extra spaces) is now refused with a message, so the layer list and legend can always tell layers apart.
- **Invalid Severe imports:** Importing a Severe JSON file with invalid probabilities, shapes, coordinates or day dates now fails with a reason instead of reporting success.
- **Winter drawn shapes:** Winter now refuses a self-intersecting polygon (such as a bowtie) or an area too small to show on the map, and says why, instead of adding it silently.
- **Winter vertex edits:** Dragging a vertex of an existing Winter area now gets the same check. A drag that crosses the shape or shrinks it below a visible size is reverted with a message instead of being saved.
- **Deleting older cloud copies:** Cloud Library no longer says an older cloud copy was deleted when it was not. A lone older copy is now removed; otherwise you see why it cannot be deleted or renamed.
- **Legacy categorical outlook areas:** Opening a saved cycle or switching to a day with no probabilistic source now keeps its categorical areas instead of deleting them. They become ordinary areas you can edit or delete. Generated areas are still cleared when you delete the last polygon they came from.
- **Severe tabs no longer overwrite each other's autosave:** When another tab changes the saved Severe forecast, this tab pauses autosave and asks you to choose: load the other tab's version, or keep this tab's version.
- **Loading the other tab's Severe version:** Open discussion text now matches the loaded version, and the cloud cycle you had open is no longer overwritten by it.
- **Forecast Grade after a day change:** Changing the day, report date, or "use today" while a grade is still loading now discards that run, so the result always matches the day you selected. Press Grade again to grade the new day.
- **Forecast Grade map on phones:** The verification map now fills its pane on phones and narrow windows (640px wide and under) instead of showing a blank grey box.
- **Forecast Grade damage surveys:** NOAA DAT damage surveys are now matched to the same SPC report day (12Z to 12Z) as storm reports, for both "use today" and a chosen report date. Surveys filed between 00Z and 12Z are no longer counted for the wrong day, so grades that use DAT evidence can change.
- **Winter intro card on phones:** The empty-state intro card now scrolls within the map on short phone screens, so its lower buttons can be reached.
- **Severe drawing after a day switch:** Switching to Day 3 or Days 4-8 now resets an outlook type that day does not allow (for example Tornado), so a polygon drawn right after the switch is saved instead of silently dropped.
- **Significant polygon after a day switch:** A significant polygon drawn on Day 1 or 2 keeps its significance if you switch to another day while automatic land trimming is still running.
- **Monitor with malformed alert data:** A single bad NWS alert, such as an empty entry or an unsupported shape, is now skipped instead of blanking the whole Monitor page. The other alerts still draw.
- **Monitor alerts on a malformed NWS response:** A bad alert response no longer clears the alerts on the map. Monitor keeps the last alerts and shows the refresh-failed notice instead.
- **Severe categorical after deleting polygons:** Deleting the last probabilistic polygon for a day now clears the automatically generated categorical areas (MRGL, SLGT and the rest) instead of leaving them in the forecast.
- **Categorical generation error on another day:** A failed automatic categorical generation message now stays on the day it belongs to. Switching to a day with no probabilistic source, or a successful generation on another day, no longer dismisses it.
- **Copied categorical areas:** Copying categorical areas between Day 3 and Days 1-2 keeps them on the target day. Previously they were removed on the next edit because they looked like stale generated output.
- **Winter amount unit conversion:** Changing a Winter forecast between inches and centimeters now converts existing categorical snowfall and ice amounts so the physical values stay the same.
- **Probability range limits:** Probabilistic category Min and Max values outside 0–100% are rejected with an error message instead of being saved.
- **Inverted range blocking:** Categories with Min above Max are rejected with an error message and nothing is saved.
- **Draft compatibility:** Previously saved categories with out-of-range or inverted bounds still load unchanged, and editing one shows the validation message until corrected.
- **Monitor Playback label:** Playback now shows Play, disabled, instead of Pause when no radar, satellite, or alert layer is on, such as after switching the radar Off mid-playback. The Model card also matches the other sections in dark mode.
- **Winter time windows:** A period window is blocked with a message only when its typed times are unambiguously reversed: both ends carry a calendar date and the end is at most 60 days before the start (any other dated pair, such as 12/30 to 1/2 or Oct 15 to Apr 20, is allowed), or both ends name the same weekday and the end time is earlier than the start time. Other combinations, including different weekdays, a dated end with a weekday start, clock-only times, and word times, are allowed.
- **Premium-expired notice on beta:** After a Premium subscription ends on beta, Cloud Library now shows the expired-premium notice, and Winter treats an account as lapsed only after a subscription has existed, so an abandoned checkout no longer shows a lapsed Premium state.
- **Cloud Library after Premium ends:** Saved forecasts can now be deleted without an active Premium subscription. Saving and renaming still need Premium.
- **Toolbar and map toggle status cues:** Forecast toolbar outlook, probability, ghost layer, and base map buttons, map drawing and edit mode buttons, and Winter comparison window buttons now announce their pressed state to screen readers, and low-probability outlook buttons show a visible Low badge alongside screen-reader text instead of a color-only dot.
- **Accessible button, toast, and link contrast:** Updated shared light- and dark-mode color tokens for buttons and their solid hover states, toast notifications, footer links, header mode toggles, and muted labels so text maintains WCAG AA readability across both themes.
- **Error reporting while offline:** Failed page or stylesheet loads while your device is offline no longer create app error reports, while real errors and loading failures that reach GFC's server are still reported.
- **Keyboard focus indicators:** Interactive controls, form inputs, dropdown menus, and popovers now show a consistent, high-contrast keyboard focus ring across light mode, dark mode, and Forced Colors Mode.
- **Forecast Grade speed on active severe weather days:** Forecast Grade now computes the observed report footprint once per hazard product and uses bounding-box prefiltering and spatial indexing for report neighborhoods, so grading days with hundreds of storm reports finishes in around a second without freezing the browser while producing the same scores.
- **Keyboard-accessible maps:** The Forecast, Verification, Monitor, Mesoscale, and Winter maps can now be focused with Tab, panned with arrow keys, and zoomed with `+`/`-` keys with a visible focus outline and screen-reader instructions, and the Mesoscale and Winter maps now include Zoom In and Zoom Out buttons.
- **Guided discussion text areas:** Each guided discussion text area is now linked to its section heading and guiding prompt so screen readers announce both when you focus a field, and clicking a section heading moves focus into its text area.
- **Forecast Grade controls:** Product grade tabs now support arrow-key navigation and screen-reader tab-panel announcements, the trend filter uses a native dropdown menu, and score breakdown and report table rows can be toggled with keyboard buttons with labeled table headers.
- **Auto-TSTM status after publish:** The Better Stack status sync now runs soon after each successful Auto-TSTM publish instead of waiting for the next half-hour backup sync, so a fresh publish clears late guidance on the status page sooner. Cron and publish-triggered runs share a D1 lease so they cannot open duplicate reports. Late-data internal alerts now use Better Stack's documented incident fields, and sync errors carry a bounded, sanitized response body to make failures diagnosable.
- **Cloud Library notice:** Signed-in free users now see that saved cycles remain available to open while saving to the cloud requires Premium.
- **Missing app assets:** Requests for missing files under `/assets/` now return a 404 on beta as well as production instead of the app shell. A non-successful HTML error from the asset service is no longer replaced with a misleading 404, and the 404 keeps the site's security headers.
- **Winter bottom layout space:** The bottom control dock now sizes to its content instead of reserving a tall empty strip, so the map keeps the room on the Draw tab and on phones.
- **Beta saved-data manifest check:** Beta sign-in now checks the migration manifest before importing saved data. A snapshot whose manifest is missing or incomplete, or that is not listed for the sign-in email hash, is rejected with nothing imported.
- **Auto-categorical worker loop:** If the background worker that derives the categorical outlook failed to start, the app kept recreating it and refetching its script, which could send hundreds of thousands of requests from one browser. It now retries a few times and then stays stopped, keeping the previous categorical outlook.
- **Error reporting:** A harmless browser console error from Google's sign-in helper is no longer reported as an app crash, so error reports stay focused on problems that affect the forecast workspace.
- **Premium survey dialog on narrow screens:** The survey footer buttons no longer overflow the dialog edge on very narrow windows or at high zoom; they wrap inside the dialog instead.
- **Beta billing after a Stripe webhook:** Once a billing webhook updates premium access on the beta backend, your next sign-in keeps that result instead of checking Stripe again.
- **Beta billing after account deletion:** Paid Checkouts completed after account deletion are now refunded automatically, while subscriptions created during a deletion race are canceled immediately and failed refunds remain retryable.
- **Auto-TSTM thunder-free days:** When SPC forecasts no thunderstorms for Day 1 or Day 2, Auto-TSTM now publishes an empty outlook for that day instead of keeping the previous day's thunderstorm polygons. Runs with missing source data still leave the last good guidance in place.
- **Auto-TSTM Day 1 timing:** Before noon UTC, Day 1 guidance now covers the rest of the current convective day ending at 12Z instead of mostly duplicating Day 2, so early-morning guidance no longer drops the hours before noon.
- **Auto-TSTM late-data status:** When cached Auto-TSTM guidance is only late (Day 1 past its REFS cycle deadline or Day 2 past its 25-hour ingest window), the beta health check stays green for monitors while the status page can show degraded instead of a full outage. Day 1 lateness follows REFS cycle write times with a 45-minute grace after the usual publish.
- **Severe workspace layout at 1440x900:** Matched the navigation bar height to the 64px header offset to remove the 1px page vertical scrollbar, and tightened the Severe bottom toolbar Draw and Layers spacing so controls fit without horizontal scrolling at 1440x900.
- **Forecast history retention:** GFC keeps about 13 months of grade history and a small on-device record of each saved forecast, so a full year of forecasting is still available for the year-end report. The grade list still shows your latest 25 grades, and Cycle History still shows your latest 50 saved forecasts.
- **Beta invoice billing events:** Paid and failed invoice events now update premium status on the beta backend, and a late paid invoice for a deleted account is refunded instead of kept.
- **Beta billing events for unknown customers:** Billing events that arrive before an account is set up are now held for retry instead of being dropped, so premium access is not lost when the account appears later.
- **Severe map Pan mode help text:** Removed the repeated `Pan mode: drag map to move, scroll to zoom.` prefix from the map toolbar help box so the Pan mode instructions appear once.
- **Beta saved-data import:** Beta sign-in now checks the email and account ID stored inside a saved-data snapshot against your sign-in before importing it. A snapshot filed under the wrong email no longer loads into another person's account, and nothing is imported when the details do not match.
- **Beta sign-in with a changed email:** If no saved beta data matches your sign-in email, the account page now says so instead of starting silently empty. Your data under the old email stays saved. Sign in with that verified email address or contact support to get it moved over.
- **Loading after an update:** If GFC is updated while your tab is open, Forecast Grade and the Monitor mesoscale panel and legend now refresh the page once instead of showing an error.
- **Population estimate:** Invalid outlook geometry now shows an error instead of crashing while forecast polygons are combined.
- **Premium promo codes on beta checkout:** Checkout now has a promotion code field on the new sign-in backend, so codes such as YEAR25 can be applied.
- **Verification tabs and days:** Verification's Load Data and Analysis switcher now works as tabs for screen readers and arrow keys, the outlook type buttons announce which one is selected, and the selected forecast day stays highlighted and is announced after you pick it.
- **Toast keyboard focus:** Keyboard focus returns to its previous control when a focused notification is removed to make room for a new one instead of being lost.
- **Forecast days navigation:** Screen readers now announce Previous day, Next day, Cycle date, and which day is selected and has forecast data.
- **Toast notifications:** Every notification now has a dismiss button and error toasts are announced immediately to assistive technology.
- **Discussion editor and error messages:** Formatting controls are now labeled with visible focus, and save and verification errors are announced while informational messages remain polite.
- **Documentation drawer focus:** Opening the Documentation drawer moves keyboard focus inside it, keeps Tab inside while open, hides background content from screen readers, and returns focus to the previous control on close.
- **Dialog focus return:** Cycle history keeps keyboard focus inside the dialog and returns focus to its opener on close, while Documentation, feedback, legal, and usage dialogs opened from More actions return focus to More actions.
- **Skip to main content link:** Pressing Tab now reveals a Skip to main content link that moves keyboard and screen-reader focus past the navigation to the main content.
- **Page titles and focus reset:** Each page now shows its own browser tab title, such as Severe Forecast or Verification, and focus moves to the main content when switching pages.
- **Accessible loading indicators:** Gated pages and the Forecast Grade dashboard now show and announce a loading message instead of a blank pane while content loads.
- **Keyboard focus on buttons:** Buttons now show a visible focus outline when navigated to with a keyboard.
- **Realtime cloud list keeps older copies:** The live Cloud Library list keeps older cloud copies visible once a hosted cycle exists, matching the list you get on load.
- **Cloud Library free access labels:** Signed-in free accounts see Mode "Read-only" (matching the expired-Premium state) instead of "Locked", and the note now says cloud saves need Premium.
- **Discussion Valid To before Valid From:** The Discussion editor now shows a message under Valid To when it is not after Valid From, and Save and autosave are blocked until the range is corrected.
- **First-visit forecast dates:** Severe forecasts created on a first visit now store the real date and time in each day's issue, valid, created and last-modified fields instead of 2026-01-01, and drawing a polygon updates the day's last-modified time.
- **Migrated cloud cycle limit:** Cloud cycles moved over from the old account count toward the per-workspace limit for new saves. An account above the limit keeps and can still rename, edit and delete every cycle, but cannot save a new one in that workspace until it is below the limit.

#### Dependencies

- **App libraries:** Updated Clerk backend to 3.41.0 and Clerk React to 6.22.4 for sign-in, Redux Toolkit to 2.17.0 and React Redux to 9.3.3 for app state, Sentry React to 11.29.0 for error reporting, Immer to 11.2.26, Lucide icons to 1.96.0, and map styling to 13.12.0, with no forecast workflow changes.
- **Build and marketing tooling:** Updated MapLibre GL to 6.23.1 for the marketing homepage maps and Marked to 18.4.4 for marketing markdown, along with Vite, Babel, Sentry build plugins, and lint tooling, with no change to forecast editing or display.
- **Server error reporting:** Updated the server's @sentry/node SDK from 11.28.0 to 11.29.0 to keep hosted error monitoring current with no forecast workflow changes.
- **Server libraries:** Updated Sentry Node to 11.28.0, Firebase Admin to 14.7.0, and Stripe to 23.4.0 to keep hosted error monitoring, account data access, and premium checkout reliable with no forecast workflow changes.
- **App libraries:** Updated Clerk (3.40.0 backend, 6.22.3 React) for sign-in, Radix UI dialogs, menus, popovers, tabs, and tooltips, Sentry React 11.28.0 for error reporting, Firebase 13.5.1 for account data, Immer 11.2.15, Lucide 1.94.0 icons, React Router 8.5.5 for navigation, and related build and font tooling with no forecast workflow changes.
- **Server libraries:** Updated Sentry Node to 11.27.0, express-rate-limit to 8.7.6, Firebase Admin to 14.6.0, and Stripe to 23.3.0 to keep hosted error monitoring, abuse protection, account data access, and premium checkout reliable with no forecast workflow changes.
- **App libraries:** Updated Clerk backend to 3.36.0 and Clerk React to 6.20.1, Redux Toolkit to 2.16.0, Sentry React to 11.23.0, Turf to 7.5.1, Immer to 11.2.14, Lucide icons to 1.87.0, map styling to 13.10.0, and Tailwind merging to 3.7.3 with related build and test tools while keeping forecast, discussion, monitor, and verification behavior unchanged.
- **Server error reporting:** Updated the server Sentry SDK from 11.19.0 to 11.23.0 to keep hosted error monitoring reliable with no forecast workflow changes.
- **Security advisories:** Updated cross-spawn to 7.1.2 to fix a command injection issue on Windows when spawning batch files, and glob to 14.0.7 on the server to fix a missing brace-expansion limit in ignore patterns, with no change to forecast behavior.
- **Server error reporting:** Updated the server Sentry SDK from 11.16.0 to 11.19.0 to keep hosted error monitoring reliable with no forecast workflow changes.
- **App libraries:** Updated Clerk backend to 3.33.1 and Clerk React to 6.19.7, Sentry React to 11.19.0, Immer to 11.2.13, Lucide icons to 1.82.0, and React Router to 8.5.3 with related build and test tools while keeping existing forecast, discussion, monitor, and verification behavior unchanged.
- **App libraries:** Updated Firebase to 13.4, Clerk backend to 3.31 and Clerk React to 6.19, Redux Toolkit to 2.15, Sentry React to 11.16, Lucide icons to 1.77, React Router to 8.5.2, and related build and test tools while keeping existing forecast, discussion, monitor, and verification behavior unchanged.
- **Server dependencies:** Updated server error reporting, request rate limiting, and premium billing libraries to keep monitoring, abuse protection, and checkout reliable.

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
