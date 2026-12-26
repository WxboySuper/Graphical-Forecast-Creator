import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import {
  assertTestKeys, assertTestUrl, createClerkClient, createStripeClient, deriveJwtKey, formEncode,
  frontendApiHost, loadTestEnv, redact,
} from './lib.mjs';
import { PRICES, SECRET_NAMES, WEBHOOK_EVENTS, assertTarget, parseArgs, putSecrets, runSetup } from './setup.mjs';

const ORIGIN = 'https://gfc-v3-test.example.workers.dev';
const PK = `pk_test_${Buffer.from('sample-1.clerk.accounts.dev$').toString('base64')}`;
const KEYS = { CLERK_PUBLISHABLE_KEY: PK, CLERK_SECRET_KEY: 'sk_test_clerkFAKE', STRIPE_SECRET_KEY: 'sk_test_stripeFAKE' };
const CONFIG = { name: 'gfc-v3-test', vars: { CLERK_AUTHORIZED_PARTIES: ORIGIN } };

const dir = mkdtempSync(join(tmpdir(), 'gfc-v3-testmode-'));
after(() => rmSync(dir, { recursive: true, force: true }));
let fileCount = 0;
const write = (content) => {
  const path = join(dir, `file-${fileCount += 1}`);
  writeFileSync(path, content);
  return path;
};
const envFile = (keys) => write(Object.entries(keys).map(([name, value]) => `${name}="${value}"`).join('\n'));
const testEnv = (keys = KEYS, config = CONFIG) => ({
  GFC_V3_TEST_ENV_FILE: envFile(keys), GFC_V3_TEST_URL: ORIGIN, GFC_V3_TEST_WRANGLER_CONFIG: write(JSON.stringify(config)),
});
const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), { status });

describe('guards', () => {
  it('refuses every non-test key without echoing it', () => {
    for (const [name, value] of [['CLERK_PUBLISHABLE_KEY', 'pk_live_abc'], ['CLERK_SECRET_KEY', 'sk_live_abc'],
      ['STRIPE_SECRET_KEY', 'sk_live_abc'], ['STRIPE_SECRET_KEY', 'rk_test_abc']]) {
      assert.throws(() => assertTestKeys({ [name]: value }), (error) => error.message.includes(name) && !error.message.includes('abc'));
      assert.throws(() => loadTestEnv(testEnv({ ...KEYS, [name]: value })), /not a test key/);
    }
    assert.throws(() => createStripeClient('sk_live_abc'), /not a test key/);
    assert.throws(() => createClerkClient('sk_live_abc'), /not a test key/);
    assert.throws(() => createStripeClient(''), /missing/);
  });

  it('accepts only the test Worker hostname', () => {
    assert.equal(assertTestUrl(`${ORIGIN}/`), ORIGIN);
    for (const url of ['https://gfcweather.com', 'http://gfc-v3-test.example.workers.dev', 'https://gfc-beta.example.workers.dev',
      'https://gfc-v3-test.example.workers.dev.evil.test', 'https://gfc-v3-test.example.workers.dev:8443', 'nope']) {
      assert.throws(() => assertTestUrl(url));
    }
  });

  it('reports absent keys or URL as not ready, so specs skip', () => {
    assert.equal(loadTestEnv({}).ready, false);
    assert.equal(loadTestEnv({ GFC_V3_TEST_ENV_FILE: join(dir, 'missing') }).ready, false);
    assert.match(loadTestEnv({ GFC_V3_TEST_ENV_FILE: envFile({ CLERK_SECRET_KEY: 'sk_test_x' }) }).reason, /STRIPE_SECRET_KEY/);
    assert.equal(loadTestEnv({ GFC_V3_TEST_ENV_FILE: envFile(KEYS) }).ready, false);
    assert.equal(loadTestEnv(testEnv()).origin, ORIGIN);
  });

  it('refuses any other worker name or config', () => {
    assert.doesNotThrow(() => assertTarget(CONFIG, 'gfc-v3-test', ORIGIN));
    assert.throws(() => assertTarget(CONFIG, 'gfc-beta', ORIGIN), /Refusing worker/);
    assert.throws(() => assertTarget(CONFIG, '', ORIGIN), /Refusing worker/);
    assert.throws(() => assertTarget({ ...CONFIG, name: 'gfc-production' }, undefined, ORIGIN), /name must be/);
    assert.throws(() => assertTarget({ ...CONFIG, env: {} }, undefined, ORIGIN), /named environments/);
    assert.throws(() => assertTarget({ name: 'gfc-v3-test' }, undefined, ORIGIN), /CLERK_AUTHORIZED_PARTIES/);
  });

  it('redacts credentials, testing tokens and the test URL', () => {
    const text = redact(`sk_test_abc123 whsec_zzz sk_test_****abcd ${ORIGIN}/x?__clerk_testing_token=tok123`);
    assert.doesNotMatch(text, /abc123|zzz|abcd|tok123|example/);
  });
});

