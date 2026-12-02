import { debugIdFromBundleSource } from './sentry-debug-id-alignment.mjs';

/**
 * Vite emits module Worker chunks as JavaScript assets in the outer bundle.
 * Sentry stamps their Worker build maps, but Vite recreates those maps when it
 * transfers the Worker output into the outer bundle. Stamp the transferred map
 * from the Debug ID already present in the final Worker asset.
 *
 * @returns {import('vite').Plugin}
 */
export const sentryWorkerSourceMapDebugIdsPlugin = () => ({
  name: 'gfc-stamp-worker-source-map-debug-ids',
  generateBundle: {
    order: 'post',
    handler(_outputOptions, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type !== 'asset' || !output.fileName.endsWith('.js')) continue;

        const bundleSource = typeof output.source === 'string'
          ? output.source
          : Buffer.from(output.source).toString('utf8');
        const debugId = debugIdFromBundleSource(bundleSource);
        if (!debugId) continue;

        const sourceMap = bundle[`${output.fileName}.map`];
        if (!sourceMap || sourceMap.type !== 'asset') continue;

        try {
          const sourceMapSource = typeof sourceMap.source === 'string'
            ? sourceMap.source
            : Buffer.from(sourceMap.source).toString('utf8');
          const map = JSON.parse(sourceMapSource);
          map.debug_id = debugId;
          map.debugId = debugId;
          sourceMap.source = JSON.stringify(map);
        } catch {
          // The existing alignment check reports malformed maps and missing IDs.
        }
      }
    },
  },
});
