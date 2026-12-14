/** Both voices stay complete, data-driven, and free of claims the data cannot support. */
import {
  buildCopy,
  buildHazardFeedback,
  buildRhythmFeedback,
  resolveVoice,
  type Voice,
  type YearCopy,
} from './copy';
import { YEAR_IN_FORECASTING_FIXTURES, type YearInForecastingData } from './fixtures';
import { deriveYear } from './model';
import { getScenes } from './scenes';

const dense = YEAR_IN_FORECASTING_FIXTURES.dense;
const sparse = YEAR_IN_FORECASTING_FIXTURES.sparse;
const VOICES: Voice[] = ['playful', 'discussion'];
const DATASETS: Array<[string, YearInForecastingData]> = [
  ['dense', dense],
  ['sparse', sparse],
];

const collectStrings = (value: unknown, into: string[]): void => {
  if (typeof value === 'string') {
    into.push(value);
    return;
  }
  if (typeof value === 'function') {
    into.push((value as (format: 'story' | 'post') => string)('story'));
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((entry) => collectStrings(entry, into));
    return;
  }
  if (value && typeof value === 'object') {
    Object.values(value).forEach((entry) => collectStrings(entry, into));
  }
};

const copyFor = (voice: Voice, data: YearInForecastingData): YearCopy =>
  buildCopy(voice, data, deriveYear(data));

describe('voice resolution', () => {
  test('defaults to playful and switches only on explicit discussion', () => {
    expect(resolveVoice(null)).toBe('playful');
    expect(resolveVoice('playful')).toBe('playful');
    expect(resolveVoice('discussion')).toBe('discussion');
    expect(resolveVoice('DISCUSSION')).toBe('playful');
  });
});

describe.each(DATASETS)('%s data copy', (_name, data) => {
  test.each(VOICES)('%s voice fills every scene string that is shown', (voice) => {
    const copy = copyFor(voice, data);
    const derived = deriveYear(data);
    const presentScenes = getScenes(data);
    for (const scene of presentScenes) {
      expect(copy.sceneTitles[scene].length).toBeGreaterThan(0);
    }
    const sections: Array<[string, unknown]> = [
      ['cover', copy.cover],
      ['volume', copy.volume],
      ['rhythm', copy.rhythm],
      ['journey', copy.journey],
      ['split', copy.split],
      ['hazards', copy.hazards],
      ['graded', copy.graded],
      ['convective', copy.convective],
      ['title', copy.title],
      ['card', copy.card],
    ];
    for (const [scene, section] of sections) {
      if (!presentScenes.includes(scene as never)) continue;
      const sectionStrings: string[] = [];
      collectStrings(section, sectionStrings);
      expect(sectionStrings.length).toBeGreaterThan(4);
      expect(sectionStrings.every((text) => text.trim().length > 0)).toBe(true);
    }
    const chromeStrings: string[] = [];
    collectStrings({ chrome: copy.chrome, sceneTitles: copy.sceneTitles }, chromeStrings);
    expect(chromeStrings.every((text) => text.trim().length > 0)).toBe(true);
    expect(derived.type.title.length).toBeGreaterThan(0);
  });

  test.each(VOICES)('%s voice carries the data totals and never uses an em dash', (voice) => {
    const copy = copyFor(voice, data);
    const strings: string[] = [];
    collectStrings(copy, strings);
    const joined = strings.join(' ');
    expect(joined).toContain(String(data.forecastCount));
    expect(joined).toContain(String(data.forecastDays));
    expect(joined).not.toContain('—');
    expect(joined).not.toContain('–');
    expect(joined.toLowerCase()).not.toMatch(/hit rate|capture|upgrade|revision|accuracy/);
    expect(joined).not.toMatch(/Oklahoma|Texas|Kansas|Nebraska|Dakota|Plains|Rockies/);
  });
});

