import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  canvasToLonLat,
  createBlankDoc,
  createExampleDoc,
  formatRange,
  getCanvasShapes,
  getLegendLayers,
  isEmptyDoc,
  isValidPolygon,
  lonLatToCanvas,
  normalizeHex,
  sanitizeWinterDoc,
  wordCount,
} from './winterModel';

describe('winterModel', () => {
  it('starts blank and round-trips canvas and geographic coordinates', () => {
    const blank = createBlankDoc();
    expect(isEmptyDoc(blank)).toBe(true);
    expect(blank.windows).toEqual([]);
    expect(blank.layers).toEqual([]);
    expect(blank.areas).toEqual([]);

    const [lon, lat] = canvasToLonLat([CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2]);
    const [x, y] = lonLatToCanvas([lon, lat]);
    expect(x).toBeCloseTo(CANVAS_WIDTH / 2, 5);
    expect(y).toBeCloseTo(CANVAS_HEIGHT / 2, 5);
  });

  it('builds a sample storm with windows, layers, categories, areas, timeline, and discussion', () => {
    const sample = createExampleDoc();
    expect(isEmptyDoc(sample)).toBe(false);
    expect(sample.windows.length).toBeGreaterThan(0);
    expect(sample.layers.length).toBeGreaterThan(0);
    expect(sample.areas.length).toBeGreaterThan(0);
    expect(sample.timeline.length).toBeGreaterThan(0);
    expect(sample.discussion).toContain('Thursday night');
    expect(sample.areas.every((area) => isValidPolygon(area.geometry))).toBe(true);
    expect(getLegendLayers(sample).length).toBeGreaterThan(0);
  });

  it('allows overlapping and gapped category ranges without forcing validation', () => {
    expect(formatRange({ min: 2, max: 5 }, 'categorical')).toBe('2-5 in');
    expect(formatRange({ min: 12, max: null }, 'categorical')).toBe('12+ in');
    expect(formatRange({ min: 10, max: 40 }, 'probabilistic')).toBe('10-40%');
    expect(formatRange({ min: 70, max: null }, 'probabilistic')).toBe('70%+');

    const doc = createExampleDoc();
    const layer = doc.layers[0];
    layer.categories = [
      { id: 'a', label: 'Two to five', color: '#38bdf8', min: 2, max: 5 },
      { id: 'b', label: 'Overlapping, four to eight', color: '#2563eb', min: 4, max: 8 },
      { id: 'c', label: 'Gap after twelve', color: '#6d28d9', min: 12, max: null },
    ];
    doc.areas = [
      { id: 'p1', windowId: doc.windows[0].id, layerId: layer.id, categoryId: 'a', geometry: doc.areas[0]?.geometry ?? { type: 'Polygon', coordinates: [] } },
      { id: 'p2', windowId: doc.windows[0].id, layerId: layer.id, categoryId: 'b', geometry: doc.areas[1]?.geometry ?? { type: 'Polygon', coordinates: [] } },
      { id: 'p3', windowId: doc.windows[0].id, layerId: layer.id, categoryId: 'c', geometry: doc.areas[2]?.geometry ?? { type: 'Polygon', coordinates: [] } },
    ];
    expect(getCanvasShapes(doc, doc.windows[0].id)).toHaveLength(3);
    expect(layer.categories).toHaveLength(3);
  });

  it('sanitizes imported documents and rejects unusable shapes', () => {
    const sample = createExampleDoc();
    const imported = sanitizeWinterDoc({ format: 'gfc-winter-forecast', ...sample });
    expect(imported).not.toBeNull();
    expect(imported?.windows).toHaveLength(sample.windows.length);
    expect(imported?.areas).toHaveLength(sample.areas.length);
    expect(imported?.areas[0].windowId).toBe(imported?.windows[0].id);
    expect(imported?.areas[0].categoryId).toBeTruthy();
    expect(sanitizeWinterDoc({ format: 'wrong', ...sample })).toBeNull();
    expect(sanitizeWinterDoc({ windows: 'nope', layers: [] })).toBeNull();
    expect(sanitizeWinterDoc(null)).toBeNull();
  });

  it('normalizes short hex colors and counts discussion words', () => {
    expect(normalizeHex('#abc', '#000000')).toBe('#aabbcc');
    expect(normalizeHex('bad', '#123456')).toBe('#123456');
    expect(wordCount('<p>Three words here</p>')).toBe(3);
    expect(wordCount('<p>one <strong>two</strong></p>')).toBe(2);
  });
});
