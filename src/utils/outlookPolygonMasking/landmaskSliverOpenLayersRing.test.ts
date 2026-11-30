import {
  isLandmaskSliverOpenLayersOuterRingCandidate,
  LANDMASK_SLIVER_E2E_OL_CLOSURE_EPS,
  LANDMASK_SLIVER_E2E_OL_DISTINCT_VERTEX_EPS,
} from '../../../e2e/helpers/landmaskSliverRingCandidate';

const METER_SCALE_TRIANGLE: number[][] = [
  [-9_500_000, 4_500_000],
  [-9_499_500, 4_500_000],
  [-9_499_500, 4_500_500],
  [-9_500_000, 4_500_000],
];

describe('isLandmaskSliverOpenLayersOuterRingCandidate', () => {
  it('uses separate meter closure and distinct-vertex epsilons', () => {
    expect(LANDMASK_SLIVER_E2E_OL_CLOSURE_EPS).toBeLessThan(LANDMASK_SLIVER_E2E_OL_DISTINCT_VERTEX_EPS);
    expect(isLandmaskSliverOpenLayersOuterRingCandidate(METER_SCALE_TRIANGLE)).toBe(true);
  });
});