import * as turf from '@turf/turf';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
import { buildLandMask } from './buildLandMask';
import { loadVendoredBoundaryGeoBundle } from './loadVendoredBoundaryGeoBundle';
import { trimOutlookGeometry } from './trimOutlookGeometry';
import { geometryHasOnlyValidRings } from './dropDegenerateClipRings';

const gfcWeb1cIntersectMultipolygon = (): Feature<Polygon | MultiPolygon> => ({
  type: 'Feature',
  properties: {},
  geometry: {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [-71.0, 42.35],
          [-70.85, 42.35],
          [-70.85, 42.5],
          [-71.0, 42.5],
          [-71.0, 42.35],
        ],
      ],
      [
        [
          [-70.912, 42.351],
          [-70.911, 42.351],
          [-70.912, 42.351],
          [-70.912, 42.351],
        ],
      ],
    ],
  },
});

describe('trimOutlookGeometry', () => {
  const boundaries = loadVendoredBoundaryGeoBundle();
  const landMask = buildLandMask('us-country-minus-great-lakes', boundaries);

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('GFC-WEB-1C: modify-outlook trim path does not surface invalid polygon when clip drops coastal sliver', () => {
    const geometry: Polygon = {
      type: 'Polygon',
      coordinates: [
        [
          [-71.08, 42.28],
          [-70.82, 42.26],
          [-70.78, 42.48],
          [-70.95, 42.52],
          [-71.12, 42.38],
          [-71.08, 42.28],
        ],
      ],
    };

    jest.spyOn(turf, 'intersect').mockReturnValue(gfcWeb1cIntersectMultipolygon());

    const trimmed = trimOutlookGeometry(geometry, landMask!, 'us-country-minus-great-lakes');

    expect(trimmed.error).toBeUndefined();
    expect(trimmed.geometry).not.toBeNull();
    expect(geometryHasOnlyValidRings(trimmed.geometry!)).toBe(true);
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