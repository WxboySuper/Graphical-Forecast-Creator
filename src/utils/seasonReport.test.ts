import { buildSeasonReport } from './seasonReport';
import type { SavedCycle } from '../store/forecastSlice';

const savedCycle = (id: string, cycleDate: string, data: Record<string, Map<string, unknown[]>>): SavedCycle => ({
  id,
  timestamp: `${cycleDate}T12:00:00Z`,
  cycleDate,
  label: 'Private label should stay private',
  workspaceId: 'severe',
  stats: { forecastDays: 1, totalOutlooks: 0, totalFeatures: 0 },
  forecastCycle: {
    cycleDate,
    currentDay: 1,
    days: {
      1: {
        day: 1,
        data,
        metadata: { issueDate: cycleDate, validDate: cycleDate, issuanceTime: '1200', createdAt: cycleDate, lastModified: cycleDate },
      },
    },
  },
});

describe('buildSeasonReport', () => {
  test('summarizes only valid saved cycles in the year through today and exposes no identifiers', () => {
    const summary = buildSeasonReport([
      savedCycle('private-id', '2026-01-02', { tornado: new Map([['2%', []]]), hail: new Map([['5%', []]]) }),
      savedCycle('later-id', '2026-12-05', { wind: new Map([['15%', []]]) }),
      savedCycle('prior-year', '2025-12-31', { tornado: new Map([['2%', []]]) }),
      savedCycle('invalid', '2026-02-30', { tornado: new Map([['2%', []]]) }),
    ], 2026, new Date(2026, 11, 2, 12));

    expect(summary).toEqual({
      year: 2026,
      throughDate: '2026-12-02',
      forecastCount: 1,
      forecastDays: 1,
      outlookCount: 2,
      hazards: [
        { key: 'tornado', label: 'Tornado', count: 1 },
        { key: 'hail', label: 'Hail', count: 1 },
      ],
    });
    expect(JSON.stringify(summary)).not.toContain('private-id');
    expect(JSON.stringify(summary)).not.toContain('Private label');
  });

  test('returns an honest empty summary when no saved forecast is available', () => {
    expect(buildSeasonReport([], 2026, new Date(2026, 11, 2, 12))).toMatchObject({
      forecastCount: 0,
      forecastDays: 0,
      outlookCount: 0,
      hazards: [],
      throughDate: '2026-12-02',
    });
  });
});
