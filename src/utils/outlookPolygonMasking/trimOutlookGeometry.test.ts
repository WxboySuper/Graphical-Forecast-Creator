import * as turf from '@turf/turf';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
import { buildLandMask } from './buildLandMask';
import { loadVendoredBoundaryGeoBundle } from './loadVendoredBoundaryGeoBundle';
import { trimOutlookGeometry } from './trimOutlookGeometry';
import { geometryHasOnlyValidRings } from './dropDegenerateClipRings';

describe('trimOutlookGeometry', () => {
  const boundaries = loadVendoredBoundaryGeoBundle();
  const landMask = buildLandMask('us-country-minus-great-lakes', boundaries);

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('does not surface an error when clip drops only degenerate sliver pieces', () => {
    const geometry: Polygon = {
      type: 'Polygon',
      coordinates: [
        [
          [-97, 35],
          [-96, 35],
          [-96, 36],
          [-97, 36],
          [-97, 35],
        ],
      ],
    };

    jest.spyOn(turf, 'intersect').mockReturnValue({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [
            [
              [-97, 35],
              [-96.5, 35],
              [-96.5, 36],
              [-97, 36],
              [-97, 35],
            ],
          ],
          [
            [
              [-90, 28],
              [-89.9, 28],
              [-90, 28],
            ],
          ],
        ],
      },
    } as Feature<Polygon | MultiPolygon>);

    const trimmed = trimOutlookGeometry(geometry, landMask!, 'us-country-minus-great-lakes');

    expect(trimmed.error).toBeUndefined();
    expect(trimmed.geometry).not.toBeNull();
    expect(geometryHasOnlyValidRings(trimmed.geometry!)).toBe(true);
  });
});