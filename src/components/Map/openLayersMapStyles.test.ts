/**
 * File: src/components/Map/openLayersMapStyles.test.ts
 * Purpose: Tests OpenLayers map style construction and style-state edge cases.
 */
import { apply } from 'ol-mapbox-style';
import LayerGroup from 'ol/layer/Group';

jest.mock('ol-mapbox-style', () => ({ apply: jest.fn() }));

jest.mock('../../utils/mapStyleUtils', () => ({
  getFeatureStyle: jest.fn(() => ({
    fillColor: '#112233',
    fillOpacity: 0.5,
    opacity: 0.9,
    color: '#445566',
    weight: 4,
  })),
  computeZIndex: jest.fn(() => 42),
}));

import {
  createHatchPattern,
  toRgbaColor,
  resolveFillOpacity,
  resolveStrokeWidth,
  getFeatureIdentity,
  applyBlankLayerStyle,
  isDrawableOutlookType,
  isPolygonOrMultiPolygon,
  toUpdatedGeoJsonFeature,
  toOlStyle,
  createCustomFill,
  toCustomOlStyle,
  getCustomFeatureIdentity,
  toUpdatedCustomFeature,
  toTstmPreviewOlStyle,
  toGhostOlStyle,
  createLabelOverlaySource,
  createTileSource,
  hideOverlay,
  loadOpenFreeMapLayerGroups,
  isCurrentOpenFreeMapRequest,
} from './openLayersMapStyles';
import type { OpenFreeMapStyleSet } from '../../lib/openFreeMap';

type FeatureStub = {
  get: (key: string) => unknown;
  getGeometry: () => object | null;
  setStyle?: (style: unknown) => void;
};

