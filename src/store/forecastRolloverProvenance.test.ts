import { copyCompatibleOutlooks } from './forecastRollover';
import type { OutlookData } from '../types/outlooks';

const area = (derivedFrom: string): GeoJSON.Feature => ({
  type: 'Feature',
  id: 'area',
  properties: { derivedFrom },
  geometry: { type: 'Point', coordinates: [0, 0] },
});

const source = (withTornado: boolean): OutlookData => ({
  tornado: new Map(withTornado ? [['2%', [area('manual')]]] : []),
  categorical: new Map([['MRGL', [area('auto-generated')]]]),
} as OutlookData);

const copiedMarker = (withTornado: boolean): unknown => {
  const target = { categorical: new Map() } as OutlookData;
  copyCompatibleOutlooks(source(withTornado), target, 1, 2);
  return target.categorical?.get('MRGL')?.[0].properties?.derivedFrom;
};

describe('same-group categorical copy provenance', () => {
  test('stays generated when the probabilistic source travels with it, so deleting the source clears it', () => {
    expect(copiedMarker(true)).toBe('auto-generated');
  });

  test('becomes copied content when there is no probabilistic source to travel', () => {
    expect(copiedMarker(false)).toBe('copied');
  });
});
