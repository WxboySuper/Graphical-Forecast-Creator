/** Map projection and boundary path building for the map world and share card. */
import {
  buildBaseMapPaths,
  resetBaseMapCacheForTests,
  WORLD_ASPECT,
  WORLD_WIDTH,
  worldFromLonLat,
} from './mapProjection';

const polygonFeature = (ring: number[][]) => ({
  geometry: { type: 'Polygon', coordinates: [ring] },
});

describe('worldFromLonLat', () => {
  test('the continental frame spans 1000 world units wide with a stable aspect ratio', () => {
    expect(WORLD_WIDTH).toBe(1000);
    expect(WORLD_ASPECT).toBeGreaterThan(0.5);
    expect(WORLD_ASPECT).toBeLessThan(0.6);
  });

  test('places the fixture centres where the camera expects them', () => {
    const january = worldFromLonLat(-90, 31);
    const july = worldFromLonLat(-100, 45);
    expect(january.x).toBeCloseTo(591.8, 0);
    expect(january.y).toBeCloseTo(409.5, 0);
    expect(july.x).toBeCloseTo(443.0, 0);
    expect(july.y).toBeCloseTo(147.4, 0);
    // North is up and east is right.
    expect(july.y).toBeLessThan(january.y);
    expect(worldFromLonLat(-88, 32).x).toBeGreaterThan(worldFromLonLat(-100, 32).x);
  });

  test('keeps the continental centre inside the frame', () => {
    const centre = worldFromLonLat(-96, 37.5);
    expect(centre.x).toBeGreaterThan(400);
    expect(centre.x).toBeLessThan(600);
    expect(centre.y).toBeGreaterThan(200);
    expect(centre.y).toBeLessThan(400);
  });
});

describe('buildBaseMapPaths', () => {
  test('keeps polygons that intersect the continent and drops far-away ones', () => {
    const near = polygonFeature([
      [-101, 36],
      [-99, 36],
      [-99, 38],
      [-101, 38],
      [-101, 36],
    ]);
    const farAway = polygonFeature([
      [130, 30],
      [140, 30],
      [140, 40],
      [130, 40],
      [130, 30],
    ]);
    const multi = {
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [
            [
              [-110, 40],
              [-108, 40],
              [-108, 42],
              [-110, 42],
              [-110, 40],
            ],
          ],
          [
            [
              [10, 50],
              [12, 50],
              [12, 52],
              [10, 52],
              [10, 50],
            ],
          ],
        ],
      },
    };
    const paths = buildBaseMapPaths(
      { features: [near, farAway, multi] },
      { features: [near] },
      { features: [near, farAway] },
    );
    expect(paths.countries.match(/M/g)?.length).toBe(2);
    expect(paths.states.match(/M/g)?.length).toBe(1);
    expect(paths.lakes.match(/M/g)?.length).toBe(1);
    expect(paths.countries.startsWith('M')).toBe(true);
  });

  test('returns empty strings when there are no features', () => {
    const paths = buildBaseMapPaths({ features: [] }, { features: [] }, { features: [] });
    expect(paths).toEqual({ countries: '', states: '', lakes: '' });
  });

  test('reset helper clears the cache between tests', () => {
    expect(() => resetBaseMapCacheForTests()).not.toThrow();
  });
});
