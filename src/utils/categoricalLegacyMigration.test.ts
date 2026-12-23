import type { Feature, Polygon } from 'geojson';
import type { DayType, ForecastCycle, OutlookData } from '../types/outlooks';
import {
  hasProbabilisticSource,
  migrateLegacyGeneratedCategorical,
  migrateLegacyGeneratedOutlook,
} from './categoricalLegacyMigration';

const polygon = (id: string, properties: Record<string, unknown>): Feature<Polygon> => ({
  type: 'Feature',
  id,
  geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
  properties,
});

const generated = (id: string) => polygon(id, { outlookType: 'categorical', probability: 'MRGL', derivedFrom: 'auto-generated' });
const tornadoSource = () => polygon('source', { outlookType: 'tornado', probability: '30%' });

describe('hasProbabilisticSource', () => {
  test('Day 1 and Day 2 read tornado, wind and hail', () => {
    expect(hasProbabilisticSource({ wind: new Map([['15%', []]]) } as OutlookData, 2)).toBe(true);
    expect(hasProbabilisticSource({ tornado: new Map() } as OutlookData, 1)).toBe(false);
  });

  test('Day 3 reads totalSevere only, and Day 4-8 never have a source', () => {
    expect(hasProbabilisticSource({ tornado: new Map([['30%', [tornadoSource()]]]) } as OutlookData, 3)).toBe(false);
    expect(hasProbabilisticSource({ totalSevere: new Map([['30%', [tornadoSource()]]]) } as OutlookData, 3)).toBe(true);
    expect(hasProbabilisticSource({ tornado: new Map([['30%', [tornadoSource()]]]) } as OutlookData, 5)).toBe(false);
  });
});

describe('migrateLegacyGeneratedOutlook', () => {
  test('drops the generated marker on a day with no probabilistic source and keeps other provenance', () => {
    const data: OutlookData = {
      categorical: new Map([['MRGL', [generated('gen'), polygon('copied', { outlookType: 'categorical', probability: 'MRGL', derivedFrom: 'copied' }), polygon('manual', { outlookType: 'categorical', probability: 'MRGL' })]]]),
    };

    const migrated = migrateLegacyGeneratedOutlook(data, 3);

    const [gen, copied, manual] = migrated.categorical?.get('MRGL') ?? [];
    expect(gen?.id).toBe('gen');
    expect(gen?.properties?.derivedFrom).toBeUndefined();
    expect(copied?.properties?.derivedFrom).toBe('copied');
    expect(manual?.properties?.derivedFrom).toBeUndefined();
  });

  test('keeps the marker on a day that has a probabilistic source, so derivation can still own it', () => {
    const data: OutlookData = {
      tornado: new Map([['30%', [tornadoSource()]]]),
      categorical: new Map([['MRGL', [generated('gen')]]]),
    };

    expect(migrateLegacyGeneratedOutlook(data, 1)).toBe(data);
  });

  test('returns the same object when there is nothing to migrate', () => {
    const data: OutlookData = { categorical: new Map([['MRGL', [polygon('manual', { outlookType: 'categorical', probability: 'MRGL' })]]]) };

    expect(migrateLegacyGeneratedOutlook(data, 2)).toBe(data);
  });

  test('does not mutate the input feature', () => {
    const gen = generated('gen');
    const data: OutlookData = { categorical: new Map([['MRGL', [gen]]]) };

    migrateLegacyGeneratedOutlook(data, 4);

    expect(gen.properties?.derivedFrom).toBe('auto-generated');
  });

  test('tolerates a day without categorical data', () => {
    const data: OutlookData = {};

    expect(migrateLegacyGeneratedOutlook(data, 1)).toBe(data);
  });
});

describe('migrateLegacyGeneratedCategorical', () => {
  const markersOn = (cycle: ForecastCycle, day: DayType) =>
    (cycle.days[day]?.data.categorical?.get('MRGL') ?? []).map((feature) => feature.properties?.derivedFrom);

  const cycleWith = (days: Partial<Record<DayType, OutlookData>>): ForecastCycle => ({
    currentDay: 1,
    cycleDate: '2026-12-22',
    days: Object.fromEntries(Object.entries(days).map(([day, data]) => [day, {
      data,
      metadata: { lastModified: '2026-12-22T12:00:00.000Z' },
    }])),
  } as unknown as ForecastCycle);

  test('migrates a day with no source and keeps the marker on a day with a source', () => {
    const cycle = cycleWith({
      1: { tornado: new Map([['30%', [tornadoSource()]]]), categorical: new Map([['MRGL', [generated('day1-source')]]]) },
      3: { categorical: new Map([['MRGL', [generated('day3-copy')]]]) },
    });

    const migrated = migrateLegacyGeneratedCategorical(cycle);

    expect(markersOn(migrated, 1)).toEqual(['auto-generated']);
    expect(markersOn(migrated, 3)).toEqual([undefined]);
  });

  test('leaves the rest of the cycle unchanged', () => {
    const cycle = cycleWith({
      3: { categorical: new Map([['MRGL', [generated('day3-copy')]]]) },
    });

    const migrated = migrateLegacyGeneratedCategorical(cycle);

    expect(migrated.currentDay).toBe(1);
    expect(migrated.cycleDate).toBe('2026-12-22');
  });

  test('returns the same cycle when no day has a generated marker to drop', () => {
    const cycle = cycleWith({ 2: { tornado: new Map([['30%', [tornadoSource()]]]) } });

    expect(migrateLegacyGeneratedCategorical(cycle)).toBe(cycle);
  });
});
