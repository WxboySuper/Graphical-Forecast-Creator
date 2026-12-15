import { createExampleDoc, isEmptyDoc } from './winterModel';
import {
  WINTER_STORAGE_KEY,
  loadWinterDoc,
  parseStoredDoc,
  saveWinterDoc,
} from './winterPersistence';

describe('winter persistence', () => {
  beforeEach(() => {
    window.localStorage.clear();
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
});
