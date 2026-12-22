import { isWinterCategory } from './winterValidation';

describe('isWinterCategory', () => {
  it('keeps a saved probability range outside 0-100 or inverted so older drafts still load', () => {
    const saved = { id: 'c1', label: 'Overflow', color: '#38bdf8', minAmount: 150, maxAmount: -20 };
    expect(isWinterCategory(saved)).toBe(true);
    expect(isWinterCategory({ ...saved, minAmount: 80, maxAmount: 20 })).toBe(true);
  });
});
