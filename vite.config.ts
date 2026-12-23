/**
 * Defines the Vite development and production build configuration for GFC.
 * This file owns bundler plugins, aliases, environment loading, and build-time policy; application runtime behavior belongs to src/.
 */
import path from 'path';
import fs from 'fs';
import { createLogger, defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { sentryVitePlugin } from '@sentry/vite-plugin';
import { resolveBuildTarget } from './src/config/buildTarget';
import { isClerkD1BuildSelected } from './src/config/productionAuthBackend';
import { sentryWorkerSourceMapDebugIdsPlugin } from './scripts/lib/sentry-worker-source-map-debug-ids.mjs';

/** Vendor chunk families matched by package substrings, in priority order. */
const VENDOR_CHUNK_RULES: Array<{ family: string; markers: string[] }> = [
  { family: 'openlayers', markers: ['node_modules/ol/', 'node_modules/ol-mapbox-style/'] },
  { family: 'turf', markers: ['node_modules/@turf/'] },
  { family: 'firebase', markers: ['node_modules/firebase/', 'node_modules/@firebase/'] },
  { family: 'react', markers: ['node_modules/react/', 'node_modules/react-dom/'] },
  { family: 'redux', markers: ['node_modules/@reduxjs/', 'node_modules/redux/'] },
];

/** Maps an import module id to a named vendor chunk family, or undefined to leave it in the default chunk. */
const vendorChunkFor = (id: string): string | undefined =>
  VENDOR_CHUNK_RULES.find(({ markers }) => markers.some((marker) => id.includes(marker)))?.family;
/** Builds a Vite logger that drops the log entries `shouldDrop` matches and forwards everything else unchanged. */
const createQuietProxyLogger = (shouldDrop: (msg: unknown) => boolean) => {
  const logger = createLogger();
  const forwardError = logger.error;
  logger.error = (msg, options) => {
    if (!shouldDrop(msg)) forwardError(msg, options);
  };
  return logger;
};

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const buildTarget = resolveBuildTarget(env.VITE_BUILD_TARGET);
  // Beta, and production only when the release workflow sets VITE_PRODUCTION_AUTH_BACKEND=clerk-d1, bundle Clerk+D1.
  const clerkD1BuildSelected = isClerkD1BuildSelected(buildTarget, env.VITE_PRODUCTION_AUTH_BACKEND);
  if (clerkD1BuildSelected && !env.VITE_CLERK_PUBLISHABLE_KEY?.trim()) {
    throw new Error('VITE_CLERK_PUBLISHABLE_KEY is required for Clerk+D1 builds.');
  }
  const base = env.PUBLIC_URL || '/';
  const pkgPath = path.resolve(__dirname, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
  const releaseName = `graphical-forecast-creator@${pkg.version}`;
  const uploadSourceMaps = Boolean(
    env.SENTRY_AUTH_TOKEN && env.SENTRY_ORG && env.SENTRY_PROJECT
  );
  // Preflight builds may emit hidden maps for the exact artifact without receiving
  // Sentry credentials; upload remains controlled only by the credentials above.
  const emitSourceMaps = uploadSourceMaps || env.VITE_SENTRY_SOURCEMAPS === 'true';
  /** Stamp build and Worker maps whenever emitted; credentials are supplied only for post-approval upload. */
  const createSentryPlugins = () =>
    emitSourceMaps
      ? [
          sentryVitePlugin({
            org: uploadSourceMaps ? env.SENTRY_ORG : undefined,
            project: uploadSourceMaps ? env.SENTRY_PROJECT : undefined,
            authToken: uploadSourceMaps ? env.SENTRY_AUTH_TOKEN : undefined,
            release: { name: releaseName, create: false, finalize: false, setCommits: false },
            telemetry: false,
            // Inject and stamp debug IDs into emitted artifacts during the build.
            // Upload happens in scripts/publish-sentry-sourcemaps.mjs after any
            // post-build steps so Workers deploy the same bytes Sentry receives.
            sourcemaps: {
              assets: ['**/*.js', '**/*.map'],
              upload: false,
            },
          }),
        ]
      : [];

  // E2E runs have no API server on 3006, so Vite's proxy would log an ECONNREFUSED stack for every /api call.
  // Drop only those ECONNREFUSED proxy-error log lines; the proxy still answers 500 exactly as before.
  const API_PROXY_TARGET = 'http://127.0.0.1:3006';
  const isQuietProxyError = (msg: unknown): boolean =>
    typeof msg === 'string' && msg.includes('http proxy error') && msg.includes(`ECONNREFUSED ${new URL(API_PROXY_TARGET).host}`);
  const customLogger = process.env.GFC_E2E_QUIET_PROXY === '1' ? createQuietProxyLogger(isQuietProxyError) : undefined;

  return {
    customLogger,
    base,
    define: {
      __GFC_APP_VERSION__: JSON.stringify(pkg.version),
      __GFC_BUILD_TARGET__: JSON.stringify(buildTarget),
      __GFC_FEEDBACK_API_URL__: JSON.stringify(env.VITE_FEEDBACK_API_URL ?? 'https://feedback.gfcweather.com'),
      __MESOSCALE_WORKER_URLS__: JSON.stringify({
        local: env.VITE_MESOSCALE_WORKER_URL_LOCAL || env.VITE_MESOSCALE_WORKER_URL || '',
        beta: env.VITE_MESOSCALE_WORKER_URL_BETA || env.VITE_MESOSCALE_WORKER_URL || '',
        staging: env.VITE_MESOSCALE_WORKER_URL_STAGING || env.VITE_MESOSCALE_WORKER_URL || '',
        production: env.VITE_MESOSCALE_WORKER_URL_PRODUCTION || env.VITE_MESOSCALE_WORKER_URL || '',
      }),
      __MESOSCALE_FIXTURES__: JSON.stringify(env.VITE_MESOSCALE_FIXTURES === 'true'),
      __MESOSCALE_DEMO__: JSON.stringify(env.VITE_MESOSCALE_DEMO === 'true' && buildTarget === 'local'),
      __GFC_DEV_MODE__: JSON.stringify(mode === 'development'),
      __GFC_FIREBASE_API_KEY__: JSON.stringify(env.VITE_FIREBASE_API_KEY ?? ''),
      __GFC_FIREBASE_AUTH_DOMAIN__: JSON.stringify(env.VITE_FIREBASE_AUTH_DOMAIN ?? ''),
      __GFC_FIREBASE_PROJECT_ID__: JSON.stringify(env.VITE_FIREBASE_PROJECT_ID ?? ''),
      __GFC_FIREBASE_APP_ID__: JSON.stringify(env.VITE_FIREBASE_APP_ID ?? ''),
      // Name kept from the beta-only flag; it now means "Clerk+D1 build selected" for beta and production.
      __GFC_BETA_CLERK_D1__: JSON.stringify(clerkD1BuildSelected),
      __GFC_CLERK_PUBLISHABLE_KEY__: JSON.stringify(env.VITE_CLERK_PUBLISHABLE_KEY?.trim() ?? ''),
      __GFC_SENTRY_DSN__: JSON.stringify(env.VITE_SENTRY_DSN ?? ''),
      __GFC_SENTRY_ENVIRONMENT__: JSON.stringify(env.VITE_SENTRY_ENVIRONMENT ?? ''),
      __GFC_TELEMETRY_BASE_URL__: JSON.stringify(env.VITE_TELEMETRY_BASE_URL ?? ''),
    },
    plugins: [
      react(),
      {
        name: 'gfc-emit-version-json',
        closeBundle() {
          const outPath = path.resolve(__dirname, 'build', 'version.json');
          fs.mkdirSync(path.dirname(outPath), { recursive: true });
          fs.writeFileSync(outPath, `${JSON.stringify({ version: pkg.version })}\n`);
        },
      },
      ...createSentryPlugins(),
      sentryWorkerSourceMapDebugIdsPlugin(),
    ],
    worker: {
      plugins: () => createSentryPlugins(),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
      },
    },
    build: {
      outDir: 'build',
      emptyOutDir: true,
      sourcemap: emitSourceMaps ? 'hidden' : false,
      // Separate the heaviest third-party families into their own chunks so the
      // application shell stays independent of map/editor and utility bundles.
      rollupOptions: {
        output: {
          manualChunks: (id: string) => vendorChunkFor(id),
        },
      },
    },
    server: {
      host: '127.0.0.1',
      port: 3000,
      proxy: {
        '/api': {
          target: API_PROXY_TARGET,
          changeOrigin: false,
        },
      },
    },
  };
});
