import type { DiscussionData, DiscussionMode, GuidedDiscussionData } from '../types/outlooks';

const DISCUSSION_MODES: readonly unknown[] = ['diy', 'guided'];
const BASE_TEXT_FIELDS = ['validStart', 'validEnd', 'forecasterName', 'lastModified'] as const;
const GUIDED_FIELDS = [
  'synopsis',
  'meteorologicalSetup',
  'severeWeatherExpectations',
  'timing',
  'regionalBreakdown',
  'additionalConsiderations',
] as const satisfies readonly (keyof GuidedDiscussionData)[];

type DraftBaseFields = Record<string, unknown> & {
  mode: DiscussionMode;
  validStart: string;
  validEnd: string;
  forecasterName: string;
  lastModified: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isOptionalString = (value: unknown): value is string | undefined =>
  value === undefined || typeof value === 'string';

/** Returns true when a stored draft carries its required base fields. */
const isDraftBaseRecord = (value: unknown): value is DraftBaseFields => {
  if (!isRecord(value)) return false;
  if (!DISCUSSION_MODES.includes(value.mode)) return false;
  return BASE_TEXT_FIELDS.every((field) => typeof value[field] === 'string');
};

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

interface ParsedDraftContent {
  diyContent?: string;
  guidedContent?: GuidedDiscussionData;
}

/** Parses optional mode content without throwing away a valid draft. */
const parseDraftContent = (record: Record<string, unknown>): ParsedDraftContent | null => {
  if (!isOptionalString(record.diyContent)) return null;
  if (record.guidedContent === undefined) {
    return record.diyContent === undefined ? {} : { diyContent: record.diyContent };
  }
  const guidedContent = parseGuidedContent(record.guidedContent);
  if (!guidedContent) return null;
  return record.diyContent === undefined
    ? { guidedContent }
    : { diyContent: record.diyContent, guidedContent };
};

/** Returns a sanitized draft, or null when required fields are missing or malformed. */
const parseDiscussionDraft = (value: unknown): DiscussionData | null => {
  if (!isDraftBaseRecord(value)) return null;
  const content = parseDraftContent(value);
  if (!content) return null;
  return {
    mode: value.mode,
    validStart: value.validStart,
    validEnd: value.validEnd,
    forecasterName: value.forecasterName,
    lastModified: value.lastModified,
    ...content,
  };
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
