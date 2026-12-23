/** Both voices stay complete, data-driven, and free of claims the data cannot support. */
import {
  buildCopy,
  buildHazardFeedback,
  buildRhythmFeedback,
  resolveVoice,
  type Voice,
  type YearCopy,
} from './copy';
import type { HazardSlice } from './derive';
import { YEAR_IN_FORECASTING_FIXTURES, type YearInForecastingData } from './fixtures';
import { deriveYear } from './model';
import { getScenes } from './scenes';

const dense = YEAR_IN_FORECASTING_FIXTURES.dense;
const sparse = YEAR_IN_FORECASTING_FIXTURES.sparse;
const VOICES: Voice[] = ['playful', 'discussion'];

const copyFor = ({ voice, data }: { voice: Voice; data: YearInForecastingData }): YearCopy =>
  buildCopy({ voice, data, derived: deriveYear(data) });

const collectStrings = ({ value, into }: { value: unknown; into: string[] }): void => {
  if (typeof value === 'string') {
    into.push(value);
    return;
  }
  if (typeof value === 'function') {
    into.push((value as (format: 'story' | 'post') => string)('story'));
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((entry) => collectStrings({ value: entry, into }));
    return;
  }
  if (value && typeof value === 'object') {
    Object.values(value).forEach((entry) => collectStrings({ value: entry, into }));
  }
};

const allStringsOf = ({ copy }: { copy: YearCopy }): string[] => {
  const strings: string[] = [];
  collectStrings({ value: copy, into: strings });
  return strings;
};

const eyebrowsOf = ({ copy }: { copy: YearCopy }): string[] => [
  copy.cover.eyebrow,
  copy.volume.eyebrow,
  copy.rhythm.eyebrow,
  copy.journey.eyebrow,
  copy.split.eyebrow,
  copy.hazards.eyebrow,
  copy.graded.eyebrow,
  copy.convective.eyebrow,
  copy.title.eyebrow,
  copy.card.eyebrow,
];

const COPY_SECTIONS: Array<[keyof YearCopy, string]> = [
  ['cover', 'cover'],
  ['volume', 'volume'],
  ['rhythm', 'rhythm'],
  ['journey', 'journey'],
  ['split', 'split'],
  ['hazards', 'hazards'],
  ['graded', 'graded'],
  ['convective', 'convective'],
  ['title', 'title'],
  ['card', 'card'],
];

const sectionStrings = ({ copy, scene }: { copy: YearCopy; scene: string }): string[] => {
  const strings: string[] = [];
  collectStrings({ value: copy[scene as keyof YearCopy], into: strings });
  return strings;
};

describe('voice resolution', () => {
  test('defaults to playful and switches only on explicit discussion', () => {
    expect(resolveVoice(null)).toBe('playful');
    expect(resolveVoice('playful')).toBe('playful');
    expect(resolveVoice('discussion')).toBe('discussion');
    expect(resolveVoice('DISCUSSION')).toBe('playful');
  });
});

describe.each([
  { name: 'dense', data: dense },
  { name: 'sparse', data: sparse },
])('$name data copy', ({ data }) => {
  test.each(VOICES)('%s voice fills every scene string that is shown', (voice) => {
    const copy = copyFor({ voice, data });
    const presentScenes = getScenes(data);
    presentScenes.forEach((scene) => expect(copy.sceneTitles[scene].length).toBeGreaterThan(0));
    COPY_SECTIONS.forEach(([key, scene]) => {
      if (!presentScenes.includes(scene as never)) return;
      const strings = sectionStrings({ copy, scene: key });
      expect(strings.length).toBeGreaterThan(4);
      expect(strings.every((text) => text.trim().length > 0)).toBe(true);
    });
    const chromeStrings: string[] = [];
    collectStrings({ value: { chrome: copy.chrome, sceneTitles: copy.sceneTitles }, into: chromeStrings });
    expect(chromeStrings.every((text) => text.trim().length > 0)).toBe(true);
  });

  test.each(VOICES)('%s voice carries the data totals and never uses an em dash', (voice) => {
    const copy = copyFor({ voice, data });
    const joined = allStringsOf({ copy }).join(' ');
    expect(joined).toContain(String(data.forecastCount));
    expect(joined).toContain(String(data.forecastDays));
    expect(joined).not.toMatch(/[—–]/);
    expect(joined.toLowerCase()).not.toMatch(/hit rate|capture|upgrade|revision|accuracy/);
    expect(joined).not.toMatch(/Oklahoma|Texas|Kansas|Nebraska|Dakota|Plains|Rockies/);
  });
});

