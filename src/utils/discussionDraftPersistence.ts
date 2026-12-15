import type { DiscussionData, GuidedDiscussionData } from '../types/outlooks';

const GUIDED_FIELDS = [
  'synopsis',
  'meteorologicalSetup',
  'severeWeatherExpectations',
  'timing',
  'regionalBreakdown',
  'additionalConsiderations',
] as const satisfies readonly (keyof GuidedDiscussionData)[];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Returns a copy when every guided field is a string, otherwise null. */
const parseGuidedContent = (value: unknown): GuidedDiscussionData | null => {
  if (!isRecord(value)) return null;
  const parsed = {} as GuidedDiscussionData;
  for (const field of GUIDED_FIELDS) {
    const fieldValue = value[field];
    if (typeof fieldValue !== 'string') return null;
    parsed[field] = fieldValue;
  }
  return parsed;
};

/** Returns a sanitized draft, or null when required fields are missing or malformed. */
const parseDiscussionDraft = (value: unknown): DiscussionData | null => {
  if (!isRecord(value)) return null;
  const { mode, validStart, validEnd, forecasterName, lastModified, diyContent, guidedContent } = value;
  if (mode !== 'diy' && mode !== 'guided') return null;
  if (
    typeof validStart !== 'string'
    || typeof validEnd !== 'string'
    || typeof forecasterName !== 'string'
    || typeof lastModified !== 'string'
  ) {
    return null;
  }

  const draft: DiscussionData = { mode, validStart, validEnd, forecasterName, lastModified };
  if (diyContent !== undefined) {
    if (typeof diyContent !== 'string') return null;
    draft.diyContent = diyContent;
  }
  if (guidedContent !== undefined) {
    const parsedGuided = parseGuidedContent(guidedContent);
    if (!parsedGuided) return null;
    draft.guidedContent = parsedGuided;
  }
  return draft;
};

/**
 * Parses stored unpublished discussion drafts. Malformed entries are dropped
 * instead of reaching Redux; a malformed container falls back to no drafts.
 */
export const parseStoredDiscussionDrafts = (value: unknown): Record<string, DiscussionData> => {
  if (!isRecord(value)) return {};
  const drafts: Record<string, DiscussionData> = {};
  Object.entries(value).forEach(([scopeId, candidate]) => {
    if (!scopeId) return;
    const draft = parseDiscussionDraft(candidate);
    if (draft) drafts[scopeId] = draft;
  });
  return drafts;
};
