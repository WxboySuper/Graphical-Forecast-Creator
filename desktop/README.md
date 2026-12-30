# GFC desktop

Electron shell around the web app. It is not part of the web build and has its own `package.json`, lockfile and version series (see `docs/agents/release-ops.md`).

## How it works

- `src/main.cjs` serves the built web app from `web/` on disk but under the app's real origin (`https://app.gfcweather.com`, or the beta origin recorded in `build-info.json`). It intercepts only that origin's page and asset requests (SPA fallback to `index.html`). `/api/*`, `/__/*` and every other host go to the network, so Firebase and Clerk sign-in, cookies and Stripe return URLs behave as on the website.
- Sign-in popups open as child windows, and the main window may follow redirect sign-in. Both are limited to `accounts.google.com`, `appleid.apple.com`, our own domains, and the Firebase auth domain and Clerk frontend host recorded at build time. Child windows cannot open more windows or leave those hosts. The user agent drops the Electron tokens because Google refuses sign-in from embedded apps that show them. Other links open in the system browser. The window has no Node access.
- Clerk builds (beta, and v3 production) finish Google sign-in in the default browser. `src/browser-sign-in.cjs` stops any navigation, popup or child window that reaches `accounts.google.com`, starts a loopback server on `127.0.0.1` with a random port and a 32-byte state, and opens `/desktop-sign-in?port=…&state=…` in the browser. The web app returns a one-minute ticket to `http://127.0.0.1:<port>/callback`. The server accepts one matching GET, closes after success, cancel, failure or five minutes, and a new attempt replaces the old one. The main window then loads `/desktop-sign-in/complete#ticket=…`, which removes the ticket from the URL at once. A small dialog offers Cancel, which reloads the sign-in page. The 2.x production build keeps Firebase's in-app sign-in.
- `src/updater.cjs` uses `electron-updater` with a generic feed per channel: GitHub release `desktop-channel-stable` or `desktop-channel-beta`. The channel is stored in the user data folder and switched from the ··· menu's Update channel. Prerelease builds (versions with a `-`, such as `3.0.0-beta.83`) always use `beta`, ignore a saved `stable`, and hide the choice in the ··· menu (`channelForBuild` in `src/shared.cjs`).
- `src/window-state.cjs` remembers the window size, position and maximized state, and ignores saved positions on displays that are gone.
- Permission requests are refused unless they are clipboard writes or fullscreen from the app's own origin (`isAllowedPermission` in `src/shared.cjs`). Camera, microphone, location, notifications and the rest are refused for every page, sign-in pages included.
- `src/shared.cjs` holds the pure logic (feed URLs, safe file lookup, channel settings, permissions) covered by `test/`.
- When the page process exits unexpectedly or the main page fails to load (aborted loads excepted), `src/main.cjs` shows a Reload or Quit dialog so the window is not left blank. The decisions are pure functions in `src/desktop-shell.cjs`.

## Known limits

- On 2.x production, Google sign-in is the least certain path: Google can still refuse embedded sign-in. On Clerk builds it runs in the browser (see above). Email and password do not depend on it. Tracked on #2166.
- Update errors show one plain sentence. The full error, including any HTTP response, goes to `desktop.log` (Help > Open log folder); `src/update-errors.cjs` maps it.
- The app keeps the web code it was built with until an update installs, so a hosted API change that breaks older clients would also break an installed app.
- Builds are unsigned.

## Run locally

```bash
# from the repo root, build the web app first
pnpm install && pnpm run build
cd desktop
pnpm install
node scripts/prepare-web.mjs ../build beta local-dev 3.0.0 https://app.gfcweather.com
pnpm start
```

For a Clerk+D1 production build, the last two `prepare-web` arguments are the auth hosts and the backend, `"<Clerk frontend host>" clerk-d1`. Without `clerk-d1` the shell treats the build as Firebase.

Installers: `pnpm run dist:win` or `pnpm run dist:linux` (Linux builds need Linux). Output goes to `desktop/dist/`. Updates only run in installed builds.

### MSIX / appx test build (Windows)

`pnpm run dist:appx` builds only the appx target, into `desktop/dist/`. The `appx:` block in `electron-builder.yml` holds **placeholder** identity values (`REPLACE-…`). Replace them with the product identity and publisher from Partner Center before any Store submission. The exe, AppImage and dmg builds do not read that block.
- Store version numbers come from the app version (`3.0.0-beta.87` becomes `3.0.87.0`). When passing `-c.extraMetadata.version`, set `GFC_APPX_VERSION` to the same value.
- Real identity values go on the command line (`-c.appx.identityName=…`, `-c.appx.publisher=…`, `-c.appx.publisherDisplayName=…`), not in the repository.
- Each beta release builds the package and attaches it to its `v<version>` release, using the `MSIX_IDENTITY_NAME`, `MSIX_PUBLISHER` and `MSIX_PUBLISHER_DISPLAY_NAME` secrets.

- The build is unsigned. Install it locally with Developer Mode on, by registering the unpacked package (not by double-clicking the `.appx`): unzip the `.appx` into a folder, then `Add-AppxPackage -Register "<folder>\AppxManifest.xml"`. The exe is named `GraphicalForecastCreator.exe` in the appx only, because makeappx stores spaces in file names as `%20`, which breaks the manifest's executable path. The exe builds keep their name.
- Store packages (`process.windowsStore`) never check for or install updates themselves, and the More menu hides Check for updates and Update channel. Windows updates the package.
- **Data is shared with the `.exe` install.** In a loose-layout local registration, the packaged app wrote its profile (Preferences, cookies, caches, `desktop.log`) to `%APPDATA%\Graphical Forecast Creator`, the same folder the NSIS install uses. Do not expect a separate data folder from this test build. Store installs were not tested. See the results on #2519.
