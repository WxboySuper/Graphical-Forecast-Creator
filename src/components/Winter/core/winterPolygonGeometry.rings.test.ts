import { checkEditedRings } from './winterPolygonGeometry';

const box = (min: number, max: number) => [[min, min], [max, min], [max, max], [min, max], [min, min]];

describe('checkEditedRings with holes', () => {
  it('accepts a hole that stays inside the outer ring', () => {
    expect(checkEditedRings([box(0, 100), box(20, 40)], 1)).toBeNull();
  });

  it.each([
    ['a hole dragged outside the outer ring', [box(0, 100), box(200, 240)]],
    ['a hole crossing the outer ring', [box(0, 100), box(80, 140)]],
    ['overlapping holes', [box(0, 100), box(20, 50), box(40, 70)]],
    ['one hole inside another', [box(0, 100), box(20, 80), box(40, 60)]],
  ])('refuses %s', (_name, rings) => {
    expect(checkEditedRings(rings, 1)).toMatch(/hole.*undone/i);
  });

  it('applies the on-screen size floor to the outer ring only', () => {
    expect(checkEditedRings([box(0, 100), box(20, 22)], 1)).toBeNull();
  });
});
