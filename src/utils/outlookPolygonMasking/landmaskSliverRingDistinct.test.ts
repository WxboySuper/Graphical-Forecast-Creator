import { ringHasMinDistinctVerticesWithEpsilon } from './dropDegenerateClipRings';

/** OpenLayers EPSG:3857 scale (~1e7 meters). */
const METER_SCALE_TRIANGLE: number[][] = [
  [-9_500_000, 4_500_000],
  [-9_499_500, 4_500_000],
  [-9_499_500, 4_500_500],
  [-9_500_000, 4_500_000],
];

/** Matches `LANDMASK_SLIVER_E2E_OL_DISTINCT_VERTEX_EPS` in land-mask sliver e2e. */
const METER_DISTINCT_VERTEX_EPS = 1e-3;

describe('ringHasMinDistinctVerticesWithEpsilon', () => {
  it('accepts meter-scale Web Mercator rings with meter bucketing epsilon', () => {
    expect(ringHasMinDistinctVerticesWithEpsilon(METER_SCALE_TRIANGLE, METER_DISTINCT_VERTEX_EPS)).toBe(true);
  });
});