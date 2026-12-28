// Test-only helpers: a throwaway Firebase-style signing key pair and Firebase ID tokens signed with it.
// Nothing here reads or contacts Google; the public JWK is served to the Worker through env.JWKS_FETCH.

export const firebaseProject = 'gfc-test';
const firebaseKid = 'firebase-auth-test-key';

/** Generates a fresh RS256 key pair and the public JWK a Firebase JWKS endpoint would publish. */
export async function firebaseSigningKey() {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: firebaseKid };
  return { privateKey: pair.privateKey, jwk };
}

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** Signs a Firebase ID token for `firebaseProject`, with timestamps taken from `nowMs`. */
export async function firebaseIdToken(key, { sub = 'firebase-user', nowMs = Date.now() } = {}) {
  const seconds = Math.floor(nowMs / 1000);
  const message = `${encode({ alg: 'RS256', kid: firebaseKid })}.${encode({ iss: `https://securetoken.google.com/${firebaseProject}`, aud: firebaseProject, exp: seconds + 3600, iat: seconds, auth_time: seconds, sub })}`;
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key.privateKey, new TextEncoder().encode(message));
  return `${message}.${Buffer.from(signature).toString('base64url')}`;
}
