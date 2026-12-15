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

  test('drops diy drafts without text and guided drafts without guided content', () => {
    const guidedContent = {
      synopsis: 'Synopsis',
      meteorologicalSetup: 'Setup',
      severeWeatherExpectations: 'Expectations',
      timing: 'Timing',
      regionalBreakdown: 'Regional',
      additionalConsiderations: 'Additional',
    };
    expect(parseStoredDiscussionDrafts({
      'diy-empty': { ...validDraft, diyContent: undefined },
      'guided-empty': { ...validDraft, mode: 'guided', guidedContent: undefined },
      'guided-valid': { ...validDraft, mode: 'guided', diyContent: undefined, guidedContent },
    })).toEqual({
      'guided-valid': {
        mode: 'guided',
        validStart: validDraft.validStart,
        validEnd: validDraft.validEnd,
        forecasterName: validDraft.forecasterName,
        lastModified: validDraft.lastModified,
        guidedContent,
      },
    });
  });

  test('keeps a valid diy draft when irrelevant guidedContent is malformed', () => {
    expect(parseStoredDiscussionDrafts({
      'day-1': { ...validDraft, guidedContent: 'not guided content' },
    })).toEqual({ 'day-1': validDraft });
  });

  test('drops prototype-polluting scope keys', () => {
    const stored = JSON.parse(`{
      "__proto__": ${JSON.stringify(validDraft)},
      "constructor": ${JSON.stringify(validDraft)},
      "safe": ${JSON.stringify(validDraft)}
    }`) as Record<string, unknown>;
    const parsed = parseStoredDiscussionDrafts(stored);

    expect(parsed).toEqual({ safe: validDraft });
    expect(Object.getPrototypeOf(parsed)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).diyContent).toBeUndefined();
  });

  test('falls back to no drafts for a malformed container', () => {
    expect(parseStoredDiscussionDrafts('nope')).toEqual({});
    expect(parseStoredDiscussionDrafts(null)).toEqual({});
    expect(parseStoredDiscussionDrafts([validDraft])).toEqual({});
  });
});
