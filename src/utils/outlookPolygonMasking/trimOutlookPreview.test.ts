import type { Feature, Polygon } from 'geojson';
import { buildTrimmedOutlookPreviewFeatures } from './trimOutlookData';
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
    customLayers,
  );

  expect(previews).toHaveLength(1);
  expect(previews[0]).toMatchObject({
    id: 'trim-preview:custom-1',
    geometry: trimmed,
    properties: { customLayerId: 'layer-1', categoryId: 'cat-1', title: 'Snow', trimPreview: true },
  });
  expect(customLayers.layers[0]?.features[0]?.geometry).toEqual(original);
});
