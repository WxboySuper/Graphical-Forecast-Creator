/**
 * Trimming must not store a custom polygon that custom-layer validation would
 * reject, because one rejected feature drops the whole day's custom layers on reload.
 */
import type { MultiPolygon, Polygon } from 'geojson';
import { trimCustomLayersInPlace } from './trimOutlookData';
import { trimOutlookGeometry } from './trimOutlookGeometry';
import { isCustomPolygonFeature } from '../../lib/customProducts';
import { CUSTOM_PRODUCTS_SCHEMA_VERSION, type CustomLayerCollection } from '../../types/customProducts';
import { asCustomLayerId } from '../../lib/customProducts';
import type { LandMaskFeature } from './types';

jest.mock('./trimOutlookGeometry', () => ({
  trimOutlookGeometry: jest.fn(),
  isTrimmedGeometryEmpty: () => false,
}));

const ring = (x: number) => [[[x, 0], [x + 0.5, 0], [x + 0.5, 0.5], [x, 0]]];
const original: Polygon = { type: 'Polygon', coordinates: ring(0) };

const collection = (): CustomLayerCollection => ({
  schemaVersion: CUSTOM_PRODUCTS_SCHEMA_VERSION,
  layers: [{
    schemaVersion: CUSTOM_PRODUCTS_SCHEMA_VERSION,
    id: asCustomLayerId('layer-1'),
    label: 'Winter impacts',
    order: 0,
    categories: [],
    features: [{
      type: 'Feature',
      id: 'coastal',
      geometry: original,
      properties: { customLayerId: asCustomLayerId('layer-1'), categoryId: 'cat-1' as never, title: 'Minor' },
    }],
    createdAt: '2026-07-17T12:00:00.000Z',
    updatedAt: '2026-07-17T12:00:00.000Z',
  }],
});

test('keeps the original polygon when the trimmed shape exceeds custom polygon limits', () => {
  const tooManyParts: MultiPolygon = { type: 'MultiPolygon', coordinates: Array.from({ length: 33 }, (_, i) => ring(i)) };
  jest.mocked(trimOutlookGeometry).mockReturnValue({ geometry: tooManyParts, removedAreaRatio: 0.5 });
  const layers = collection();

  const result = trimCustomLayersInPlace(layers, {} as LandMaskFeature, 'us-country-minus-great-lakes');

  const [feature] = layers.layers[0]!.features;
  expect(feature!.geometry).toEqual(original);
  expect(isCustomPolygonFeature(feature)).toBe(true);
  expect(result.failedCount).toBe(1);
  expect(result.trimmedCount).toBe(0);
});
