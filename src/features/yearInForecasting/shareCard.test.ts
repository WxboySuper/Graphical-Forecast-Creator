import { deriveYear } from './model';
import { YEAR_IN_FORECASTING_FIXTURES } from './fixtures';
import { buildShareCardModel, drawShareCard, type ShareCardModel } from './shareCard';

/** Draws one card format into a fake context and returns every string painted on it. */
const paintedText = (model: ShareCardModel, format: 'post' | 'story'): string[] => {
  const painted: string[] = [];
  const gradient = { addColorStop: jest.fn() };
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get: (target, key) => {
      if (key in target) return target[key];
      if (key === 'fillText') return (text: string) => painted.push(text);
      if (key === 'measureText') return (text: string) => ({ width: text.length * 8 });
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => gradient;
      return jest.fn();
    },
    set: (target, key, value) => {
      target[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  drawShareCard(ctx, model, format, null);
  return painted;
};

describe('share card grades', () => {
  beforeAll(() => {
    global.Path2D = class {} as unknown as typeof Path2D;
  });

  it.each(['post', 'story'] as const)('keeps saved grades on the %s card when the year has no hazard mix', (format) => {
    const data = {
      ...YEAR_IN_FORECASTING_FIXTURES.sparse,
      gradedForecasts: 2,
      bestGradedDay: { month: 4, day: 19, grade: 'A-', hazard: 'hail' as const },
    };
    const painted = paintedText(buildShareCardModel(data, deriveYear(data)), format);

    expect(painted).toContain('BEST GRADED DAY');
    expect(painted).toContain('A-');
    expect(painted).not.toContain('HAZARD MIX');
    expect(painted.join(' ')).not.toMatch(/graded days are recorded/);
  });
});


test('account-only cards label all-time totals and omit forecast types and empty month charts', () => {
  const data = { ...YEAR_IN_FORECASTING_FIXTURES.sparse, forecastCount: 0, forecastDays: 0, longestStreakDays: 0,
    forecastDates: [], months: Array.from({ length: 12 }, (_, month) => ({ month, forecasts: 0, focusCentre: null })),
    accountTotals: [{ label: 'Cloud saves', value: 26 }] };
  const model = buildShareCardModel(data, deriveYear(data));
  const painted = paintedText(model, 'post');
  expect(model.title).toBe('Your GFC record');
  expect(painted).toContain('ALL-TIME CLOUD SAVES');
  expect(painted).not.toContain('FORECASTS BY MONTH');
  expect(painted).not.toContain('Fresh on the Map');
  expect(painted).not.toContain('YOUR FORECASTER TYPE');
});
