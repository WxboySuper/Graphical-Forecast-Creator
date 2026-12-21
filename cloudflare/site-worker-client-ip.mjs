export const WORKER_CLIENT_IP_HEADER = 'x-gfc-worker-client-ip';
export const WORKER_SECRET_HEADER = 'x-gfc-worker-secret';

const MAX_CLIENT_IP_LENGTH = 45;
const IPV4_OCTET = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
const IPV4_PATTERN = new RegExp(`^(?:${IPV4_OCTET}\\.){3}${IPV4_OCTET}$`);
const IPV6_PATTERN = /^[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}$/i;

/** Cheap shape check; the API server performs the authoritative net.isIP validation. */
const looksLikeIpAddress = (value) =>
  value.length <= MAX_CLIENT_IP_LENGTH && (IPV4_PATTERN.test(value) || (IPV6_PATTERN.test(value) && /[0-9a-f]/i.test(value) && !value.includes(':::')));

/** Sets trusted client-IP headers only when a shared secret and plausible IP exist. */
export const applyTrustedClientIp = (headers, clientIp, secret) => {
  if (!secret || !clientIp) return;
  if (!looksLikeIpAddress(clientIp.trim())) return;
  headers.set(WORKER_CLIENT_IP_HEADER, clientIp.trim());
  headers.set(WORKER_SECRET_HEADER, secret);
};

const isNonBlankString = (value) => typeof value === 'string' && value.trim().length > 0;

/** Compares two non-blank secret strings in constant time using SHA-256 digests. */
const timingSafeStringEqual = async (left, right) => {
  if (!isNonBlankString(left) || !isNonBlankString(right)) return false;
  const [leftDigest, rightDigest] = await Promise.all([
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(left)),
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(right)),
  ]);
  const leftBytes = new Uint8Array(leftDigest);
  const rightBytes = new Uint8Array(rightDigest);
  let difference = 0;
  for (let index = 0; index < leftBytes.length; index += 1) difference |= leftBytes[index] ^ rightBytes[index];
  return difference === 0;
};

/** Accepts a Worker-forwarded address only when its shared secret matches this Worker. */
export const getTrustedClientIp = async (headers, secret) => {
  if (!isNonBlankString(secret)) return null;
  if (!(await timingSafeStringEqual(headers.get(WORKER_SECRET_HEADER), secret))) return null;
  const trustedHeaders = new Headers();
  applyTrustedClientIp(trustedHeaders, headers.get(WORKER_CLIENT_IP_HEADER), secret);
  return trustedHeaders.get(WORKER_CLIENT_IP_HEADER);
};

