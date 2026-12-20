const EMAIL_HASH_PATTERN = /^[a-f0-9]{64}$/;

const isPositiveInteger = (value) => Number.isInteger(value) && value >= 1;
/** True when the value is a lowercase sha256 hex digest. */
export const isEmailHash = (hash) => typeof hash === 'string' && EMAIL_HASH_PATTERN.test(hash);
const emailHashesOf = (manifest) => (Array.isArray(manifest.userSnapshotEmailHashes) ? manifest.userSnapshotEmailHashes : null);

/** Each rule checks one manifest property so a failed check names a single, readable condition. */
const MANIFEST_RULES = [
  (manifest) => manifest.complete === true,
  (manifest) => manifest.skippedNoEmailCount === 0,
  (manifest) => manifest.malformedLegacyCycleCount === 0,
  (manifest) => Array.isArray(manifest.accountFailures),
  (manifest) => manifest.accountFailures.length === 0,
  (manifest) => isPositiveInteger(manifest.fullSnapshotCount),
  (manifest) => isPositiveInteger(manifest.userSnapshotCount),
  (manifest) => emailHashesOf(manifest) !== null,
  (manifest) => emailHashesOf(manifest).length === manifest.userSnapshotCount,
  (manifest) => emailHashesOf(manifest).every(isEmailHash),
  (manifest) => new Set(emailHashesOf(manifest)).size === emailHashesOf(manifest).length,
];

/** Returns true when the manifest is complete, matches the expected project, and lists unique per-user hashes. */
export const isValidSnapshotManifest = (manifest, expectedProjectId) => {
  if (!expectedProjectId) return false;
  if (manifest?.projectId !== expectedProjectId) return false;
  return MANIFEST_RULES.every((rule) => rule(manifest));
};
