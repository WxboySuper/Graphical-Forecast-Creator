# GFC desktop

Electron shell around the web app. It is not part of the web build and has its own `package.json`, lockfile and version series (see `docs/agents/release-ops.md`).

## How it works

- `src/main.cjs` registers a `gfc://app/` protocol that serves the built web app from `web/` (SPA fallback to `index.html`). Calls to `/api/*` are forwarded to `https://app.gfcweather.com` (override with `GFC_API_ORIGIN`), so the web app's relative URLs work unchanged.
- External links open in the system browser. The window has no Node access.
- `src/updater.cjs` uses `electron-updater` with a generic feed per channel: GitHub release `desktop-channel-stable` or `desktop-channel-beta`. The channel is stored in the user data folder and switched from Help > Update channel.
- `src/shared.cjs` holds the pure logic (feed URLs, safe file lookup, channel settings) covered by `test/`.

## Known limits

- Sign-in does not work yet: Firebase popups cannot run from a custom scheme. Local forecasting works. Tracked on #2166.
- Builds are unsigned.

## Run locally

```bash
# from the repo root, build the web app first
pnpm install && pnpm run build
cd desktop
pnpm install
node scripts/prepare-web.mjs ../build beta local-dev
pnpm start
```

Installers: `pnpm run dist:win` or `pnpm run dist:linux` (Linux builds need Linux). Output goes to `desktop/dist/`. Updates only run in installed builds.
