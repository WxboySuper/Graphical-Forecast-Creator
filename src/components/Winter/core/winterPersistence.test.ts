import { createExampleDoc, isEmptyDoc } from './winterModel';
import {
  WINTER_STORAGE_KEY,
  getWinterStorageKey,
  loadWinterDoc,
  parseStoredDoc,
  saveWinterDoc,
} from './winterPersistence';

describe('winter persistence', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('starts from an empty forecast on a first visit instead of auto-loading the sample storm', () => {
    const doc = loadWinterDoc();
    expect(isEmptyDoc(doc)).toBe(true);
    expect(doc.windows).toHaveLength(0);
    expect(doc.layers).toHaveLength(0);
  });

  it('saves and restores a forecast round trip', () => {
    const sample = createExampleDoc();
    expect(saveWinterDoc(sample)).toBe(true);
    const loaded = loadWinterDoc();
    expect(loaded.title).toBe(sample.title);
    expect(loaded.windows).toHaveLength(sample.windows.length);
    expect(loaded.areas).toHaveLength(sample.areas.length);
  });

  it('falls back to an empty forecast when stored data is malformed or belongs to another shape', () => {
    window.localStorage.setItem(WINTER_STORAGE_KEY, '{not json');
    expect(isEmptyDoc(loadWinterDoc())).toBe(true);

    window.localStorage.setItem(WINTER_STORAGE_KEY, JSON.stringify({ windows: [], layers: 'bad' }));
    expect(isEmptyDoc(loadWinterDoc())).toBe(true);

    expect(parseStoredDoc(null)).toBeNull();
    expect(parseStoredDoc('{"windows":[],"layers":[]}')).not.toBeNull();
  });

  it('keeps a per-tab recovery copy when local storage write fails', () => {
    const sample = { ...createExampleDoc(), title: 'Recovered draft' };
    const originalSetItem = Storage.prototype.setItem;
    const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (this === window.localStorage) throw new Error('quota');
      originalSetItem.call(this, key, value);
    });
    expect(saveWinterDoc(sample)).toBe(false);
    expect(loadWinterDoc().title).toBe('Recovered draft');
    setItem.mockRestore();
  });

  it('keeps stored entry ids stable so saved envelopes stay aligned', () => {
    const sample = createExampleDoc();
    expect(saveWinterDoc(sample)).toBe(true);
    const loaded = loadWinterDoc();
    expect(loaded.windows.map((window) => window.id)).toEqual(sample.windows.map((window) => window.id));
    expect(loaded.layers.map((layer) => layer.id)).toEqual(sample.layers.map((layer) => layer.id));
    expect(loaded.areas.map((area) => area.id)).toEqual(sample.areas.map((area) => area.id));
    expect(loaded.areas[0].windowId).toBe(sample.areas[0].windowId);
    expect(loaded.areas[0].layerId).toBe(sample.areas[0].layerId);
    expect(loaded.areas[0].categoryId).toBe(sample.areas[0].categoryId);
  });

  it('keeps each signed-in account draft separate from anonymous and other accounts', () => {
    const first = { ...createExampleDoc(), title: 'Account A draft' };
    const second = { ...createExampleDoc(), title: 'Account B draft' };
    expect(getWinterStorageKey('user-a')).not.toBe(WINTER_STORAGE_KEY);
    expect(getWinterStorageKey('user-a')).not.toBe(getWinterStorageKey('user-b'));
    expect(saveWinterDoc(first, 'user-a')).toBe(true);
    expect(saveWinterDoc(second, 'user-b')).toBe(true);
    expect(loadWinterDoc('user-a').title).toBe('Account A draft');
    expect(loadWinterDoc('user-b').title).toBe('Account B draft');
    expect(isEmptyDoc(loadWinterDoc())).toBe(true);
  });
});