describe('API helpers', () => {
  it('decodes the development Frontend API host only', () => {
    assert.equal(frontendApiHost(PK), 'sample-1.clerk.accounts.dev');
    assert.throws(() => frontendApiHost(`pk_test_${Buffer.from('clerk.gfcweather.com$').toString('base64')}`), /development instance/);
  });

  it('form-encodes nested Stripe parameters', () => {
    assert.equal(decodeURIComponent(formEncode({ a: { b: 1 }, c: ['x', 'y'], d: undefined }).toString()), 'a[b]=1&c[0]=x&c[1]=y');
  });

  it('rejects live-mode objects and redacts API errors', async () => {
    const live = createStripeClient('sk_test_x', async () => jsonResponse({ data: [{ livemode: true }] }));
    await assert.rejects(live('GET', 'prices'), /live-mode/);
    const bad = createStripeClient('sk_test_x', async () => jsonResponse({ error: { message: 'Invalid API Key: sk_test_secretvalue' } }, 401));
    await assert.rejects(bad('GET', 'prices'), (error) => !error.message.includes('secretvalue'));
  });

  it('derives a PEM and rejects a key pair from two instances', async () => {
    const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'ins_1', use: 'sig' };
    const serve = (ownKid) => async (url) => jsonResponse({ keys: [new URL(url).hostname === 'api.clerk.com' ? { ...jwk, kid: ownKid } : jwk] });
    assert.equal(await deriveJwtKey(KEYS, serve('ins_1')), publicKey.export({ type: 'spki', format: 'pem' }));
    await assert.rejects(deriveJwtKey(KEYS, serve('ins_2')), /different Clerk instances/);

    const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ format: 'jwk' });
    const two = async () => jsonResponse({ keys: [{ ...other, kid: 'ins_1:jwk_2', use: 'sig' }, jwk] });
    assert.equal(await deriveJwtKey(KEYS, two), publicKey.export({ type: 'spki', format: 'pem' }));
  });
});

/** In-memory Stripe holding one stale endpoint for our URL and one unrelated endpoint. */
function fakeStripe(prices = []) {
  const calls = [];
  const stripe = async (method, path, params) => {
    calls.push({ method, path, params });
    if (method === 'GET' && path === 'prices') return { data: prices };
    if (method === 'POST' && path === 'prices') return { id: `price_${params.lookup_key}` };
    if (method === 'GET' && path === 'webhook_endpoints') {
      return { data: [{ id: 'we_old', url: `${ORIGIN}/api/billing/webhook` }, { id: 'we_other', url: 'https://other.test/hook' }] };
    }
    if (method === 'POST' && path === 'webhook_endpoints') return { id: 'we_new', secret: 'whsec_new' };
    return {};
  };
  return { stripe, calls };
}

const fail = () => { throw new Error('must not be called'); };

