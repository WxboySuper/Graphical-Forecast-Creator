# GFC desktop

Electron shell around the web app. It is not part of the web build and has its own `package.json`, lockfile and version series (see `docs/agents/release-ops.md`).

## How it works

- `src/main.cjs` serves the built web app from `web/` on disk but under the app's real origin (`https://app.gfcweather.com`, or the beta origin recorded in `build-info.json`). It intercepts only that origin's page and asset requests (SPA fallback to `index.html`). `/api/*`, `/__/*` and every other host go to the network, so Firebase and Clerk sign-in, cookies and Stripe return URLs behave as on the website.
- Sign-in popups open as child windows, and the main window may follow redirect sign-in. Both are limited to `accounts.google.com`, `appleid.apple.com`, our own domains, and the Firebase auth domain and Clerk frontend host recorded at build time. Child windows cannot open more windows or leave those hosts. The user agent drops the Electron tokens because Google refuses sign-in from embedded apps that show them. Other links open in the system browser. The window has no Node access.
- `src/updater.cjs` uses `electron-updater` with a generic feed per channel: GitHub release `desktop-channel-stable` or `desktop-channel-beta`. The channel is stored in the user data folder and switched from Help > Update channel.
- `src/window-state.cjs` remembers the window size, position and maximized state, and ignores saved positions on displays that are gone.
- `src/shared.cjs` holds the pure logic (feed URLs, safe file lookup, channel settings) covered by `test/`.

## Known limits

- Google sign-in is the least certain path: Google can still refuse embedded sign-in. Email and password do not depend on it. Tracked on #2166.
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

Installers: `pnpm run dist:win` or `pnpm run dist:linux` (Linux builds need Linux). Output goes to `desktop/dist/`. Updates only run in installed builds.
