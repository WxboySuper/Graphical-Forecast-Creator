import * as turf from '@turf/turf';
import type { Feature, Polygon, MultiPolygon } from 'geojson';
import { clipOutlookToLandMask } from './clipOutlookPolygon';
import { buildLandMask } from './buildLandMask';
import { loadVendoredBoundaryGeoBundle } from './loadVendoredBoundaryGeoBundle';

test('coastal modify clip discards a degenerate intersect sliver', () => {
  const outlook = turf.polygon([[[-71.08, 42.28], [-70.82, 42.26], [-70.78, 42.48], [-70.95, 42.52], [-71.12, 42.38], [-71.08, 42.28]]]);
  const landMask = buildLandMask('us-country-minus-great-lakes', loadVendoredBoundaryGeoBundle());
  if (!landMask) throw new Error('Expected vendored land mask');
  const intersected: Feature<Polygon | MultiPolygon> = {
    type: 'Feature', properties: {}, geometry: {
      type: 'MultiPolygon', coordinates: [
        [[[-71, 42.35], [-70.85, 42.35], [-70.85, 42.5], [-71, 42.5], [-71, 42.35]]],
        [[[-70.912, 42.351], [-70.911, 42.351], [-70.912, 42.351], [-70.912, 42.351]]],
      ],
    },
  };
  jest.spyOn(turf, 'intersect').mockReturnValue(intersected);
  const result = clipOutlookToLandMask(outlook, landMask, 'us-country-minus-great-lakes');
  expect(result.feature).not.toBeNull();
  expect(result.feature!.geometry.type).toBe('Polygon');
});
