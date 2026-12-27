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
import { parseArgs as parseNodeArgs } from 'node:util';
import { parseJsonc } from '../../cloudflare/jsonc-test-helper.mjs';
import {
  CONFIG_VAR, WORKER_NAME, createStripeClient, deriveJwtKey, loadTestEnv, redact,
} from './lib.mjs';

export const WEBHOOK_EVENTS = [
  'checkout.session.completed',
  'checkout.session.expired',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.paused',
  'customer.subscription.resumed',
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

const OPTIONS = {
  apply: { type: 'boolean', default: false },
  'dry-run': { type: 'boolean', default: false },
  worker: { type: 'string' },
  config: { type: 'string' },
};

export function parseArgs(argv) {
  const { values } = parseNodeArgs({ args: argv, options: OPTIONS });
  if (values.apply && values['dry-run']) throw new Error('Use either --apply or --dry-run.');
  return values;
}

const authorizedOrigins = (config) => String(config.vars?.CLERK_AUTHORIZED_PARTIES ?? '')
  .split(',').map((party) => party.trim().replace(/\/+$/, ''));

function assertTestConfig(config) {
  if (config?.name !== WORKER_NAME) throw new Error(`Refusing wrangler config: its name must be ${WORKER_NAME}.`);
  if (config.env) throw new Error('Refusing wrangler config with named environments.');
}

/** Refuses any Worker name, or wrangler config, other than gfc-v3-test. */
export function assertTarget(config, workerArg = WORKER_NAME, origin) {
  if (workerArg !== WORKER_NAME) throw new Error(`Refusing worker "${workerArg}": only ${WORKER_NAME} is allowed.`);
  assertTestConfig(config);
  if (!authorizedOrigins(config).includes(origin)) throw new Error('CLERK_AUTHORIZED_PARTIES in the config does not include the test URL.');
}

const termsOf = (price) => [price.unit_amount, price.currency, price.recurring?.interval].join(' ');

function assertSameTerms(price, { lookupKey, amount, interval }) {
  if (termsOf(price) !== [amount, 'usd', interval].join(' ')) {
    throw new Error(`The existing test price ${lookupKey} has different terms. Archive it in the test dashboard and rerun.`);
  }
}

const createPrice = (stripe, { lookupKey, amount, interval }) => stripe('POST', 'prices', {
  currency: 'usd', unit_amount: amount, recurring: { interval }, lookup_key: lookupKey,
  product_data: { name: `GFC Premium (v3 test, ${interval}ly)` },
});

async function ensurePrices(stripe) {
  const existing = await stripe('GET', 'prices', { lookup_keys: PRICES.map((price) => price.lookupKey), active: true });
  const ids = {};
  for (const wanted of PRICES) {
    const found = existing.data.find((price) => price.lookup_key === wanted.lookupKey);
    if (found) assertSameTerms(found, wanted);
    ids[wanted.secret] = (found ?? await createPrice(stripe, wanted)).id;
  }
  return ids;
}

const deleteWebhook = (stripe, id) => stripe('DELETE', `webhook_endpoints/${encodeURIComponent(id)}`);

/**
 * Stripe shows a signing secret only at creation, so our own endpoint is replaced on each run.
 * The old one is removed only after the new secret is saved; a failed save removes the new one.
 */
async function replaceWebhook(stripe, origin, saveSecret) {
  const url = `${origin}/api/billing/webhook`;
  const { data } = await stripe('GET', 'webhook_endpoints', { limit: 100 });
  const created = await stripe('POST', 'webhook_endpoints', {
    url, enabled_events: WEBHOOK_EVENTS, description: `${WORKER_NAME} automated test runs`,
  });
  try {
    if (!created.secret) throw new Error('Stripe did not return a webhook signing secret.');
    await saveSecret(created.secret);
  } catch (error) {
    await deleteWebhook(stripe, created.id);
    throw error;
  }
  for (const endpoint of data.filter((item) => item.url === url)) await deleteWebhook(stripe, endpoint.id);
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
  await replaceWebhook(stripe, loaded.origin, (webhookSecret) => (deps.putSecrets ?? putSecrets)({
    CLERK_JWT_KEY: jwtKey,
    CLERK_SECRET_KEY: loaded.keys.CLERK_SECRET_KEY,
    PUBLIC_ORIGIN: loaded.origin,
    STRIPE_SECRET_KEY: loaded.keys.STRIPE_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    ...prices,
  }, resolve(configPath)));
  log(`Set ${SECRET_NAMES.length} secrets on ${WORKER_NAME}.`);
  return { applied: true };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runSetup(process.argv.slice(2)).catch((error) => {
    console.error(redact(error.message));
    process.exitCode = 1;
  });
}