describe('openLayersMapStyles', () => {
  const applyMock = jest.mocked(apply);

  afterEach(() => {
    applyMock.mockReset();
  });

  test('loads base and reference groups through the lazy style adapter', async () => {
    const styleSet = {
      baseStyle: { version: 8, sources: {}, layers: [] },
      overlayStyle: { version: 8, sources: {}, layers: [] },
    } as OpenFreeMapStyleSet;

    const result = await loadOpenFreeMapLayerGroups(styleSet);

    expect(result.baseGroup).toBeTruthy();
    expect(result.referenceGroup).toBeTruthy();
    expect(applyMock).toHaveBeenNthCalledWith(1, result.baseGroup, styleSet.baseStyle, { webfonts: false });
    expect(applyMock).toHaveBeenNthCalledWith(2, result.referenceGroup, styleSet.overlayStyle, { webfonts: false });
  });

  test('rejects when either style application fails', async () => {
    const error = new Error('overlay style failed');
    applyMock.mockImplementationOnce(async () => new LayerGroup()).mockRejectedValueOnce(error);
    const styleSet = {
      baseStyle: { version: 8, sources: {}, layers: [] },
      overlayStyle: { version: 8, sources: {}, layers: [] },
    } as OpenFreeMapStyleSet;

    await expect(loadOpenFreeMapLayerGroups(styleSet)).rejects.toThrow(error);
  });

  test('accepts only the current style request', () => {
    expect(isCurrentOpenFreeMapRequest(4, 4)).toBe(true);
    expect(isCurrentOpenFreeMapRequest(4, 3)).toBe(false);
  });

  test.each([
    { cigLevel: 'CIG1', strokeColor: '#000000', strokeWidth: 1, segments: 2 },
    { cigLevel: 'CIG2', strokeColor: '#111111', strokeWidth: 1.1, segments: 1 },
    { cigLevel: 'CIG3', strokeColor: '#111111', strokeWidth: 1.1, segments: 2 },
  ])('draws $cigLevel with the requested hatch stroke', ({ segments, ...options }) => {
    const context = {
      strokeStyle: '', lineWidth: 0, beginPath: jest.fn(), moveTo: jest.fn(),
      lineTo: jest.fn(), stroke: jest.fn(), createPattern: jest.fn(() => 'hatch'),
    };
    const spy = jest.spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(context as unknown as CanvasRenderingContext2D);
    try {
      expect(createHatchPattern(options)).toBe('hatch');
      expect(context.strokeStyle).toBe(options.strokeColor);
      expect(context.lineWidth).toBe(options.strokeWidth);
      expect(context.lineTo).toHaveBeenCalledTimes(segments);
    } finally {
      spy.mockRestore();
    }
  });

  test('toRgbaColor normalizes hex, rgb, and empty inputs', () => {
    expect(toRgbaColor({ color: '', alpha: 0.5 })).toBe('rgba(255, 255, 255, 0.5)');
    expect(toRgbaColor({ color: '#abc', alpha: 0.3 })).toBe('rgba(170, 187, 204, 0.3)');
    expect(toRgbaColor({ color: '#112233', alpha: 1 })).toBe('rgba(17, 34, 51, 1)');
    expect(toRgbaColor({ color: 'rgba(1,2,3,0.4)', alpha: 0.9 })).toBe('rgba(1,2,3,0.4)');
    expect(toRgbaColor({ color: 'RGBA(1,2,3,0.4)', alpha: 0.9 })).toBe('RGBA(1,2,3,0.4)');
  });

  test('resolveFillOpacity defaults to 0.25 and resolveStrokeWidth honors the top layer', () => {
    expect(resolveFillOpacity({ fillOpacity: undefined })).toBe(0.25);
    expect(resolveFillOpacity({ fillOpacity: 0.7 })).toBe(0.7);
    expect(resolveStrokeWidth({ weight: 5, isTopLayer: true })).toBe(3);
    expect(resolveStrokeWidth({ weight: 5, isTopLayer: false })).toBe(5);
    expect(resolveStrokeWidth({ weight: undefined, isTopLayer: false })).toBe(2);
  });

  test('getFeatureIdentity returns null when any property is missing', () => {
    const feature = { get: (key: string) => (key === 'featureId' ? 'f1' : undefined), getGeometry: () => null };
    expect(getFeatureIdentity(feature as never)).toBeNull();
  });

  test('isDrawableOutlookType restricts to editable types', () => {
    expect(isDrawableOutlookType({ outlookType: 'tornado' })).toBe(true);
    expect(isDrawableOutlookType({ outlookType: 'rain' })).toBe(false);
  });

  test('applyBlankLayerStyle guards features without setStyle', () => {
    const styled: FeatureStub = { get: () => undefined, getGeometry: () => null, setStyle: jest.fn() };
    const plain: FeatureStub = { get: () => undefined, getGeometry: () => null };
    applyBlankLayerStyle([styled as never, plain as never], {} as never);
    expect((styled.setStyle as jest.Mock)).toHaveBeenCalledTimes(1);
  });

  test('toOlStyle produces a style with the expected z-index for a numeric outlook', () => {
    const style = toOlStyle({ outlookType: 'tornado', probability: '30%' });
    expect(style.getZIndex()).toBe(42); // matches computeZIndex mock
    expect(style.getStroke()?.getWidth()).toBe(4); // matches getFeatureStyle mock weight
    expect(style.getFill()).toBeTruthy();
  });

  test('toCustomOlStyle applies the category stroke width and z-index', () => {
    const category = {
      id: 'cat-1',
      label: 'Critical',
      order: 0,
      style: { fillColor: '#ef4444', fillOpacity: 0.6, strokeColor: '#123456', strokeOpacity: 0.8, strokeWidth: 2, hatch: 'none' as const },
    };
    const style = toCustomOlStyle(category as never);
    expect(style.getZIndex()).toBe(700 + category.order);
    expect(style.getStroke()?.getWidth()).toBe(2);
    expect(createCustomFill(category.style).getColor?.()).toBeTruthy();
  });

  test('getCustomFeatureIdentity extracts custom identity', () => {
    const values: Record<string, unknown> = { featureId: 'f1', customLayerId: 'l1', categoryId: 'c1', title: 'T' };
    const feature = { get: (key: string) => values[key], getGeometry: () => null };
    expect(getCustomFeatureIdentity(feature as never)).toEqual({ featureId: 'f1', customLayerId: 'l1', categoryId: 'c1', title: 'T' });
  });

  test('toUpdatedCustomFeature preserves MultiPolygon geometry', () => {
    const values: Record<string, unknown> = { featureId: 'f1', customLayerId: 'l1', categoryId: 'c1', title: 'T' };
    const feature = { get: (key: string) => values[key], getGeometry: () => ({}) };
    const format = {
      writeGeometryObject: () => ({ type: 'MultiPolygon', coordinates: [] }),
    };
    const result = toUpdatedCustomFeature(feature as never, format as never);
    expect(result?.geometry.type).toBe('MultiPolygon');
    expect(result?.properties).toEqual({ customLayerId: 'l1', categoryId: 'c1', title: 'T' });
  });

  test('toUpdatedCustomFeature returns null for non-polygon geometry', () => {
    const values: Record<string, unknown> = { featureId: 'f1', customLayerId: 'l1', categoryId: 'c1', title: 'T' };
    const feature = { get: (key: string) => values[key], getGeometry: () => ({}) };
    const format = {
      writeGeometryObject: () => ({ type: 'Point', coordinates: [0, 0] }),
    };
    expect(toUpdatedCustomFeature(feature as never, format as never)).toBeNull();
  });

  test('isPolygonOrMultiPolygon accepts Polygon/MultiPolygon and rejects Point', () => {
    expect(isPolygonOrMultiPolygon({ type: 'Polygon', coordinates: [] })).toBe(true);
    expect(isPolygonOrMultiPolygon({ type: 'MultiPolygon', coordinates: [] })).toBe(true);
    expect(isPolygonOrMultiPolygon({ type: 'Point', coordinates: [0, 0] })).toBe(false);
    expect(isPolygonOrMultiPolygon(null)).toBe(false);
  });

  test('toUpdatedGeoJsonFeature keeps Polygon and MultiPolygon geometry', () => {
    const values: Record<string, unknown> = { featureId: 'f1', outlookType: 'tornado', probability: '2%', isSignificant: false };
    const feature = { get: (key: string) => values[key], getGeometry: () => ({}) };
    const polygonFormat = { writeGeometryObject: () => ({ type: 'Polygon', coordinates: [] }) };
    const multiFormat = { writeGeometryObject: () => ({ type: 'MultiPolygon', coordinates: [] }) };

    expect(toUpdatedGeoJsonFeature(feature as never, polygonFormat as never, false)?.geometry.type).toBe('Polygon');
    expect(toUpdatedGeoJsonFeature(feature as never, multiFormat as never, false)?.geometry.type).toBe('MultiPolygon');
  });

  test('toUpdatedGeoJsonFeature returns null for serialized Point geometry', () => {
    const values: Record<string, unknown> = { featureId: 'f1', outlookType: 'tornado', probability: '2%', isSignificant: false };
    const feature = { get: (key: string) => values[key], getGeometry: () => ({}) };
    const format = { writeGeometryObject: () => ({ type: 'Point', coordinates: [0, 0] }) };
    expect(toUpdatedGeoJsonFeature(feature as never, format as never, false)).toBeNull();
  });

  test('toUpdatedGeoJsonFeature returns null for polygons with a ring of fewer than 4 positions', () => {
    const values: Record<string, unknown> = { featureId: 'f1', outlookType: 'hail', probability: '5%', isSignificant: false };
    const feature = { get: (key: string) => values[key], getGeometry: () => ({}) };
    const collapsed = [[0, 0], [1, 1], [0, 0]];
    const valid = [[0, 0], [1, 0], [1, 1], [0, 0]];
    const polygon = { writeGeometryObject: () => ({ type: 'Polygon', coordinates: [collapsed] }) };
    const multi = { writeGeometryObject: () => ({ type: 'MultiPolygon', coordinates: [[valid], [collapsed]] }) };
    const ok = { writeGeometryObject: () => ({ type: 'Polygon', coordinates: [valid] }) };

    expect(toUpdatedGeoJsonFeature(feature as never, polygon as never, false)).toBeNull();
    expect(toUpdatedGeoJsonFeature(feature as never, multi as never, false)).toBeNull();
    expect(toUpdatedGeoJsonFeature(feature as never, ok as never, false)).not.toBeNull();
  });

  test('toTstmPreviewOlStyle and toGhostOlStyle build styles', () => {
    expect(toTstmPreviewOlStyle().getZIndex()).toBe(42 + 650);
    expect(toGhostOlStyle({ outlookType: 'categorical', probability: 'TSTM', isCategorical: true }).getZIndex()).toBe(42 + 500);
  });

  test('createLabelOverlaySource and createTileSource return sources for known styles', () => {
    expect(createLabelOverlaySource('osm')).toBeNull();
    expect(createLabelOverlaySource('esri-satellite')).toBeTruthy();
    expect(createTileSource('osm')).toBeTruthy();
    expect(createTileSource('esri-satellite')).toBeTruthy();
    expect(createTileSource('unknown' as never)).toBeTruthy(); // falls back to OSM
  });

  test('uses OSM labels without adding a duplicate overlay', () => {
    expect(createLabelOverlaySource('osm')).toBeNull();
    expect(createTileSource('osm').getUrls()?.[0]).toContain('tile.openstreetmap.org');
    expect(createTileSource('carto-dark' as never).getUrls()?.[0]).toContain('tile.openstreetmap.org');
  });

  test('hideOverlay clears the overlay position', () => {
    let position: unknown = 'set';
    const overlay = { setPosition: (next: unknown) => { position = next; } };
    hideOverlay(overlay as never);
    expect(position).toBeUndefined();
  });
});
