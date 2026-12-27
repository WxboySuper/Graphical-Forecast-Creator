import { SHIFT_LETTERS, SHIFT_WORD_WIDTH } from './shiftLettering';

describe('SHIFT lettering geometry', () => {
  it('keeps the I as a narrow chamfered bar and spaces all five letters', () => {
    const letters = SHIFT_LETTERS;
    const i = letters.find((letter) => letter.char === 'I');

    expect(i).toBeDefined();
    expect(i?.width).toBe(22);
    expect(i?.path).toBe('M6 0 H16 L22 6 V114 L16 120 H6 L0 114 V6 Z');
    expect(letters.slice(1).map((letter, index) => letter.x - letters[index].x - letters[index].width)).toEqual([
      20, 20, 20, 20,
    ]);
    expect(letters.at(-1)!.x + letters.at(-1)!.width).toBe(SHIFT_WORD_WIDTH);
  });
});
