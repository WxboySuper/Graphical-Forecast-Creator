import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { D1Mock } from './beta-worker-test-mock.mjs';
import { RATE_LIMIT_BINDINGS } from './beta-worker-rate-limit.mjs';
import { createWebhookEnv } from './beta-worker-test-helpers.mjs';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwtKey = publicKey.export({ type: 'spki', format: 'pem' }).toString();

const createToken = (sessionId = 'sess_beta_test') => {
  const now = Math.floor(Date.now() / 1000);
  const base64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const content = `${base64url({ alg: 'RS256', typ: 'JWT', cat: 'cl_B7d4PD111AAA' })}.${base64url({
    iss: 'https://test.clerk.accounts.dev', sub: 'user_beta_test', sid: sessionId,
    iat: now, nbf: now - 1, exp: now + 300, azp: 'https://beta.gfcweather.com',
  })}`;
  return `${content}.${sign('RSA-SHA256', Buffer.from(content), privateKey).toString('base64url')}`;
};

const emailHash = (email) => createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
const snapshotManifest = (overrides = {}) => ({
  projectId: 'beta-project',
  fullSnapshotCount: 2,
  userSnapshotCount: 1,
  userSnapshotEmailHashes: [emailHash('test@example.com')],
  skippedNoEmailCount: 0,
  malformedLegacyCycleCount: 0,
  accountFailures: [],
  complete: true,
  ...overrides,
});

// Every rate limit binding in wrangler.beta.clerk-d1.jsonc, answering "allowed", so tests that do not exercise
// limiting never reach the missing-binding warning. Tests that need a refusal override one binding.
const allowingRateLimiters = () => Object.fromEntries(Object.values(RATE_LIMIT_BINDINGS).map((name) => [
  name, { limit: async () => ({ success: true }) },
]));

const createEnv = (db = new D1Mock(), snapshot = null, manifest = snapshot ? snapshotManifest() : null) => ({
  ...allowingRateLimiters(),
  ...createWebhookEnv(db),
  PUBLIC_ORIGIN: 'https://beta.gfcweather.com',
  CLERK_AUTHORIZED_PARTIES: 'https://beta.gfcweather.com',
  CLERK_JWT_KEY: jwtKey,
  CUSTOM_PRODUCTS_HOSTED_ENABLED: 'true',
  ASSETS: { fetch: () => new Response('assets') },
  FIRESTORE_SNAPSHOT: {
    get: (key) => {
      if (key === 'manifest.json') return manifest ? { json: () => manifest } : null;
      if (key === `by-email/${emailHash('test@example.com')}.json`) return snapshot ? { json: () => snapshot } : null;
      return null;
    },
  },
});

/** A hosted custom product in the shape createHostedProduct() and reviseProduct() write (src/lib/customProductRepositoryModel.ts). */
const hostedProduct = (overrides = {}) => ({
  schemaVersion: '1.0.0', id: 'product-1', userId: 'user_beta_test', label: 'Severe grid', version: 1, status: 'active',
  categories: [{ id: 'tornado', label: 'Tornado', order: 0, style: { fillColor: '#ff0000', fillOpacity: 0.4, strokeColor: '#000000', strokeOpacity: 1, strokeWidth: 1, hatch: 'none' } }],
  createdAt: '2026-10-01T00:00:00.000Z', updatedAt: '2026-10-01T00:00:00.000Z', ...overrides,
});

/** Cycle metadata in the shape buildBetaCloudCycleSaveContext() sends (src/lib/cloudCyclesService.ts). */
const clientCycleMetadata = (overrides = {}) => ({
  id: 'cycle-1', userId: 'user_beta_test', label: 'Morning', cycleDate: '2026-10-15',
  createdAt: '2026-10-01T00:00:00.000Z', updatedAt: '2026-10-01T00:00:00.000Z',
  forecastDays: 3, totalOutlooks: 12, totalFeatures: 40, isReadOnly: false, payloadHash: 'abc123', workspaceId: 'severe',
  ...overrides,
});

function clientWorkflowRecord({ envelope = {}, metadata = {} } = {}) {
  return {
    consentVersion: 1,
    schemaVersion: 1,
    ...envelope,
    metadata: {
      cycleId: 'cycle-1',
      workflowId: 'workflow-1',
      cycleDate: '2026-12-22',
      status: 'in-progress',
      outlookVersions: [
        { version: 1, status: 'in-progress', createdAt: '2026-12-22T12:00:00.000Z' },
        { version: 2, status: 'completed', derivedFrom: 1, createdAt: '2026-12-22T13:00:00.000Z' },
      ],
      createdAt: '2026-12-22T12:00:00.000Z',
      updatedAt: '2026-12-22T13:00:00.000Z',
      ...metadata,
    },
  };
}

const withClerkFetch = async (action, stripeFetch = null) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    if (String(input).startsWith('https://api.clerk.com/v1/users/')) {
      return Response.json({
        id: 'user_beta_test',
        first_name: 'Beta',
        last_name: 'Tester',
        primary_email_address_id: 'email_test',
        email_addresses: [{ id: 'email_test', email_address: 'Test@Example.com', verification: { status: 'verified' } }],
      });
    }
    if (String(input).startsWith('https://api.stripe.com/v1/') && stripeFetch) return stripeFetch(input, init);
    return originalFetch(input, init);
  };
  try { return await action(); } finally { globalThis.fetch = originalFetch; }
};

export { createEnv, createToken, jwtKey, emailHash, snapshotManifest, hostedProduct, clientCycleMetadata, clientWorkflowRecord, withClerkFetch };
