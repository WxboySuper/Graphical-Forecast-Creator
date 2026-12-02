import { sentryVitePlugin } from '@sentry/vite-plugin';
import { sentryWorkerSourceMapDebugIdsPlugin } from '../../lib/sentry-worker-source-map-debug-ids.mjs';

/** Create fixture Sentry plugins for both the application and Worker builds. */
const createSentryPlugins = () => [
  sentryVitePlugin({
    org: 'local-fixture',
    project: 'local-fixture',
    authToken: 'fixture-token-not-valid',
    release: { name: 'worker-debug-id-fixture', create: false, finalize: false, setCommits: false },
    telemetry: false,
    sourcemaps: { assets: ['**/*.js', '**/*.map'], upload: false },
  }),
];

export default {
  plugins: [...createSentryPlugins(), sentryWorkerSourceMapDebugIdsPlugin()],
  worker: { plugins: () => createSentryPlugins() },
  build: { sourcemap: 'hidden', minify: false },
};
