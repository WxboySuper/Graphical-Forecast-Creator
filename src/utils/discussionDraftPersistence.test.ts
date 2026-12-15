import { parseStoredDiscussionDrafts } from './discussionDraftPersistence';

describe('parseStoredDiscussionDrafts', () => {
  const validDraft = {
    mode: 'diy' as const,
    validStart: '2026-07-13T00:00',
    validEnd: '2026-07-14T00:00',
    forecasterName: 'Draft author',
    diyContent: 'Draft text',
    lastModified: '2026-07-13T00:00:00.000Z',
  };

  test('keeps valid drafts and drops malformed entries', () => {
    expect(parseStoredDiscussionDrafts({
      'day-1': validDraft,
      'day-2': { ...validDraft, mode: 'guided', guidedContent: { synopsis: 'ok' } },
      broken: { ...validDraft, diyContent: 5 },
      missing: null,
    })).toEqual({ 'day-1': validDraft });
  });

  test('falls back to no drafts for a malformed container', () => {
    expect(parseStoredDiscussionDrafts('nope')).toEqual({});
    expect(parseStoredDiscussionDrafts(null)).toEqual({});
    expect(parseStoredDiscussionDrafts([validDraft])).toEqual({});
  });
});
