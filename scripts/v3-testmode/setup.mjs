/**
 * Configures billing and sign-in secrets for the private test Worker gfc-v3-test.
 *
 * Dry run by default (no network calls, no writes). With --apply it creates test
 * prices and a test webhook endpoint in Stripe, derives CLERK_JWT_KEY, and sets
 * the Worker secrets. It never builds or deploys. See README.md in this folder.
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseJsonc } from '../../cloudflare/jsonc-test-helper.mjs';
import {
  CONFIG_VAR, WORKER_NAME, createStripeClient, deriveJwtKey, loadTestEnv, redact,
} from './lib.mjs';

export const WEBHOOK_EVENTS = [
  'checkout.session.completed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.paid',
  'invoice.payment_failed',
];

/** Amounts match the Worker's default display prices ($3/month, $30/year). */
export const PRICES = [
  { secret: 'STRIPE_PRICE_MONTHLY', lookupKey: 'gfc_v3_test_monthly', amount: 300, interval: 'month' },
  { secret: 'STRIPE_PRICE_ANNUAL_STANDARD', lookupKey: 'gfc_v3_test_annual', amount: 3000, interval: 'year' },
];

export const SECRET_NAMES = [
  'CLERK_JWT_KEY', 'CLERK_SECRET_KEY', 'PUBLIC_ORIGIN', 'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET', ...PRICES.map((price) => price.secret),
];

export function parseArgs(argv) {
  const options = { apply: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--apply') options.apply = true;
    else if (arg === '--dry-run') continue;
    else if (arg === '--worker' || arg === '--config') {
      const value = argv[++index];
      if (!value) throw new Error(`${arg} needs a value.`);
      options[arg.slice(2)] = value;
    } else throw new Error(`Unknown argument ${arg}.`);
  }
  if (argv.includes('--dry-run') && options.apply) throw new Error('Use either --apply or --dry-run.');
  return options;
}

/** Refuses any Worker name, or wrangler config, other than gfc-v3-test. */
export function assertTarget(config, workerArg, origin) {
  if (workerArg !== undefined && workerArg !== WORKER_NAME) throw new Error(`Refusing worker "${workerArg}": only ${WORKER_NAME} is allowed.`);
  if (config?.name !== WORKER_NAME) throw new Error(`Refusing wrangler config: its name must be ${WORKER_NAME}.`);
  if (config.env) throw new Error('Refusing wrangler config with named environments.');
  const parties = String(config.vars?.CLERK_AUTHORIZED_PARTIES ?? '').split(',').map((party) => party.trim().replace(/\/+$/, ''));
  if (!parties.includes(origin)) throw new Error('CLERK_AUTHORIZED_PARTIES in the config does not include the test URL.');
}

async function ensurePrices(stripe) {
  const existing = await stripe('GET', 'prices', { lookup_keys: PRICES.map((price) => price.lookupKey), active: true });
  const ids = {};
  for (const { secret, lookupKey, amount, interval } of PRICES) {
    const found = existing.data.find((price) => price.lookup_key === lookupKey);
    if (found && (found.unit_amount !== amount || found.currency !== 'usd' || found.recurring?.interval !== interval)) {
      throw new Error(`The existing test price ${lookupKey} has different terms. Archive it in the test dashboard and rerun.`);
    }
    const price = found ?? await stripe('POST', 'prices', {
      currency: 'usd', unit_amount: amount, recurring: { interval }, lookup_key: lookupKey,
      product_data: { name: `GFC Premium (v3 test, ${interval}ly)` },
    });
    ids[secret] = price.id;
  }
  return ids;
}

/** Stripe shows a signing secret only at creation, so our own endpoint is replaced on each run. */
async function replaceWebhook(stripe, origin) {
  const url = `${origin}/api/billing/webhook`;
  const { data } = await stripe('GET', 'webhook_endpoints', { limit: 100 });
  for (const endpoint of data.filter((item) => item.url === url)) {
    await stripe('DELETE', `webhook_endpoints/${encodeURIComponent(endpoint.id)}`);
  }
  const created = await stripe('POST', 'webhook_endpoints', {
    url, enabled_events: WEBHOOK_EVENTS, description: `${WORKER_NAME} automated test runs`,
  });
  if (!created.secret) throw new Error('Stripe did not return a webhook signing secret.');
  return created.secret;
}

/** Sends secrets to wrangler on stdin so they never appear in arguments or files. */
export function putSecrets(secrets, configPath, spawnImpl = spawn) {
  if (/["%]/.test(configPath)) throw new Error('The wrangler config path contains unsupported characters.');
  const windows = process.platform === 'win32';
  const args = ['--yes', 'wrangler@4', 'secret', 'bulk', '--name', WORKER_NAME, '--config', windows ? `"${configPath}"` : configPath];
  return new Promise((done, fail) => {
    const child = spawnImpl('npx', args, { shell: windows, stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    child.on('error', fail);
    child.on('close', (code) => (code === 0 ? done()
      : fail(new Error(redact(`wrangler secret bulk exited with ${code}: ${output.slice(-2000)}`)))));
    child.stdin.end(JSON.stringify(secrets));
  });
}

export async function runSetup(argv, env = process.env, deps = {}) {
  const log = deps.log ?? console.log;
  const options = parseArgs(argv);
  const loaded = loadTestEnv(env);
  if (!loaded.ready) throw new Error(loaded.reason);
  const configPath = options.config ?? env[CONFIG_VAR];
  if (!configPath) throw new Error(`Set ${CONFIG_VAR} or pass --config with the path to wrangler.v3test.jsonc.`);
  const config = parseJsonc(readFileSync(resolve(configPath), 'utf8'));
  assertTarget(config, options.worker, loaded.origin);

  if (!options.apply) {
    log('Dry run: nothing is called or changed. Pass --apply to do the following.');
    log('- derive CLERK_JWT_KEY from the development instance JWKS');
    for (const price of PRICES) log(`- reuse or create test price ${price.lookupKey}: ${price.amount} usd cents per ${price.interval}`);
    log(`- replace the test webhook endpoint <test-url>/api/billing/webhook (${WEBHOOK_EVENTS.join(', ')})`);
    log(`- set secrets on ${WORKER_NAME} only: ${SECRET_NAMES.join(', ')}`);
    return { applied: false };
  }

  const stripe = deps.stripe ?? createStripeClient(loaded.keys.STRIPE_SECRET_KEY);
  // Derive first: a wrong Clerk key pair then fails before anything is created.
  const jwtKey = await (deps.deriveJwtKey ?? deriveJwtKey)(loaded.keys);
  const prices = await ensurePrices(stripe);
  const webhookSecret = await replaceWebhook(stripe, loaded.origin);
  await (deps.putSecrets ?? putSecrets)({
    CLERK_JWT_KEY: jwtKey,
    CLERK_SECRET_KEY: loaded.keys.CLERK_SECRET_KEY,
    PUBLIC_ORIGIN: loaded.origin,
    STRIPE_SECRET_KEY: loaded.keys.STRIPE_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    ...prices,
  }, resolve(configPath));
  log(`Set ${SECRET_NAMES.length} secrets on ${WORKER_NAME}.`);
  return { applied: true };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runSetup(process.argv.slice(2)).catch((error) => {
    console.error(redact(error.message));
    process.exitCode = 1;
  });
}