describe('setup', () => {
  it('parses arguments with dry run as the default', () => {
    assert.equal(parseArgs([]).apply, false);
    assert.equal(parseArgs(['--apply']).apply, true);
    assert.throws(() => parseArgs(['--apply', '--dry-run']));
    assert.throws(() => parseArgs(['--prod']), /Unknown/);
    assert.throws(() => parseArgs(['--worker']), /argument missing/);
  });

  it('makes no calls and prints no secrets or URL in a dry run', async () => {
    const lines = [];
    const result = await runSetup([], testEnv(), { log: (line) => lines.push(line), stripe: fail, deriveJwtKey: fail, putSecrets: fail });
    assert.equal(result.applied, false);
    assert.doesNotMatch(lines.join('\n'), /sk_test|pk_test|example\.workers/);
  });

  it('refuses another worker before any call', async () => {
    const deps = { stripe: fail, deriveJwtKey: fail, putSecrets: fail, log: () => {} };
    await assert.rejects(runSetup(['--apply', '--worker', 'gfc-beta'], testEnv(), deps), /Refusing worker/);
    await assert.rejects(runSetup(['--apply'], testEnv(KEYS, { ...CONFIG, name: 'gfc-beta' }), deps), /name must be/);
  });

  it('creates prices, replaces only our webhook and sets every secret', async () => {
    const { stripe, calls } = fakeStripe();
    let secrets;
    await runSetup(['--apply'], testEnv(), {
      stripe, log: () => {}, deriveJwtKey: async () => 'PEM', putSecrets: async (value) => { secrets = value; },
    });
    assert.deepEqual(Object.keys(secrets).sort(), [...SECRET_NAMES].sort());
    assert.equal(secrets.STRIPE_PRICE_MONTHLY, 'price_gfc_v3_test_monthly');
    assert.equal(secrets.STRIPE_WEBHOOK_SECRET, 'whsec_new');
    assert.equal(secrets.PUBLIC_ORIGIN, ORIGIN);
    assert.deepEqual(calls.filter((call) => call.method === 'DELETE').map((call) => call.path), ['webhook_endpoints/we_old']);
    assert.deepEqual(calls.find((call) => call.method === 'POST' && call.path === 'webhook_endpoints').params.enabled_events, WEBHOOK_EVENTS);
  });

  it('keeps the old webhook and removes the new one when saving secrets fails', async () => {
    const { stripe, calls } = fakeStripe();
    const putSecrets = async () => { throw new Error('wrangler failed'); };
    await assert.rejects(runSetup(['--apply'], testEnv(), { stripe, putSecrets, log: () => {}, deriveJwtKey: async () => 'PEM' }), /wrangler failed/);
    assert.deepEqual(calls.filter((call) => call.method === 'DELETE').map((call) => call.path), ['webhook_endpoints/we_new']);
  });

  it('reuses matching prices and refuses changed terms', async () => {
    const existing = PRICES.map((price) => ({
      id: `price_old_${price.interval}`, lookup_key: price.lookupKey, unit_amount: price.amount, currency: 'usd', recurring: { interval: price.interval },
    }));
    const deps = { log: () => {}, deriveJwtKey: async () => 'PEM', putSecrets: async () => {} };
    const { stripe, calls } = fakeStripe(existing);
    await runSetup(['--apply'], testEnv(), { ...deps, stripe });
    assert.equal(calls.some((call) => call.method === 'POST' && call.path === 'prices'), false);
    await assert.rejects(runSetup(['--apply'], testEnv(), { ...deps, stripe: fakeStripe([{ ...existing[0], unit_amount: 1 }]).stripe }), /different terms/);
  });

  it('passes secrets to wrangler on stdin, pinned to the test Worker', async () => {
    let seen;
    const spawnImpl = (command, args) => {
      const child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.stdin = { end: (input) => { seen = { command, args, input }; queueMicrotask(() => child.emit('close', 0)); } };
      return child;
    };
    await putSecrets({ STRIPE_SECRET_KEY: 'sk_test_hidden' }, '/tmp/w.jsonc', spawnImpl);
    assert.equal(seen.command, 'npx');
    assert.ok(seen.args.join(' ').includes('wrangler@4 secret bulk --name gfc-v3-test'));
    assert.ok(!seen.args.join(' ').includes('hidden'));
    assert.match(seen.input, /sk_test_hidden/);
  });
});
