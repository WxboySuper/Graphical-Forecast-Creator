import assert from 'node:assert/strict';
import test from 'node:test';
import { resetKeyCache, verifyToken } from './feedback/auth.mjs';
import { CLERK_ISSUER, clerkEnv, clerkSessionToken, clerkSigningKey } from './clerk-session-test-helpers.mjs';

const firebaseProject = 'gfc-test';
const firebaseKid = 'firebase-auth-test-key';
const firebaseSigning = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const firebaseJwk = { ...(await crypto.subtle.exportKey('jwk', firebaseSigning.publicKey)), kid: firebaseKid };
const NOW_MS = Date.now();

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
async function firebaseIdToken() {
  const seconds = Math.floor(NOW_MS / 1000);
  const message = `${encode({ alg: 'RS256', kid: firebaseKid })}.${encode({ iss: `https://securetoken.google.com/${firebaseProject}`, aud: firebaseProject, exp: seconds + 3600, iat: seconds, auth_time: seconds, sub: 'firebase-user' })}`;
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', firebaseSigning.privateKey, new TextEncoder().encode(message));
  return `${message}.${Buffer.from(signature).toString('base64url')}`;
}

const firebaseEnv = () => {
  resetKeyCache();
  return { FIREBASE_PROJECT_ID: firebaseProject, NOW: () => NOW_MS, JWKS_FETCH: async () => Response.json({ keys: [firebaseJwk] }, { headers: { 'cache-control': 'max-age=3600' } }) };
};

test('a Clerk session token from an authorized party verifies and returns its claims', async () => {
  const key = await clerkSigningKey();
  const claims = await verifyToken(await clerkSessionToken({}, key), clerkEnv(key.publicPem));
  assert.equal(claims?.sub, 'user_clerk_123');
  assert.equal(claims?.azp, 'https://beta.gfcweather.com');
});

test('a Clerk token from the production app origin is accepted when that origin is listed', async () => {
  const key = await clerkSigningKey();
  const claims = await verifyToken(await clerkSessionToken({ azp: 'https://app.gfcweather.com' }, key), clerkEnv(key.publicPem));
  assert.equal(claims?.sub, 'user_clerk_123');
});

test('Firebase ID tokens still verify when Clerk is configured as well', async () => {
  const key = await clerkSigningKey();
  const claims = await verifyToken(await firebaseIdToken(), { ...firebaseEnv(), ...clerkEnv(key.publicPem) });
  assert.equal(claims?.sub, 'firebase-user');
});

test('a Clerk token signed by a different key is rejected', async () => {
  const trusted = await clerkSigningKey();
  const attacker = await clerkSigningKey();
  assert.equal(await verifyToken(await clerkSessionToken({}, attacker), clerkEnv(trusted.publicPem)), null);
});

test('a Clerk token whose azp is not an authorized party is rejected', async () => {
  const key = await clerkSigningKey();
  assert.equal(await verifyToken(await clerkSessionToken({ azp: 'https://evil.example' }, key), clerkEnv(key.publicPem)), null);
});

test('an expired Clerk token is rejected', async () => {
  const key = await clerkSigningKey();
  const past = Math.floor(Date.now() / 1000) - 7200;
  assert.equal(await verifyToken(await clerkSessionToken({ iat: past - 60, nbf: past - 60, exp: past }, key), clerkEnv(key.publicPem)), null);
});

test('a Clerk token from an issuer that is not configured is rejected', async () => {
  const key = await clerkSigningKey();
  assert.equal(await verifyToken(await clerkSessionToken({ iss: 'https://other.clerk.example' }, key), clerkEnv(key.publicPem)), null);
});

test('Clerk tokens fail closed when the Clerk settings are missing, without throwing', async () => {
  const key = await clerkSigningKey();
  const token = await clerkSessionToken({}, key);
  assert.equal(await verifyToken(token, {}), null);
  assert.equal(await verifyToken(token, clerkEnv(key.publicPem, { CLERK_JWT_KEY: '' })), null);
  assert.equal(await verifyToken(token, clerkEnv(key.publicPem, { CLERK_AUTHORIZED_PARTIES: '' })), null);
  assert.equal(await verifyToken(token, clerkEnv(key.publicPem, { CLERK_ISSUER: '' })), null);
});

test('a token claiming the Clerk issuer without a signature from the configured key is rejected', async () => {
  const key = await clerkSigningKey();
  const forged = `${encode({ alg: 'RS256', typ: 'JWT', kid: 'x' })}.${encode({ iss: CLERK_ISSUER, azp: 'https://beta.gfcweather.com', sub: 'user_x', exp: Math.floor(Date.now() / 1000) + 600 })}.AAAA`;
  assert.equal(await verifyToken(forged, clerkEnv(key.publicPem)), null);
});

test('a comma-separated key list trusts beta and production instances, and escaped PEM newlines still parse', async () => {
  const beta = await clerkSigningKey();
  const production = await clerkSigningKey();
  const bothKeys = clerkEnv([beta.publicPem, production.publicPem].join(','));
  assert.equal((await verifyToken(await clerkSessionToken({}, production), bothKeys))?.sub, 'user_clerk_123');
  const escaped = clerkEnv(beta.publicPem.replaceAll('\n', '\\n'));
  assert.equal((await verifyToken(await clerkSessionToken({}, beta), escaped))?.sub, 'user_clerk_123');
});

test('a missing token is rejected without throwing, even when the Firebase project is configured', async () => {
  const key = await clerkSigningKey();
  assert.equal(await verifyToken(undefined, { ...firebaseEnv(), ...clerkEnv(key.publicPem) }), null);
  assert.equal(await verifyToken(null, { ...firebaseEnv(), ...clerkEnv(key.publicPem) }), null);
});

test('an authorized party configured with a trailing slash still matches the token azp', async () => {
  const key = await clerkSigningKey();
  const env = clerkEnv(key.publicPem, { CLERK_AUTHORIZED_PARTIES: 'https://beta.gfcweather.com/,https://app.gfcweather.com' });
  assert.equal((await verifyToken(await clerkSessionToken({}, key), env))?.sub, 'user_clerk_123');
});

test('feedback and telemetry Workers accept the beta and app origins, and ship the Clerk settings keys', async () => {
  const { readFile } = await import('node:fs/promises');
  const readVars = async (file) => {
    const text = (await readFile(new URL(file, import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
    return JSON.parse(text).vars;
  };
  const origins = ['https://beta.gfcweather.com', 'https://app.gfcweather.com'];
  const feedback = await readVars('./wrangler.feedback.jsonc');
  const telemetry = await readVars('./wrangler.telemetry.jsonc');
  for (const origin of origins) {
    assert.ok(feedback.FEEDBACK_ALLOWED_ORIGINS.split(',').includes(origin), `feedback CORS allow-list is missing ${origin}`);
    assert.ok(telemetry.TELEMETRY_ALLOWED_ORIGINS.split(',').includes(origin), `telemetry CORS allow-list is missing ${origin}`);
  }
  for (const vars of [feedback, telemetry]) {
    assert.equal(typeof vars.CLERK_JWT_KEY, 'string');
    assert.equal(typeof vars.CLERK_ISSUER, 'string');
    for (const origin of origins) assert.ok(vars.CLERK_AUTHORIZED_PARTIES.split(',').includes(origin), `CLERK_AUTHORIZED_PARTIES is missing ${origin}`);
  }
});