describe('voice-specific structure', () => {
  test('discussion voice uses forecast-discussion section markers', () => {
    const copy = copyFor({ voice: 'discussion', data: dense });
    eyebrowsOf({ copy }).forEach((eyebrow) => expect(eyebrow).toMatch(/^\.[A-Z ]+\.\.\.$/));
    expect(copy.cover.lede).toContain('Area forecast discussion');
  });

  test('playful voice avoids section markers and speaks directly', () => {
    const copy = copyFor({ voice: 'playful', data: dense });
    eyebrowsOf({ copy }).forEach((eyebrow) => expect(eyebrow.startsWith('.')).toBe(false));
    expect(copy.cover.lede).not.toContain('Area forecast discussion');
  });

  test('cover teases all three numbers instead of showing them', () => {
    VOICES.forEach((voice) => {
      const copy = copyFor({ voice, data: dense });
      expect(copy.cover.teases).toEqual([
        { label: 'Forecasts', value: '??' },
        { label: 'Forecast days', value: '??' },
        { label: 'Longest streak', value: '??' },
      ]);
    });
  });

  test('dense discussion copy quotes the derived shift distances and April to July window', () => {
    const discussion = copyFor({ voice: 'discussion', data: dense });
    expect(discussion.split.heading).toBe('Two layers, one 1,110-mile shift');
    expect(discussion.split.body).toContain('about 1,110 miles');
    expect(discussion.split.body).toContain('within about 140 miles');
    expect(discussion.split.connector).toBe('about 1,110 miles apart');
    expect(discussion.convective.windowLabel).toBe('April to July');
    expect(discussion.convective.heading).toBe('27 of 48 forecasts fell in the April to July window');
    expect(discussion.convective.body).toContain('27 of 48 forecasts (56 percent)');
    expect(discussion.convective.body).toContain('8 in April, 9 in May, 7 in June and 3 in July');
    expect(discussion.convective.footnote).toContain('April to July');
    expect(discussion.convective.footnote).toBe('Convective season here means April to July.');
    expect(JSON.stringify(discussion.convective)).not.toMatch(/placeholder|stand/i);
  });

  test('dense playful copy keeps the journey coordinates and graded day', () => {
    const playful = copyFor({ voice: 'playful', data: dense });
    expect(playful.convective.windowLabel).toBe('April to July');
    expect(playful.convective.heading).toBe('27 of 48 forecasts landed in the April to July window');
    expect(playful.convective.eyebrow).toBe('Convective season');
    expect(JSON.stringify(playful.convective)).not.toMatch(/placeholder|sort of|stand/i);
    expect(playful.journey.caption).toContain('31°N');
    expect(playful.journey.caption).toContain('45°N');
    expect(playful.graded.lede).toBe('Best graded day: May 19. Grade: A-. Hazard: hail.');
  });

  test('sparse copy reports only the forecasts inside the window and never mentions a grade', () => {
    const discussion = copyFor({ voice: 'discussion', data: sparse });
    expect(discussion.convective.heading).toBe('2 of 3 forecasts fell in the April to July window');
    expect(discussion.convective.body).toContain('2 of 3 forecasts (67 percent)');
    expect(discussion.convective.body).toContain('2 in May');
    expect(discussion.convective.body).not.toContain('March');
    const playful = copyFor({ voice: 'playful', data: sparse });
    expect(playful.convective.heading).toBe('2 of 3 forecasts landed in the April to July window');
    expect(playful.volume.heading).toBe('3 forecasts. 5 forecast days. A 1-day streak.');
  });

  test.each(VOICES)('%s convective copy stays complete when the window has no forecasts', (voice) => {
    const outsideWindow = {
      ...dense,
      months: dense.months.map((month) =>
        month.month >= 3 && month.month <= 6 ? { ...month, forecasts: 0, focusCentre: null } : month,
      ),
    };
    const copy = copyFor({ voice, data: outsideWindow });
    expect(copy.convective.body).not.toMatch(/:\s*\./);
    expect(copy.convective.body).toMatch(/0 (?:of your 48|of 48) forecasts/);
  });

  test('year and partial focus-centre counts flow through discussion copy', () => {
    const priorYear = { ...dense, year: 2025 };
    const priorCopy = copyFor({ voice: 'discussion', data: priorYear });
    expect(priorCopy.cover.year).toBe('2025');
    expect(priorCopy.cover.lede).toContain('Area forecast discussion for 2025.');
    expect(priorCopy.title.kicker).toBe('Issued for 2025');

    const partial = {
      ...dense,
      months: dense.months.map((month, index) => ({
        ...month,
        forecasts: index < 3 ? month.forecasts : 0,
        focusCentre: index < 3 ? month.focusCentre : null,
      })),
    };
    const partialCopy = copyFor({ voice: 'discussion', data: partial });
    expect(partialCopy.journey.done).toBe('3 centres, one loop.');
  });
});

