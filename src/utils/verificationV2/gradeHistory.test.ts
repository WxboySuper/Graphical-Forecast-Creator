/**
 * Verification grade history tests. Verify grade history entries are ordered, normalized, and persisted.
 */
import {
  GRADE_HISTORY_LIMIT,
  accountScope,
  clearGradeHistory,
  loadGradeCards,
  loadGradeSnapshot,
  recordGradeResult,
} from './gradeHistory';
import { buildGradeCard } from './sources';
import { gradeForecast } from './gradeForecast';
import { circleContour, scatterReports, tornadoOutlook } from './testFixtures';
import type { GradeCard, GradeSnapshot } from '../../types/forecastGrade';

const scope = 'user:test';

const sampleCard = (overrides: Partial<GradeCard> = {}): GradeCard => ({
  id: `card-${Math.random().toString(36).slice(2)}`,
  createdAt: new Date().toISOString(),
  reportDate: '2026-05-01',
  formulaVersion: 'gfc-ver-4',
  grade: 82.4,
  letter: 'B',
  dataQuality: 'Good',
  productGrades: { tornado: 82.4 },
  sourceLabel: 'File + SPC',
  hasSnapshot: false,
  ...overrides,
});

const sampleSnapshot = (card: GradeCard): GradeSnapshot => ({
  card,
  package: {
    formulaVersion: 'gfc-ver-4',
    grade: 82.4,
    letter: 'B',
    products: [],
    dataQuality: 'Good',
    dataQualityReason: '',
    hasReports: true,
    generatedAt: '2026-05-01T00:00:00Z',
  },
  forecast: {} as GradeSnapshot['forecast'],
  reportDate: '2026-05-01',
});

beforeEach(() => {
  window.localStorage.clear();
});

describe('account scope', () => {
  test('signed-out sessions are never persisted', () => {
    expect(accountScope('signed-out')).toBeNull();
    expect(accountScope('free', 'abc')).toBe('user:abc');
    expect(accountScope('free')).toBeNull();
  });
});

describe('damaged grade history', () => {
  test('skips entries that are not cards', () => {
    localStorage.setItem('gfc-forecast-grade-cards-v1:user:damaged', JSON.stringify([null, 3, { id: 'ok' }]));
    expect(loadGradeCards('user:damaged')).toEqual([{ id: 'ok' }]);
  });
});

