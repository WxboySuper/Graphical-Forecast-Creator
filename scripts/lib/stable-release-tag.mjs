const VERSION_PATTERN = /^(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?$/;
const TAG_PATTERN = /^v(\d+)(?:\.(\d+))?(?:\.(\d+))?$/;

/** Give stable flat releases a concise tag while leaving prerelease and patch versions intact. */
export const stableReleaseTagForVersion = (version) => {
  const match = String(version ?? '').match(VERSION_PATTERN);
  if (!match) throw new Error(`Unsupported release version: ${version}`);
  if (match[4] !== undefined || Number(match[3]) !== 0) return `v${version}`;
  return Number(match[2]) === 0 ? `v${match[1]}` : `v${match[1]}.${match[2]}`;
};

/** Return the padded package version represented by a stable tag, or null if invalid. */
export const packageVersionForStableTag = (tag) => {
  const match = String(tag ?? '').match(TAG_PATTERN);
  if (!match) return null;
  const [, major, rawMinor, rawPatch] = match;
  if (rawMinor === undefined) return `${major}.0.0`;
  if (rawPatch === undefined) {
    if (Number(rawMinor) === 0) return null;
    return `${major}.${rawMinor}.0`;
  }
  return `${major}.${rawMinor}.${rawPatch}`;
};

/** Match both historical padded tags and new flat stable tags to package.json SemVer. */
export const stableTagMatchesVersion = (tag, version) => {
  if (String(version ?? '').includes('-')) return tag === `v${version}`;
  return packageVersionForStableTag(tag) === version;
};

/** Parse a padded stable package version into numeric comparison parts. */
const parseVersion = (version) => {
  const match = String(version ?? '').match(VERSION_PATTERN);
  if (!match || match[4] !== undefined) return null;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
};

/** Parse a short or historical padded stable tag into numeric comparison parts. */
const parseTag = (tag) => {
  const version = packageVersionForStableTag(tag);
  return version ? parseVersion(version) : null;
};

/** Compare stable version components in ascending semantic-version order. */
const compare = (left, right) => left.major - right.major || left.minor - right.minor || left.patch - right.patch;

/** Build a tag matcher for a major line or a nested minor line. */
const stableTagLinePattern = (line) => {
  const match = String(line ?? '').match(/^(\d+)(?:\.(\d+))?$/);
  if (!match) return null;
  const [, major, minor] = match;
  return minor === undefined
    ? new RegExp(`^v${major}(?:\\.[1-9]\\d*(?:\\.\\d+)?|\\.0\\.0)?$`)
    : new RegExp(`^v${major}\\.${minor}(?:\\.\\d+)?$`);
};

/** Select stable tags belonging to a release line, preserving the caller's newest-first ordering. */
export const stableTagsForLine = ({ line, tags }) => {
  const pattern = stableTagLinePattern(line);
  if (!pattern) return [];
  return tags.filter((tag) => pattern.test(tag));
};

/** Select the highest existing stable tag below a padded target package version. */
export const selectPreviousStableTag = ({ version, tags, majorOnly = false }) => {
  const target = parseVersion(version);
  if (!target) return null;
  return [...new Set(tags)]
    .map((tag) => ({ tag, parsed: parseTag(tag) }))
    .filter(({ parsed }) => parsed && compare(parsed, target) < 0 && (!majorOnly || parsed.major === target.major))
    .sort((left, right) => compare(right.parsed, left.parsed) || left.tag.localeCompare(right.tag))[0]?.tag ?? null;
};
