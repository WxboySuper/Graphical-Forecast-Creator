import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * Resolves the `auth_backend` input of Release | Stable.
 *
 * `firebase` is the default and the only backend that may ship today. Its release path is the existing
 * production Firebase proxy (cloudflare/wrangler.production.jsonc), which is not touched by this module.
 * `clerk-d1` names the production Clerk+D1 config but is refused until cutover (#1914) wires a real deploy path.
 */
export const PRODUCTION_AUTH_BACKENDS = Object.freeze(['firebase', 'clerk-d1']);
export const DEFAULT_PRODUCTION_AUTH_BACKEND = 'firebase';

const WRANGLER_CONFIG_BY_BACKEND = Object.freeze({
  firebase: 'cloudflare/wrangler.production.jsonc',
  'clerk-d1': 'cloudflare/wrangler.production.clerk-d1.jsonc',
});

/** Returns the trimmed backend name, defaulting blank input to firebase. Throws on any unknown name. */
export function resolveProductionAuthBackend(input) {
  const value = String(input ?? '').trim() || DEFAULT_PRODUCTION_AUTH_BACKEND;
  if (!PRODUCTION_AUTH_BACKENDS.includes(value)) {
    throw new Error(`auth_backend must be one of ${PRODUCTION_AUTH_BACKENDS.join(', ')}, got "${value}".`);
  }
  return value;
}

/** Returns the production Wrangler config a backend would deploy from. */
export function productionWranglerConfigFor(backend) {
  const config = WRANGLER_CONFIG_BY_BACKEND[backend];
  if (!config) throw new Error(`No production Wrangler config for auth backend "${backend}".`);
  return config;
}

/** Returns why a backend cannot release yet, or null when it may proceed. */
export function productionAuthBackendBlocker(backend) {
  if (backend === 'clerk-d1') {
    return 'The production Clerk+D1 release path is not enabled yet. It stays off until cutover (#1914) adds the production D1, R2, Clerk and Stripe resources and the deploy step. Release with auth_backend=firebase.';
  }
  return null;
}

function main() {
  const backend = resolveProductionAuthBackend(process.env.AUTH_BACKEND);
  const blocker = productionAuthBackendBlocker(backend);
  if (blocker) {
    console.error(`::error::${blocker}`);
    process.exit(1);
  }
  const outputPath = process.env.GITHUB_OUTPUT;
  const lines = `auth_backend=${backend}\nwrangler_config=${productionWranglerConfigFor(backend)}\n`;
  if (outputPath) appendFileSync(outputPath, lines);
  else process.stdout.write(lines);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
