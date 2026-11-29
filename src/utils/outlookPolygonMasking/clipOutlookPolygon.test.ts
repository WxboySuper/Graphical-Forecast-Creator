import * as turf from '@turf/turf';
import type { Feature, Polygon, MultiPolygon } from 'geojson';
import { clipOutlookToLandMask } from './clipOutlookPolygon';
import { dropDegenerateClipRings, geometryHasOnlyValidRings } from './dropDegenerateClipRings';
import { loadVendoredBoundaryGeoBundle } from './loadVendoredBoundaryGeoBundle';
import { buildLandMask } from './buildLandMask';

const okOutlook = (): Feature<Polygon> =>
  turf.polygon([
    [
      [-97, 35],
      [-96, 35],
      [-96, 36],
      [-97, 36],
      [-97, 35],
    ],
  ]);

/** Boston-area outlook used with mocked post-clip intersect (GFC-WEB-1C / modify-outlook). */
const northeastModifyOutlook = (): Feature<Polygon> =>
  turf.polygon([
    [
      [-71.08, 42.28],
      [-70.82, 42.26],
      [-70.78, 42.48],
      [-70.95, 42.52],
      [-71.12, 42.38],
      [-71.08, 42.28],
    ],
  ]);

/** Intersect output with valid land piece + degenerate coastal sliver (message: fewer than 4 points). */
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

describe('dropDegenerateClipRings', () => {
  test('drops degenerate MultiPolygon pieces and hole rings', () => {
    const geometry: MultiPolygon = {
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
          [
            [-96.9, 35.1],
            [-96.85, 35.1],
            [-96.9, 35.1],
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
    };

    const sanitized = dropDegenerateClipRings(geometry);
    expect(sanitized).not.toBeNull();
    expect(sanitized!.type).toBe('Polygon');
    expect(geometryHasOnlyValidRings(sanitized as Polygon)).toBe(true);
  });

  test.each([
    {
      name: 'non-finite coordinates on outer ring',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [Number.NaN, 35],
            [-96, 35],
            [-96, 36],
            [-97, 36],
            [Number.NaN, 35],
          ],
        ],
      } satisfies Polygon,
    },
    {
      name: 'degenerate-only MultiPolygon',
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [
            [
              [-90, 28],
              [-89.9, 28],
              [-90, 28],
            ],
          ],
        ],
      } satisfies MultiPolygon,
    },
  ])('returns null when $name', ({ geometry }) => {
    expect(dropDegenerateClipRings(geometry)).toBeNull();
  });
});

describe('clipOutlookToLandMask degenerate ring handling', () => {
  const boundaries = loadVendoredBoundaryGeoBundle();
  const landMask = buildLandMask('us-country-minus-great-lakes', boundaries);

  afterEach(() => {
    jest.restoreAllMocks();
  });

  beforeAll(() => {
    if (!landMask) {
      throw new Error('Expected land mask for clip tests');
    }
  });

  test('GFC-WEB-1C: clipOutlookToLandMask keeps valid land when intersect returns coastal sliver multipolygon', () => {
    jest.spyOn(turf, 'intersect').mockReturnValue(gfcWeb1cIntersectMultipolygon());

    const result = clipOutlookToLandMask(
      northeastModifyOutlook(),
      landMask!,
      'us-country-minus-great-lakes',
    );

    expect(result.feature).not.toBeNull();
    expect(geometryHasOnlyValidRings(result.feature!.geometry)).toBe(true);
    expect(result.removedAreaRatio).toBeLessThan(1);
  });

  test('sliver MultiPolygon clip succeeds with valid rings only', () => {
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

    const result = clipOutlookToLandMask(
      okOutlook(),
      landMask!,
      'us-country-minus-great-lakes',
    );

    expect(result.feature).not.toBeNull();
    expect(geometryHasOnlyValidRings(result.feature!.geometry)).toBe(true);
    expect(result.removedAreaRatio).toBeLessThan(1);
  });

  test('fully degenerate intersect result is treated as empty clip', () => {
    jest.spyOn(turf, 'intersect').mockReturnValue({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-90, 28],
            [-89.9, 28],
            [-90, 28],
          ],
        ],
      },
    } as Feature<Polygon>);

    const result = clipOutlookToLandMask(
      okOutlook(),
      landMask!,
      'us-country-minus-great-lakes',
    );

    expect(result.feature).toBeNull();
    expect(result.removedAreaRatio).toBe(1);
  });

  test('normal inland clip is unchanged', () => {
    const result = clipOutlookToLandMask(
      okOutlook(),
      landMask!,
      'us-country-minus-great-lakes',
    );

    expect(result.feature).not.toBeNull();
    expect(result.removedAreaRatio).toBeLessThan(0.05);
    expect(geometryHasOnlyValidRings(result.feature!.geometry)).toBe(true);
  });
});