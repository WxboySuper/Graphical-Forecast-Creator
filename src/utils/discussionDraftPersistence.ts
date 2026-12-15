import type { DiscussionData, DiscussionMode, GuidedDiscussionData } from '../types/outlooks';

const DISCUSSION_MODES: readonly unknown[] = ['diy', 'guided'];
const UNSAFE_SCOPE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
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

/** Returns the required mode content, ignoring fields that belong to the other mode. */
const parseDraftContent = (record: Record<string, unknown>, mode: DiscussionMode): ParsedDraftContent | null => {
  if (mode === 'diy') {
    return typeof record.diyContent === 'string' ? { diyContent: record.diyContent } : null;
  }
  const guidedContent = parseGuidedContent(record.guidedContent);
  return guidedContent ? { guidedContent } : null;
};

/** Returns a sanitized draft, or null when required fields are missing or malformed. */
const parseDiscussionDraft = (value: unknown): DiscussionData | null => {
  if (!isDraftBaseRecord(value)) return null;
  const content = parseDraftContent(value, value.mode);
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
    if (!scopeId || UNSAFE_SCOPE_KEYS.has(scopeId)) return;
    const draft = parseDiscussionDraft(candidate);
    if (draft) drafts[scopeId] = draft;
  });
  return drafts;
};
