/** The data cutoff for every number here, NOAA and community. It is fixed: never refresh past it. */
const DATA_CUTOFF = 'December 20, 2026';

export const GENERIC_YEAR_DATA = {
  year: 2026,
  throughDate: DATA_CUTOFF,
  source: 'NOAA Storm Prediction Center preliminary filtered storm reports',
  sourceUrl: 'https://www.spc.noaa.gov/climo/reports/',
  tornadoReports: 1617,
  windReports: 21512,
  hailReports: 5206,
  monthlyTornadoReports: [23, 55, 211, 306, 174, 399, 137, 100, 57, 56, 18, 81],
  biggestDays: [
    { date: 'Apr 17', count: 102 },
    { date: 'Jun 21', count: 70 },
    { date: 'Jun 11', count: 67 },
    { date: 'Mar 15', count: 58 },
    { date: 'Mar 11', count: 54 },
  ],
  communityAsOf: DATA_CUTOFF,
  community: {
    forecasters: 189,
    forecasts: 1723,
    discussions: 635,
    verificationSessions: 792,
  },
} as const;

/** Forecasts this calendar year needed before the personal recap replaces the generic one. */
export const PERSONAL_RECAP_MIN_FORECASTS = 3;

export const GENERIC_SCENES = ['cover', 'tornadoes', 'biggest-days', 'other-reports', 'community', 'nudge'] as const;
export type GenericSceneId = (typeof GENERIC_SCENES)[number];

export const GENERIC_SCENE_TITLES: Record<GenericSceneId, string> = {
  cover: '2026 in weather',
  tornadoes: 'Tornado reports so far',
  'biggest-days': 'Biggest days by tornado reports',
  'other-reports': 'Also reported',
  community: 'The GFC community so far',
  nudge: 'Your year starts here',
};

export const GENERIC_REPORT_SOURCE = `Source: ${GENERIC_YEAR_DATA.source}, through ${GENERIC_YEAR_DATA.throughDate}. Preliminary reports, not confirmed tornado counts.`;
