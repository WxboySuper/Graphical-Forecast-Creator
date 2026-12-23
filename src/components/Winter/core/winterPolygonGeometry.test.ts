/**
 * Unit tests for drawn-polygon validation: self-intersections and sub-pixel areas
 * are rejected at the current map resolution, valid shapes pass unchanged.
 */
import { checkDrawnRing, MIN_DRAWN_AREA_PIXELS, ringAreaPixels, ringSelfIntersects } from './winterPolygonGeometry';

const SQUARE = [[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]];
// Bowtie: edges (0,0)-(100,100) and (100,0)-(0,100) cross at (50,50).
const BOWTIE = [[0, 0], [100, 100], [100, 0], [0, 100], [0, 0]];
// Three points roughly 1 map unit apart.
const TINY_TRIANGLE = [[0, 0], [1, 0], [0.5, 1], [0, 0]];

describe('winterPolygonGeometry', () => {
  it('detects a self-intersecting ring such as a bowtie', () => {
    expect(ringSelfIntersects(BOWTIE)).toBe(true);
  });

  it('does not flag a simple square', () => {
    expect(ringSelfIntersects(SQUARE)).toBe(false);
  });

  it('measures ring area in square pixels at the given resolution', () => {
    // 100 x 100 map units at 1 unit per pixel is 10,000 px².
    expect(ringAreaPixels(SQUARE, 1)).toBeCloseTo(10000);
    // The same ring at 2 units per pixel covers a quarter of the pixels.
    expect(ringAreaPixels(SQUARE, 2)).toBeCloseTo(2500);
  });

  it('rejects a self-intersecting ring with a crossing message', () => {
    expect(checkDrawnRing(BOWTIE, 1)).toMatch(/cross/i);
  });

  it('rejects a sub-pixel triangle with a too-small message', () => {
    expect(ringAreaPixels(TINY_TRIANGLE, 1)).toBeLessThan(MIN_DRAWN_AREA_PIXELS);
    expect(checkDrawnRing(TINY_TRIANGLE, 1)).toMatch(/too small/i);
  });

  it('accepts the same tiny triangle once the view is zoomed in enough to show it', () => {
    expect(checkDrawnRing(TINY_TRIANGLE, 0.01)).toBeNull();
  });

  it('accepts a normal valid square unchanged', () => {
    expect(checkDrawnRing(SQUARE, 1)).toBeNull();
  });
});