describe('grade history persistence', () => {
  test('prepends new runs and never rewrites earlier history', () => {
    recordGradeResult({ scope, card: sampleCard({ id: 'a', grade: 70 }) });
    recordGradeResult({ scope, card: sampleCard({ id: 'b', grade: 90 }) });

    const cards = loadGradeCards(scope);
    expect(cards.map((card) => card.id)).toEqual(['b', 'a']);
  });

  test('keeps every card inside the retention window while returning only the latest', () => {
    let returned: GradeCard[] = [];
    for (let index = 0; index < GRADE_HISTORY_LIMIT + 5; index += 1) {
      returned = recordGradeResult({ scope, card: sampleCard({ id: `card-${index}` }) });
    }
    expect(returned).toHaveLength(GRADE_HISTORY_LIMIT);
    expect(loadGradeCards(scope)).toHaveLength(GRADE_HISTORY_LIMIT + 5);
  });

  test('drops cards past the window, but never below the latest limit', () => {
    // Pinned so 500 days ago never lands in the kept year, 2026.
    jest.useFakeTimers().setSystemTime(new Date('2029-06-01T12:00:00.000Z'));
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    const stored = Array.from({ length: GRADE_HISTORY_LIMIT + 2 }, (_, index) =>
      sampleCard({ id: `old-${index}`, createdAt: daysAgo(500) }));
    stored.splice(GRADE_HISTORY_LIMIT, 0, sampleCard({ id: 'last-year', createdAt: daysAgo(390) }));
    window.localStorage.setItem(`gfc-forecast-grade-cards-v1:${scope}`, JSON.stringify(stored));

    recordGradeResult({ scope, card: sampleCard({ id: 'new' }) });

    const ids = loadGradeCards(scope).map((card) => card.id);
    expect(ids).toHaveLength(GRADE_HISTORY_LIMIT + 1);
    expect(ids).toContain('last-year');
    jest.useRealTimers();
    expect(ids).not.toContain('old-26');
  });

  test('holds the stored length when the longer list no longer fits', () => {
    for (let index = 0; index < GRADE_HISTORY_LIMIT + 5; index += 1) {
      recordGradeResult({ scope, card: sampleCard({ id: `card-${index}` }) });
    }
    const stored = loadGradeCards(scope).length;
    const realSetItem = Storage.prototype.setItem;
    const setItemSpy = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key: string, value: string) {
        if (JSON.parse(value).length > stored) throw new Error('Quota exceeded');
        realSetItem.call(this, key, value);
      });

    try {
      recordGradeResult({ scope, card: sampleCard({ id: 'newest' }) });
      const cards = loadGradeCards(scope);
      expect(cards).toHaveLength(stored);
      expect(cards[0].id).toBe('newest');
    } finally {
      setItemSpy.mockRestore();
    }
  });

  test('shrinks by size when a larger new card does not fit at the previous length', () => {
    for (let index = 0; index < GRADE_HISTORY_LIMIT + 5; index += 1) {
      recordGradeResult({ scope, card: sampleCard({ id: `card-${index}` }) });
    }
    const existing = loadGradeCards(scope);
    const bigCard = sampleCard({ id: 'newest', sourceLabel: 'x'.repeat(4000) });
    const fittingSize = JSON.stringify([bigCard, ...existing].slice(0, GRADE_HISTORY_LIMIT)).length;
    const realSetItem = Storage.prototype.setItem;
    const setItemSpy = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key: string, value: string) {
        if (key === `gfc-forecast-grade-cards-v1:${scope}` && value.length > fittingSize) {
          throw new Error('Quota exceeded');
        }
        realSetItem.call(this, key, value);
      });

    try {
      recordGradeResult({ scope, card: bigCard });
      const cards = loadGradeCards(scope);
      expect(cards).toHaveLength(GRADE_HISTORY_LIMIT);
      expect(cards[0].id).toBe('newest');
    } finally {
      setItemSpy.mockRestore();
    }
  });

  test('stores and restores premium snapshots and evicts them past the limit', () => {
    const card = sampleCard({ id: 'snap', hasSnapshot: true });
    const snapshot = sampleSnapshot(card);
    recordGradeResult({ scope, card, snapshot });
    expect(loadGradeSnapshot({ scope, cardId: 'snap' })).not.toBeNull();

    for (let index = 0; index < GRADE_HISTORY_LIMIT; index += 1) {
      recordGradeResult({ scope, card: sampleCard({ id: `filler-${index}` }) });
    }
    expect(loadGradeSnapshot({ scope, cardId: 'snap' })).toBeNull();
    expect(loadGradeCards(scope).find((entry) => entry.id === 'snap')?.hasSnapshot).toBe(false);
  });

  test('rejects snapshot entries that do not match the GradeSnapshot shape', () => {
    const card = sampleCard({ id: 'valid', hasSnapshot: true });
    window.localStorage.setItem(
      `gfc-forecast-grade-snapshot-v1:${scope}:valid`,
      JSON.stringify(sampleSnapshot(card)),
    );
    expect(loadGradeSnapshot({ scope, cardId: 'valid' })).not.toBeNull();

    const valid = sampleSnapshot(card);
    const tampered: Record<string, unknown>[] = [
      { ...valid, card: { id: 'tampered' } },
      { ...valid, package: { ...valid.package, products: 'not-an-array' } },
      { ...valid, package: { ...valid.package, products: [null] } },
      { ...valid, package: { ...valid.package, dataQuality: 7 } },
      { ...valid, forecast: 'not-an-object' },
      { ...valid, reportDate: 123 },
    ];

    tampered.forEach((snapshot, index) => {
      const cardId = `tampered-${index}`;
      window.localStorage.setItem(
        `gfc-forecast-grade-snapshot-v1:${scope}:${cardId}`,
        JSON.stringify(snapshot),
      );
      expect(loadGradeSnapshot({ scope, cardId })).toBeNull();
    });
  });

  test('validates the product rows used when reopening a snapshot', () => {
    const card = sampleCard({ id: 'product', hasSnapshot: true });
    const snapshot = sampleSnapshot(card);
    const component = { key: 'eventCapture', label: 'Event capture', weight: 35, detail: '', applicable: true, score: 80 };
    const product = { product: 'tornado', label: 'Tornado', grade: 80, letter: 'B', applicable: true, reportCount: 1, components: [component] };
    const key = `gfc-forecast-grade-snapshot-v1:${scope}:product`;
    const store = (entry: unknown) => window.localStorage.setItem(key, JSON.stringify({ ...snapshot, package: { ...snapshot.package, products: [entry] } }));

    store(product);
    expect(loadGradeSnapshot({ scope, cardId: 'product' })).not.toBeNull();
    store({ product: 'tornado', applicable: true });
    expect(loadGradeSnapshot({ scope, cardId: 'product' })).toBeNull();
    store({ ...product, components: [null] });
    expect(loadGradeSnapshot({ scope, cardId: 'product' })).toBeNull();
    store({ ...product, diagnostics: 'invalid' });
    expect(loadGradeSnapshot({ scope, cardId: 'product' })).toBeNull();
  });

  test('flips hasSnapshot to false on the returned card when the snapshot write fails', () => {
    const card = sampleCard({ id: 'quota', hasSnapshot: true });
    const snapshot = sampleSnapshot(card);
    const setItemSpy = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation((key: string) => {
        if (key.startsWith('gfc-forecast-grade-snapshot-v1:')) {
          throw new Error('Quota exceeded');
        }
        return undefined;
      });

    try {
      const returned = recordGradeResult({ scope, card, snapshot });
      expect(returned[0].hasSnapshot).toBe(false);
    } finally {
      setItemSpy.mockRestore();
    }
  });

  test('does not evict snapshots when the card-list write fails', () => {
    const card = sampleCard({ id: 'a', hasSnapshot: true });
    const snapshot = sampleSnapshot(card);
    recordGradeResult({ scope, card, snapshot });
    expect(loadGradeSnapshot({ scope, cardId: 'a' })).not.toBeNull();

    const setItemSpy = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation((key: string) => {
        if (key.startsWith('gfc-forecast-grade-cards-v1:')) {
          throw new Error('Quota exceeded');
        }
        return undefined;
      });

    try {
      // First filler run fails to persist its card list, so the prior snapshot must remain.
      recordGradeResult({ scope, card: sampleCard({ id: 'b' }) });
      expect(loadGradeSnapshot({ scope, cardId: 'a' })).not.toBeNull();
    } finally {
      setItemSpy.mockRestore();
    }
  });

  test('clears history', () => {
    recordGradeResult({ scope, card: sampleCard({ id: 'x' }) });
    clearGradeHistory(scope);
    expect(loadGradeCards(scope)).toHaveLength(0);
  });
});

describe('buildGradeCard', () => {
  test('distills a package grade into a trend card', () => {
    const outlooks = tornadoOutlook('15%', circleContour(-97, 37, 90));
    const pkg = gradeForecast({ outlooks, reports: scatterReports('tornado', -97, 37, 10, 0.4) });
    const card = buildGradeCard(pkg, { reportDate: '2026-05-01', sourceLabel: 'File + SPC', hasSnapshot: false });

    expect(card.formulaVersion).toBe('gfc-ver-4');
    expect(card.productGrades.tornado).toBe(pkg.products.find((p) => p.product === 'tornado')?.grade ?? null);
    expect(card.reportDate).toBe('2026-05-01');
  });
});