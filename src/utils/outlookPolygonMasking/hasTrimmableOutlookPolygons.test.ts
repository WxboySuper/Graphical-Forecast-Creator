/**
 * Guard tests for the on-demand trim action. A day that only has custom layer
 * polygons must count as trimmable, or the trim action stops before it runs.
 */
import type { Polygon } from 'geojson';
import { hasTrimmableOutlookPolygons } from './trimOutlookData';
import { CUSTOM_PRODUCTS_SCHEMA_VERSION, type CustomLayerCollection } from '../../types/customProducts';
import { asCustomLayerId } from '../../lib/customProducts';
import type { OutlookData } from '../../types/outlooks';

const emptyOutlooks = {} as OutlookData;

const customCollection = (featureCount: number): CustomLayerCollection => ({
  schemaVersion: CUSTOM_PRODUCTS_SCHEMA_VERSION,
  layers: [{
    schemaVersion: CUSTOM_PRODUCTS_SCHEMA_VERSION,
    id: asCustomLayerId('layer-1'),
    label: 'Winter impacts',
    order: 0,
    categories: [],
    features: Array.from({ length: featureCount }, (_, index) => ({
      type: 'Feature' as const,
      id: `custom-${index}`,
      geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } as Polygon,
      properties: { customLayerId: asCustomLayerId('layer-1'), categoryId: 'cat-1' as never, title: 'Minor' },
    })),
    createdAt: '2026-07-17T12:00:00.000Z',
    updatedAt: '2026-07-17T12:00:00.000Z',
  }],
});

describe('hasTrimmableOutlookPolygons', () => {
  test('is false when there are no standard or custom polygons', () => {
    expect(hasTrimmableOutlookPolygons(emptyOutlooks, undefined)).toBe(false);
    expect(hasTrimmableOutlookPolygons(emptyOutlooks, customCollection(0))).toBe(false);
  });

  test('is true when only a custom layer has polygons', () => {
    expect(hasTrimmableOutlookPolygons(emptyOutlooks, customCollection(1))).toBe(true);
  });
});
