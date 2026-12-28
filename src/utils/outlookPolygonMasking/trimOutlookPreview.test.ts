import type { Feature, MultiPolygon, Polygon } from 'geojson';
import { buildTrimmedOutlookPreviewFeatures, createTrimResult } from './trimOutlookData';
import { trimOutlookGeometry } from './trimOutlookGeometry';
import { CUSTOM_PRODUCTS_SCHEMA_VERSION, type CustomLayerCollection } from '../../types/customProducts';
import { asCustomLayerId } from '../../lib/customProducts';
import type { OutlookData } from '../../types/outlooks';
import type { LandMaskFeature } from './types';

jest.mock('./trimOutlookGeometry', () => ({
  trimOutlookGeometry: jest.fn(),
  isTrimmedGeometryEmpty: () => false,
}));

const original: Polygon = { type: 'Polygon', coordinates: [[[0, 0], [2, 0], [2, 2], [0, 0]]] };
const trimmed: Polygon = { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] };
const customFeature: Feature<Polygon> = {
  type: 'Feature',
  id: 'custom-1',
  geometry: original,
  properties: { customLayerId: 'layer-1', categoryId: 'cat-1', title: 'Snow' },
};
const customLayers: CustomLayerCollection = {
  schemaVersion: CUSTOM_PRODUCTS_SCHEMA_VERSION,
  layers: [{
    schemaVersion: CUSTOM_PRODUCTS_SCHEMA_VERSION,
    id: asCustomLayerId('layer-1'),
    label: 'Winter impacts',
    order: 0,
    categories: [],
    features: [customFeature as never],
    createdAt: '2026-07-17T12:00:00.000Z',
    updatedAt: '2026-07-17T12:00:00.000Z',
  }],
};

test('builds trim preview features for custom layer polygons without changing stored geometry', () => {
  jest.mocked(trimOutlookGeometry).mockReturnValue({ geometry: trimmed, removedAreaRatio: 0.5 });

  const previews = buildTrimmedOutlookPreviewFeatures(
    {} as OutlookData,
    {} as LandMaskFeature,
    'us-country-minus-great-lakes',
    { customLayers },
  );

  expect(previews).toHaveLength(1);
  expect(previews[0]).toMatchObject({
    id: 'trim-preview:custom-1',
    geometry: trimmed,
    properties: { customLayerId: 'layer-1', categoryId: 'cat-1', title: 'Snow', trimPreview: true },
  });
  expect(customLayers.layers[0]?.features[0]?.geometry).toEqual(original);
});

test('keeps the original custom geometry and counts a failure when trimmed geometry is invalid', () => {
  const invalidGeometry: MultiPolygon = {
    type: 'MultiPolygon',
    coordinates: Array.from({ length: 33 }, (_, index) => [[
      [index, 0], [index + 0.5, 0], [index + 0.5, 0.5], [index, 0],
    ]]),
  };
  jest.mocked(trimOutlookGeometry).mockReturnValue({ geometry: invalidGeometry, removedAreaRatio: 0.5 });
  const result = createTrimResult();

  const previews = buildTrimmedOutlookPreviewFeatures(
    {} as OutlookData,
    {} as LandMaskFeature,
    'us-country-minus-great-lakes',
    { customLayers, result },
  );

  expect(previews).toHaveLength(1);
  expect(previews[0]?.geometry).toEqual(original);
  expect(result.failedCount).toBe(1);
});

test('assigns distinct fallback preview IDs to custom features without IDs', () => {
  jest.mocked(trimOutlookGeometry).mockReturnValue({ geometry: trimmed, removedAreaRatio: 0.5 });
  const layers: CustomLayerCollection = {
    ...customLayers,
    layers: [{
      ...customLayers.layers[0]!,
      features: [
        { ...customFeature, id: undefined } as never,
        { ...customFeature, id: undefined } as never,
      ],
    }],
  };

  const previews = buildTrimmedOutlookPreviewFeatures(
    {} as OutlookData,
    {} as LandMaskFeature,
    'us-country-minus-great-lakes',
    { customLayers: layers },
  );

  expect(previews.map(({ id }) => id)).toEqual([
    'trim-preview:layer-1:0',
    'trim-preview:layer-1:1',
  ]);
});