describe('voice-specific structure', () => {
  test('discussion voice uses forecast-discussion section markers', () => {
    const copy = copyFor('discussion', dense);
    for (const eyebrow of [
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
    ]) {
      expect(eyebrow).toMatch(/^\.[A-Z ]+\.\.\.$/);
    }
    expect(copy.cover.lede).toContain('Area forecast discussion');
  });

  test('playful voice avoids section markers and speaks directly', () => {
    const copy = copyFor('playful', dense);
    for (const eyebrow of [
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
    ]) {
      expect(eyebrow.startsWith('.')).toBe(false);
    }
    expect(copy.cover.lede).not.toContain('Area forecast discussion');
  });

  test('cover teases all three numbers instead of showing them', () => {
    for (const voice of VOICES) {
      const copy = copyFor(voice, dense);
      expect(copy.cover.teases).toEqual([
        { label: 'Forecasts', value: '??' },
        { label: 'Forecast days', value: '??' },
        { label: 'Longest streak', value: '??' },
      ]);
    }
  });

  test('dense copy quotes the derived shift distances and convective placeholder clearly', () => {
    const discussion = copyFor('discussion', dense);
    expect(discussion.split.heading).toBe('Two layers, one 1,110-mile shift');
    expect(discussion.split.body).toContain('about 1,110 miles');
    expect(discussion.split.body).toContain('within about 140 miles');
    expect(discussion.split.connector).toBe('about 1,110 miles apart');
    expect(discussion.convective.badge).toBe('Placeholder window');
    expect(discussion.convective.heading).toBe('28 of 48 forecasts fell in the March to June window');
    expect(discussion.convective.body).toContain('28 of 48 forecasts (58 percent)');
    expect(discussion.convective.body).toContain('4 in March, 8 in April, 9 in May and 7 in June');
    expect(discussion.convective.footnote).toContain('labelled stand-in');

    const playful = copyFor('playful', dense);
    expect(playful.convective.footnote).toContain('does not tag');
    expect(playful.journey.caption).toContain('31°N');
    expect(playful.journey.caption).toContain('45°N');
    expect(playful.graded.lede).toBe('Best graded day: May 19. Grade: A-. Hazard: hail.');
  });

  test('sparse copy says all three forecasts fell in the window and never mentions a grade or hazard guess', () => {
    const discussion = copyFor('discussion', sparse);
    expect(discussion.convective.heading).toBe('All 3 forecasts fell in the March to June window');
    expect(discussion.convective.body).toContain('1 in March and 2 in May');
    expect(discussion.convective.body).not.toContain('58');
    const playful = copyFor('playful', sparse);
    expect(playful.convective.heading).toBe('All 3 forecasts landed in spring\'s window');
    expect(playful.volume.heading).toBe('3 forecasts. 5 forecast days. A 1-day streak.');
  });
});

describe('guess feedback', () => {
  test('rhythm feedback congratulates a correct call, softens a miss, and handles a skip', () => {
    const densePeak = deriveYear(dense).peak;
    const sparsePeak = deriveYear(sparse).peak;
    if (!densePeak || !sparsePeak) throw new Error('fixtures must have a peak month');

    expect(buildRhythmFeedback('playful', densePeak, 4)).toBe(
      'Called it. May took it with 9 forecasts, with April next on 8.',
    );
    expect(buildRhythmFeedback('playful', densePeak, 0)).toBe(
      'Good try. May took it with 9 forecasts, with April next on 8.',
    );
    expect(buildRhythmFeedback('playful', densePeak, null)).toBe(
      'May took it with 9 forecasts, with April next on 8.',
    );
    expect(buildRhythmFeedback('discussion', densePeak, 4)).toBe(
      'May led the year with 9 outlooks, ahead of April with 8. Your call was right.',
    );
    expect(buildRhythmFeedback('discussion', densePeak, 2)).toBe(
      'May led the year with 9 outlooks, ahead of April with 8. Your call was March.',
    );
    expect(buildRhythmFeedback('playful', sparsePeak, 2)).toBe(
      'Good try. May took it with 2 forecasts, with March next on 1. The other 10 months stayed empty.',
    );
    expect(buildRhythmFeedback('discussion', sparsePeak, null)).toBe(
      'May led the year with 2 outlooks, ahead of March with 1. 10 months had no forecasts.',
    );
  });

  test('hazard feedback names the real leader and the visitor call', () => {
    const slices = deriveYear(dense).hazards;
    if (!slices) throw new Error('dense fixture must have hazard slices');

    expect(buildHazardFeedback('playful', slices, 'hail')).toBe(
      'Called it. Hail led your hazard mix with 42%.',
    );
    expect(buildHazardFeedback('playful', slices, 'wind')).toBe(
      'Good guess. Wind showed up at 31%, but hail led the pack with 42%.',
    );
    expect(buildHazardFeedback('discussion', slices, 'tornado')).toBe(
      'Hail led the mix at 42 percent, ahead of wind at 31 percent and tornado at 27 percent. Your call was tornado.',
    );
    expect(buildHazardFeedback('discussion', slices, null)).toBe(
      'Hail led the mix at 42 percent, ahead of wind at 31 percent and tornado at 27 percent.',
    );
  });
});
