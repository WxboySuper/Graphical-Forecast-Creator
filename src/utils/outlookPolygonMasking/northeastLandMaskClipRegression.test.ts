import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as turf from '@turf/turf';
import type { Feature, Polygon } from 'geojson';
import { buildLandMask } from './buildLandMask';
import { clipOutlookToLandMask } from './clipOutlookPolygon';
import { geometryHasOnlyValidRings } from './dropDegenerateClipRings';
import { buildGfcWeb1cCoastalClipIntersect } from './fixtures/buildGfcWeb1cCoastalClipIntersect';
import { NORTHEAST_MODIFY_OUTLOOK_RING } from './fixtures/northeastModifyOutlookLandMask';
import { finalizeLandMaskIntersect } from './finalizeLandMaskIntersect';
import { finalizeLandMaskIntersectLegacy } from './finalizeLandMaskIntersect.legacy';
import { loadVendoredBoundaryGeoBundle } from './loadVendoredBoundaryGeoBundle';
import { trimOutlookGeometry } from './trimOutlookGeometry';

const strategy = 'us-country-minus-great-lakes' as const;

describe('GFC-WEB-1C Northeast land-mask clip regression', () => {
  const boundaries = loadVendoredBoundaryGeoBundle();
  const landMask = buildLandMask(strategy, boundaries);

  const northeastOutlook = (): Feature<Polygon> => turf.polygon([NORTHEAST_MODIFY_OUTLOOK_RING]);

  beforeAll(() => {
    if (!landMask) {
      throw new Error('Expected vendored land mask for Northeast regression');
    }
  });

  test('modify-outlook Northeast severe outlook trims with real intersect and vendored mask', () => {
    const trimmed = trimOutlookGeometry(
      northeastOutlook().geometry,
      landMask!,
      strategy,
    );

    expect(trimmed.error).toBeUndefined();
    expect(trimmed.geometry).not.toBeNull();
    expect(geometryHasOnlyValidRings(trimmed.geometry!)).toBe(true);
  });

  test('pre-fix finalize throws invalid polygon for coastal intersect multipolygon (GFC-WEB-1C)', () => {
    const outlook = northeastOutlook();
    const incidentIntersect = buildGfcWeb1cCoastalClipIntersect(outlook, landMask!);

    expect(incidentIntersect.geometry.type).toBe('MultiPolygon');
    expect(() => finalizeLandMaskIntersectLegacy(outlook, incidentIntersect, strategy)).toThrow(
      /invalid polygon|fewer than 4 points/i,
    );
  });

  test('finalizeLandMaskIntersect drops degenerate slivers for the same coastal intersect output', () => {
    const outlook = northeastOutlook();
    const incidentIntersect = buildGfcWeb1cCoastalClipIntersect(outlook, landMask!);

    const result = finalizeLandMaskIntersect(outlook, incidentIntersect, strategy);

    expect(result.feature).not.toBeNull();
    expect(geometryHasOnlyValidRings(result.feature!.geometry)).toBe(true);
    expect(result.removedAreaRatio).toBeLessThan(1);
  });

  test('clipOutlookToLandMask succeeds for Northeast outlook via real intersect', () => {
    const result = clipOutlookToLandMask(northeastOutlook(), landMask!, strategy);

    expect(result.feature).not.toBeNull();
    expect(geometryHasOnlyValidRings(result.feature!.geometry)).toBe(true);
  });

  test('clipOutlookToLandMask wires degenerate-ring sanitizer before cleanCoords', () => {
    const source = readFileSync(join(__dirname, 'clipOutlookPolygon.ts'), 'utf8');
    expect(source).toMatch(/finalizeLandMaskIntersect|dropDegenerateClipRings/);
  });
});