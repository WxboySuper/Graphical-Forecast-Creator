import { appendFileSync, readFileSync } from 'node:fs';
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

const CLERK_D1_HOSTNAME_PLACEHOLDER = 'SET_PRODUCTION_CLERK_D1_HOSTNAME';

/**
 * Returns why a backend cannot release yet, or null when it may proceed.
 * clerk-d1 stays closed while its config source is missing or still names the hostname placeholder, so the run
 * fails before any version, push or tag step. The hostname is decided at cutover (#1914).
 */
export function productionAuthBackendBlocker(backend, clerkD1ConfigSource) {
  if (backend === 'clerk-d1') {
    if (typeof clerkD1ConfigSource !== 'string' || clerkD1ConfigSource.includes(CLERK_D1_HOSTNAME_PLACEHOLDER)) {
      return 'The production Clerk+D1 release path is not enabled yet. Its hostname is decided at cutover (#1914), and the production config keeps SET_PRODUCTION_CLERK_D1_HOSTNAME until then. Release with auth_backend=firebase.';
    }
  }
  return null;
}

/**
 * Returns why a run ref cannot release this backend, or null when it may proceed.
 * production-promote allows only stable/** branches and approved tags. The clerk-d1 draft is created before that gate
 * runs, so a clerk-d1 run from any other ref must stop here, before any draft exists. Firebase is not checked.
 */
export function productionReleaseRefBlocker(backend, ref) {
  if (backend !== 'clerk-d1') return null;
  if (typeof ref === 'string' && /^refs\/heads\/stable\/.+/.test(ref)) return null;
  return `clerk-d1 releases must run from a stable/** branch (select stable/N.x in the workflow ref), got ${ref || 'no ref'}. `
    + 'production-promote would reject this ref after the draft release is created, so the run stops here.';
}

function readClerkD1ConfigSource() {
  try {
    return readFileSync(new URL('../cloudflare/wrangler.production.clerk-d1.jsonc', import.meta.url), 'utf8');
  } catch {
    return undefined;
  }
}

function main() {
  const backend = resolveProductionAuthBackend(process.env.AUTH_BACKEND);
  const blocker = productionAuthBackendBlocker(backend, backend === 'clerk-d1' ? readClerkD1ConfigSource() : null)
    ?? productionReleaseRefBlocker(backend, process.env.GITHUB_REF);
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
