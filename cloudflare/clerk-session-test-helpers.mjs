// Test-only helpers: a throwaway Clerk-style signing key pair and session tokens signed with it.
// Nothing here reads or contacts Clerk; the public PEM is passed to the Worker as CLERK_JWT_KEY.

const RSA_PARAMS = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };

const toPem = (label, der) => {
  const body = Buffer.from(der).toString('base64').match(/.{1,64}/g).join('\n');
  return `-----BEGIN ${label}-----\n${body}\n-----END ${label}-----`;
};

export const CLERK_ISSUER = 'https://clerk.clerk-test.example';
export const CLERK_KID = 'ins_clerk_test_key';
/** Header category Clerk stamps on session tokens; @clerk/backend rejects tokens without it. */
export const CLERK_SESSION_CATEGORY = 'cl_B7d4PD111AAA';

/** Generates a fresh RS256 key pair and its PEM SPKI public key, as shown in the Clerk dashboard. */
export async function clerkSigningKey() {
  const pair = await crypto.subtle.generateKey(RSA_PARAMS, true, ['sign', 'verify']);
  const spki = await crypto.subtle.exportKey('spki', pair.publicKey);
  return { privateKey: pair.privateKey, publicPem: toPem('PUBLIC KEY', spki) };
}

const encode = (value) => Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

/**
 * Signs a Clerk session-style JWT. Timestamps default to "now" on the real clock, because @clerk/backend checks time against Date.now().
 *
 * @param {object} overrides Claim overrides; set a claim to undefined to drop it.
 * @param {{ privateKey: CryptoKey }} [key] Signing key; defaults to the key used by the Worker config.
 */
export async function clerkSessionToken(overrides = {}, key) {
  const seconds = Math.floor(Date.now() / 1000);
  const claims = {
    azp: 'https://beta.gfcweather.com',
    sub: 'user_clerk_123',
    sid: 'sess_clerk_123',
    iss: CLERK_ISSUER,
    iat: seconds,
    nbf: seconds - 5,
    exp: seconds + 3600,
    ...overrides,
  };
  for (const [name, value] of Object.entries(claims)) if (value === undefined) delete claims[name];
  const message = `${encode({ alg: 'RS256', typ: 'JWT', kid: CLERK_KID, cat: CLERK_SESSION_CATEGORY })}.${encode(claims)}`;
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key.privateKey, new TextEncoder().encode(message));
  return `${message}.${Buffer.from(signature).toString('base64url')}`;
}

/** Clerk environment variables for a Worker that trusts the key above. */
export const clerkEnv = (publicPem, overrides = {}) => ({
  CLERK_JWT_KEY: publicPem,
  CLERK_ISSUER,
  CLERK_AUTHORIZED_PARTIES: 'https://beta.gfcweather.com,https://app.gfcweather.com',
  ...overrides,
});
