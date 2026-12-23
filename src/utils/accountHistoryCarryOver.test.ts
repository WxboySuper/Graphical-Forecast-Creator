import { accountScope, loadGradeCards } from './verificationV2/gradeHistory';
import { getForecastLedgerStorageKey, loadForecastLedger } from './forecastLedger';
import { getCycleHistoryStorageKey } from './cycleHistoryPersistence';
import { carryOverAccountHistory, HISTORY_CARRIED_OVER_EVENT } from './accountHistoryCarryOver';

const OLD = 'firebaseOldUid';
const NEW = 'user_clerkNew';

const entry = (date: string, savedAt = `${date}T12:00:00.000Z`) => ({
  date, savedAt, workspaceId: 'severe', days: { 1: { outlooks: 1, hazards: { tornado: null } } },
});
const card = (id: string, createdAt: string) => ({ id, createdAt });
const cycle = (id: string) => ({ id, timestamp: '2026-05-01T12:00:00.000Z', cycleDate: '2026-05-01' });
const put = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));
const read = (key: string) => JSON.parse(localStorage.getItem(key) ?? 'null');
const cardsKey = (uid: string) => `gfc-forecast-grade-cards-v1:user:${uid}`;

describe('carrying saved history over to a new account id', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => jest.restoreAllMocks());

  test('the new account reads the ledger, grade cards, snapshots and saved cycles of the old one', () => {
    put(getForecastLedgerStorageKey(OLD), [entry('2026-05-01'), entry('2026-05-02')]);
    put(cardsKey(OLD), [card('a', '2026-05-03T00:00:00.000Z')]);
    put(`gfc-forecast-grade-snapshot-v1:user:${OLD}:a`, { id: 'a' });
    put(getCycleHistoryStorageKey(OLD), { cycles: [cycle('c1')] });
    put('gfc-cycle-history-claim', OLD);
    localStorage.setItem('gfc-cycle-history-claim', OLD);
    const announced = jest.fn();
    window.addEventListener(HISTORY_CARRIED_OVER_EVENT, announced);

    carryOverAccountHistory(OLD, NEW);
    window.removeEventListener(HISTORY_CARRIED_OVER_EVENT, announced);

    expect(loadForecastLedger(NEW).map((item) => item.date)).toEqual(['2026-05-01', '2026-05-02']);
    expect(loadGradeCards(accountScope('free', NEW)).map((item) => item.id)).toEqual(['a']);
    expect(read(`gfc-forecast-grade-snapshot-v1:user:${NEW}:a`)).toEqual({ id: 'a' });
    expect(read(getCycleHistoryStorageKey(NEW)).cycles).toHaveLength(1);
    expect(localStorage.getItem('gfc-cycle-history-claim')).toBe(NEW);
    expect(loadForecastLedger(OLD)).toHaveLength(2);
    expect(announced).toHaveBeenCalledTimes(1);
  });

  test('merges with anything already saved under the new account', () => {
    put(getForecastLedgerStorageKey(OLD), [entry('2026-05-01')]);
    put(getForecastLedgerStorageKey(NEW), [entry('2026-06-01')]);
    put(cardsKey(OLD), [card('a', '2026-05-03T00:00:00.000Z')]);
    put(cardsKey(NEW), [card('b', '2026-06-03T00:00:00.000Z')]);
    put(getCycleHistoryStorageKey(OLD), { cycles: [cycle('c1')] });
    put(getCycleHistoryStorageKey(NEW), { cycles: [cycle('c2')] });

    carryOverAccountHistory(OLD, NEW);

    expect(loadForecastLedger(NEW).map((item) => item.date).sort()).toEqual(['2026-05-01', '2026-06-01']);
    expect(loadGradeCards(accountScope('free', NEW)).map((item) => item.id)).toEqual(['b', 'a']);
    expect(read(getCycleHistoryStorageKey(NEW)).cycles.map((item: { id: string }) => item.id)).toEqual(['c1', 'c2']);
  });

  test('keeps older plain-list cycle history and adds up lifetime totals', () => {
    put(getCycleHistoryStorageKey(OLD), [cycle('c1')]);
    put(getCycleHistoryStorageKey(NEW), { cycles: [cycle('c2')], lifetimeCycleStats: { totalCyclesMade: 5, totalForecastsMade: 7 } });

    carryOverAccountHistory(OLD, NEW);

    const merged = read(getCycleHistoryStorageKey(NEW));
    expect(merged.cycles.map((item: { id: string }) => item.id)).toEqual(['c1', 'c2']);
    expect(merged.lifetimeCycleStats).toEqual({ totalCyclesMade: 6, totalForecastsMade: 7 });
  });

  test('runs once, so history deleted afterwards does not come back', () => {
    put(getForecastLedgerStorageKey(OLD), [entry('2026-05-01')]);
    carryOverAccountHistory(OLD, NEW);
    put(getForecastLedgerStorageKey(NEW), []);

    carryOverAccountHistory(OLD, NEW);

    expect(loadForecastLedger(NEW)).toEqual([]);
  });

  test('tries again next time when storage is full', () => {
    put(getForecastLedgerStorageKey(OLD), [entry('2026-05-01')]);
    const spy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(() => carryOverAccountHistory(OLD, NEW)).not.toThrow();
    spy.mockRestore();

    carryOverAccountHistory(OLD, NEW);

    expect(loadForecastLedger(NEW)).toHaveLength(1);
  });

  test('never adds totals twice when recording the copy fails', () => {
    put(getCycleHistoryStorageKey(OLD), { cycles: [cycle('c1')], lifetimeCycleStats: { totalCyclesMade: 4, totalForecastsMade: 4 } });
    put(getCycleHistoryStorageKey(NEW), { cycles: [], lifetimeCycleStats: { totalCyclesMade: 1, totalForecastsMade: 1 } });
    const write = Storage.prototype.setItem;
    const spy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key.startsWith('gfc-history-carried-over')) throw new Error('quota');
      write.call(this, key, value);
    });
    carryOverAccountHistory(OLD, NEW);
    spy.mockRestore();

    carryOverAccountHistory(OLD, NEW);

    expect(read(getCycleHistoryStorageKey(NEW)).lifetimeCycleStats.totalCyclesMade).toBe(5);
  });

  test('leaves other accounts alone', () => {
    put(getForecastLedgerStorageKey('someoneElse'), [entry('2026-05-01')]);
    carryOverAccountHistory(OLD, NEW);
    expect(loadForecastLedger(NEW)).toEqual([]);
  });
});