const DENSE_PEAK = deriveYear(dense).peak;
const SPARSE_PEAK = deriveYear(sparse).peak;
const HAZARD_SLICES = deriveYear(dense).hazards;

describe('guess feedback', () => {
  test.each([
    ['playful', DENSE_PEAK, 4, 'Called it. May took it with 9 forecasts, with April next on 8.'],
    ['playful', DENSE_PEAK, 0, 'Good try. May took it with 9 forecasts, with April next on 8.'],
    ['playful', DENSE_PEAK, null, 'May took it with 9 forecasts, with April next on 8.'],
    ['discussion', DENSE_PEAK, 4, 'May led the year with 9 outlooks, ahead of April with 8. Your call was right.'],
    ['discussion', DENSE_PEAK, 2, 'May led the year with 9 outlooks, ahead of April with 8. Your call was March.'],
    ['playful', SPARSE_PEAK, 2, 'Good try. May took it with 2 forecasts, with March next on 1. The other 10 months stayed empty.'],
    ['discussion', SPARSE_PEAK, null, 'May led the year with 2 outlooks, ahead of March with 1. 10 months had no forecasts.'],
  ] as Array<[Voice, typeof DENSE_PEAK, number | null, string]>)(
    'rhythm feedback (%s, guess %s)',
    (voice, peak, guessedMonth, expected) => {
      if (!peak) throw new Error('fixtures must have a peak month');
      expect(buildRhythmFeedback({ voice, peak, guessedMonth })).toBe(expected);
    },
  );

  test.each([
    ['playful', 'hail', 'Called it. Hail led your hazard mix with 42%.'],
    ['playful', 'wind', 'Good guess. Wind showed up at 31%, but hail led the pack with 42%.'],
    [
      'discussion',
      'tornado',
      'Hail led the mix at 42 percent, ahead of wind at 31 percent and tornado at 27 percent. Your call was tornado.',
    ],
    [
      'discussion',
      null,
      'Hail led the mix at 42 percent, ahead of wind at 31 percent and tornado at 27 percent.',
    ],
  ] as Array<[Voice, string | null, string]>)('hazard feedback (%s, guess %s)', (voice, guessed, expected) => {
    if (!HAZARD_SLICES) throw new Error('dense fixture must have hazard slices');
    expect(buildHazardFeedback({ voice, slices: HAZARD_SLICES, guessed })).toBe(expected);
  });

  test('tied top hazards share the lead in both voices and accept either guess', () => {
    const tiedSlices: HazardSlice[] = [
      { key: 'hail', share: 50 },
      { key: 'wind', share: 50 },
      { key: 'tornado', share: 0 },
    ];
    const playful = buildHazardFeedback({ voice: 'playful', slices: tiedSlices, guessed: 'wind' });
    const discussion = buildHazardFeedback({ voice: 'discussion', slices: tiedSlices, guessed: 'wind' });
    expect(playful).toMatch(/called it.*hail and wind.*50%/i);
    expect(discussion).toMatch(/hail and wind shared the lead.*your call was right/i);
  });
});

test.each(['discussion', 'playful'] as const)('%s graded heading is singular for one graded forecast', (voice) => {
  const { graded } = copyFor({ voice, data: { ...dense, gradedForecasts: 1 } });
  expect(graded.heading).toMatch(/^1 forecast (was|got)/);
});

test('playful convective body reads as English when every forecast is in the window', () => {
  const { convective } = copyFor({ voice: 'playful', data: { ...dense, forecastCount: 27 } });
  expect(convective.body).toMatch(/^All 27 forecasts landed in the April to July window: /);
});
