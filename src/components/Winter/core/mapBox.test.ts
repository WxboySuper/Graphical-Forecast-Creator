/**
 * Unit tests for the Winter center-box helper: the box follows the visible map
 * view wherever it is, including views outside the Great Lakes frame.
 */
import type OLMap from 'ol/Map';
import { fromLonLat } from 'ol/proj';
import { centerBoxPolygon } from './mapBox';

const mapShowing = (west: number, south: number, east: number, north: number): OLMap => {
  const [x0, y0] = fromLonLat([west, south]);
  const [x1, y1] = fromLonLat([east, north]);
  return {
    getSize: () => [800, 600],
    getView: () => ({ calculateExtent: () => [x0, y0, x1, y1] }),
  } as unknown as OLMap;
};

const boundsOf = (polygon: { coordinates: number[][][] }) => {
  const ring = polygon.coordinates[0];
  const lons = ring.map(([lon]) => lon);
  const lats = ring.map(([, lat]) => lat);
  return { west: Math.min(...lons), east: Math.max(...lons), south: Math.min(...lats), north: Math.max(...lats) };
};

describe('centerBoxPolygon', () => {
  it('boxes the middle half of a view east of the Great Lakes frame', () => {
    const polygon = centerBoxPolygon(mapShowing(-80, 35, -70, 45));

    expect(polygon).not.toBeNull();
    const bounds = boundsOf(polygon!);
    expect(bounds.west).toBeCloseTo(-77.5, 4);
    expect(bounds.east).toBeCloseTo(-72.5, 4);
    expect(bounds.south).toBeCloseTo(37.5, 4);
    expect(bounds.north).toBeCloseTo(42.5, 4);
  });

  it('boxes a view over the Gulf coast, south of the Great Lakes frame', () => {
    const polygon = centerBoxPolygon(mapShowing(-98, 22, -86, 30));

    expect(polygon).not.toBeNull();
    const bounds = boundsOf(polygon!);
    expect(bounds.west).toBeCloseTo(-95, 4);
    expect(bounds.south).toBeCloseTo(24, 4);
  });

  it('keeps the box valid when a low-zoom view spans past the antimeridian', () => {
    // Mercator x of +/-45,000 km is about +/-405 degrees: the middle-half box reaches past 180.
    const wide = {
      getSize: () => [1920, 1080],
      getView: () => ({ calculateExtent: () => [-45e6, -3e6, 45e6, 9e6] }),
    } as unknown as OLMap;

    const polygon = centerBoxPolygon(wide);

    expect(polygon).not.toBeNull();
    const bounds = boundsOf(polygon!);
    expect(bounds.west).toBeCloseTo(-90, 4);
    expect(bounds.east).toBeCloseTo(90, 4);
  });
});
