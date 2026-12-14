import { parseOpenCodeChangelogResult } from './opencode-changelog.mjs';
import { packageVersionForStableTag } from './stable-release-tag.mjs';

const TARGET_REF_PATTERN = /^(main|stable\/\d+(?:\.\d+)?\.x)$/;
const COMMIT_SHA_PATTERN = /^[a-f0-9]{40}$/i;
const BASELINE_REF_PATTERN = /^(?:[a-f0-9]{40}|v\d+(?:\.\d+)?(?:\.\d+)?(?:-beta\.\d+)?)$/i;

const validateTargetRef = (targetRef) => {
  if (typeof targetRef !== 'string') throw new Error('Prepared changelog audit target is invalid.');
  if (!TARGET_REF_PATTERN.test(targetRef)) throw new Error('Prepared changelog audit target is invalid.');
};

const validateHeadSha = (headSha) => {
  if (typeof headSha !== 'string') throw new Error('Prepared changelog audit target is invalid.');
  if (!COMMIT_SHA_PATTERN.test(headSha)) throw new Error('Prepared changelog audit target is invalid.');
};

/** Accept only changelog audit targets that the publisher can safely address. */
export const validateChangelogAuditTarget = (targetRef, headSha) => {
  validateTargetRef(targetRef);
  validateHeadSha(headSha);
  return { targetRef, headSha };
};

const isBetaTag = (tag) => Boolean(tag[4]);

/** A flat line (stable/2.x) has no minor to match; a three-part line (stable/1.7.x) does. */
const minorMatches = (lineMinor, tagMinor) => lineMinor === undefined || lineMinor === tagMinor;

/** Check whether a padded stable tag version belongs to the selected stable line. */
const isStableTagForTarget = (tag, targetRef) => {
  const line = /^stable\/(\d+)(?:\.(\d+))?\.x$/.exec(targetRef);
  if (!line) return false;
  return tag[0] === Number(line[1]) && minorMatches(line[2] === undefined ? undefined : Number(line[2]), tag[1]);
};

/** Allow only a beta tag for main or a stable tag from the exact selected stable line. */
const isManualBaselineForTarget = (baselineRef, targetRef) => {
  if (COMMIT_SHA_PATTERN.test(baselineRef)) return true;
  const betaTag = /^v(\d+)\.(\d+)\.(\d+)(-beta\.\d+)$/i.exec(baselineRef);
  if (betaTag) return targetRef === 'main' && isBetaTag(betaTag);
  if (targetRef === 'main') return false;
  const version = packageVersionForStableTag(baselineRef);
  return version !== null && isStableTagForTarget(version.split('.').map(Number), targetRef);
};

/** Validate that an operator-provided baseline is a supported ref for this release line. */
const validateManualBaselineRef = (baselineRef, targetRef) => {
  if (typeof baselineRef !== 'string' || !BASELINE_REF_PATTERN.test(baselineRef)) {
    throw new Error('Manual changelog audit baseline must be a full commit SHA or version tag.');
  }
  if (!isManualBaselineForTarget(baselineRef, targetRef)) {
    throw new Error('Manual changelog audit version tag must match the selected release line.');
  }
};

/** Resolve the supplied baseline and require it to be an ancestor of the audited head. */
const resolveAndValidateManualBaseline = ({ baselineRef, headSha, resolveCommit, isAncestor }) => {
  const baselineSha = resolveCommit(baselineRef);
  if (typeof baselineSha !== 'string' || !COMMIT_SHA_PATTERN.test(baselineSha)) {
    throw new Error('Manual changelog audit baseline did not resolve to a commit.');
  }
  if (!isAncestor(baselineSha, headSha)) {
    throw new Error('Manual changelog audit baseline must be an ancestor of the target revision.');
  }
  return baselineSha;
};

/** Resolve an optional manual baseline and require it to be an ancestor of the audited head. */
export const resolveManualChangelogAuditBaseline = ({ baselineRef, targetRef, headSha, resolveCommit, isAncestor }) => {
  if (!baselineRef) return null;
  validateManualBaselineRef(baselineRef, targetRef);
  if (typeof headSha !== 'string' || !COMMIT_SHA_PATTERN.test(headSha)) {
    throw new Error('Manual changelog audit target is invalid.');
  }
  return resolveAndValidateManualBaseline({ baselineRef, headSha, resolveCommit, isAncestor });
};

/** Refuse to publish an audit prepared against a revision that has moved. */
export const assertChangelogAuditHead = (expectedHead, liveHead) => {
  if (liveHead !== expectedHead) {
    throw new Error('Target branch advanced while the changelog audit ran; refusing to publish stale content.');
  }
};

/** Validate the model's bounded changelog audit response. */
const parseAuditJson = (raw) => {
  if (typeof raw !== 'string' || raw.length > 16_000) throw new Error('Changelog audit result is empty or too large.');
  try { return JSON.parse(raw); } catch { throw new Error('Changelog audit result must be JSON.'); }
};

/** Reject missing or unsupported status values from the changelog audit model. */
const validateAuditResult = (result) => {
  if (!result || !['current', 'update', 'inconclusive'].includes(result.status)) throw new Error('Changelog audit status is invalid.');
};

/** Convert a validated update into the canonical changelog update representation. */
const parseAuditUpdate = (result) => {
  const validated = parseOpenCodeChangelogResult(JSON.stringify({
    status: 'complete',
    section: result.section,
    entries: result.entries,
  }));
  return { status: 'update', section: validated.section, entries: validated.entries };
};

/** Validate the model's bounded changelog audit response. */
export const parseOpenCodeChangelogAuditResult = (raw) => {
  const result = parseAuditJson(raw);
  validateAuditResult(result);
  return result.status === 'update' ? parseAuditUpdate(result) : { status: result.status };
};
