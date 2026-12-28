import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  canvasToLonLat,
  convertAmount,
  convertDocAmounts,
  createBlankDoc,
  createExampleDoc,
  formatRange,
  getCanvasBounds,
  getCanvasShapes,
  getLegendLayers,
  getWinterOpeningBounds,
  isEmptyDoc,
  isValidPolygon,
  lonLatToCanvas,
  normalizeHex,
  polygonFromCanvas,
  sanitizeDiscussionHtml,
  sanitizeWinterDoc,
  WINTER_OPENING_VIEW,
  wordCount,
} from './winterModel';
import type { WinterForecastDoc } from './winterTypes';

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
    expect(formatRange({ min: null, max: 2 }, 'categorical')).toBe('<2 in');
    expect(formatRange({ min: null, max: null }, 'categorical')).toBe('Any');
    expect(formatRange({ min: 2, max: 5 }, 'categorical', 'centimeters')).toBe('2-5 cm');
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

  it('rejects degenerate canvas rings instead of creating invalid polygons', () => {
    expect(polygonFromCanvas([[0, 0], [1, 1]])).toBeNull();
    expect(polygonFromCanvas([[0, 0], [0, 0], [0, 0]])).toBeNull();
    expect(polygonFromCanvas([[0, 0], [10, 0], [10, 10]])).not.toBeNull();
    expect(isValidPolygon({
      type: 'Polygon',
      coordinates: [[[-96, 42], [-95, 42], [-95, 43], [-96, 43]]],
    })).toBe(false);
  });

  it('sanitizes discussion HTML to formatting tags without attributes or active content', () => {
    const sanitized = sanitizeDiscussionHtml(
      '<p style="position:fixed;inset:0" onclick="alert(1)">Hello <strong>there</strong></p><script>alert(2)</script><iframe src="x"></iframe><section><em>safe</em></section><a href="javascript:alert(3)">link</a>',
    );
    expect(sanitized).toBe('<p>Hello <strong>there</strong></p><em>safe</em>link');
    expect(sanitized).not.toMatch(/style|onclick|script|iframe|javascript/i);
  });

  it('returns empty markup when DOMParser is unavailable', () => {
    const original = globalThis.DOMParser;
    // @ts-expect-error simulating a non-DOM host
    delete globalThis.DOMParser;
    try {
      expect(sanitizeDiscussionHtml('<p onclick="bad()">Hello <strong>there</strong></p><script>alert(1)</script>')).toBe('');
    } finally {
      globalThis.DOMParser = original;
    }
  });

  it('opens on the continental US for a blank forecast and on the areas when there are some', () => {
    expect(getWinterOpeningBounds(createBlankDoc(), null)).toEqual(WINTER_OPENING_VIEW);

    const doc = createBlankDoc();
    doc.layers.push({ ...createExampleDoc().layers[0], id: 'layer-florida', visible: true });
    const floridaRing: Array<[number, number]> = [[-82, 27], [-80, 27], [-80, 29], [-82, 29], [-82, 27]];
    doc.areas.push({
      id: 'florida',
      windowId: null,
      layerId: 'layer-florida',
      categoryId: 'category-florida',
      geometry: { type: 'Polygon', coordinates: [floridaRing] },
    });
    const bounds = getWinterOpeningBounds(doc, null);
    expect(bounds.west).toBeLessThanOrEqual(-82);
    expect(bounds.east).toBeGreaterThanOrEqual(-80);
    expect(bounds.south).toBeLessThanOrEqual(27);
    expect(bounds.north).toBeGreaterThanOrEqual(29);
    expect(bounds.east - bounds.west).toBeLessThan(WINTER_OPENING_VIEW.east - WINTER_OPENING_VIEW.west);
  });

  it('frames only the active window and visible layers when opening', () => {
    const doc = createExampleDoc();
    const activeWindowId = doc.windows[0].id;
    const baseline = getWinterOpeningBounds(doc, activeWindowId);
    const categoryId = doc.layers[0].categories[0].id;
    const alaskaRing: Array<[number, number]> = [[-150, 60], [-140, 60], [-140, 65], [-150, 65], [-150, 60]];
    doc.layers.push({ ...doc.layers[0], id: 'hidden-layer', visible: false });
    doc.areas.push(
      { id: 'alaska-other-window', windowId: 'other-window', layerId: doc.layers[0].id, categoryId, geometry: { type: 'Polygon', coordinates: [alaskaRing] } },
      { id: 'alaska-hidden-layer', windowId: activeWindowId, layerId: 'hidden-layer', categoryId, geometry: { type: 'Polygon', coordinates: [alaskaRing] } },
    );

    expect(getWinterOpeningBounds(doc, activeWindowId)).toEqual(baseline);
  });

  it('expands the export bounds to include forecast areas outside the opening domain', () => {
    const doc = createExampleDoc();
    const baseBounds = getCanvasBounds(doc, doc.windows[0].id);
    expect(baseBounds).toMatchObject({ west: -103, east: -84, south: 37, north: 48 });
    const geometry = polygonFromCanvas([[0, 0], [100, 0], [100, 100], [0, 100]]);
    if (!geometry) throw new Error('expected polygon');
    doc.areas.push({
      id: 'far-east',
      windowId: doc.windows[0].id,
      layerId: doc.layers[0].id,
      categoryId: doc.layers[0].categories[0].id,
      geometry: { type: 'Polygon', coordinates: [geometry.coordinates[0].map(([lon, lat]) => [lon + 40, lat])] },
    });
    const expanded = getCanvasBounds(doc, doc.windows[0].id);
    expect(expanded.east).toBeGreaterThan(-84);
    expect(expanded.east).toBeGreaterThanOrEqual(-61.2);
    const shapes = getCanvasShapes(doc, doc.windows[0].id);
    const farShape = shapes.find((shape) => shape.areaId === 'far-east');
    expect(farShape?.points.every(([x]) => x >= 0 && x <= CANVAS_WIDTH)).toBe(true);
  });

  it('keeps unlinked legacy areas through sanitization', () => {
    const doc = createExampleDoc();
    doc.areas = [{ ...doc.areas[0], id: 'unlinked', windowId: null }];
    const sanitized = sanitizeWinterDoc(doc, { preserveIds: true });
    expect(sanitized?.areas).toHaveLength(1);
    expect(sanitized?.areas[0]?.windowId).toBeNull();
  });

  it('keeps areas whose layer or category no longer resolves', () => {
    const doc = createExampleDoc();
    doc.areas = [{ ...doc.areas[0], id: 'orphan', layerId: 'missing-layer', categoryId: 'missing-category' }];
    const sanitized = sanitizeWinterDoc(doc, { preserveIds: true });
    expect(sanitized?.areas).toHaveLength(1);
    expect(sanitized?.areas[0]?.layerId).toBe('missing-layer');
    expect(sanitized?.areas[0]?.categoryId).toBe('missing-category');
  });

  it('keeps unit, open lower bounds, probability values, and area probability values through sanitization', () => {
    const doc = createExampleDoc();
    doc.amountUnit = 'centimeters';
    doc.layers[0].categories[0] = { ...doc.layers[0].categories[0], min: null };
    doc.layers[2] = { ...doc.layers[2], thresholds: [10, 50, 90] };
    doc.areas[0] = { ...doc.areas[0], threshold: 45 };
    const sanitized = sanitizeWinterDoc(doc, { preserveIds: true });
    expect(sanitized?.amountUnit).toBe('centimeters');
    expect(sanitized?.layers[0].categories[0].min).toBeNull();
    expect(sanitized?.layers[2].thresholds).toEqual([10, 50, 90]);
    expect(sanitized?.areas[0].threshold).toBe(45);
  });

  it('preserves polygon holes in canvas shapes', () => {
    const doc = createExampleDoc();
    const layer = doc.layers[0];
    doc.areas = [{
      id: 'holed',
      windowId: doc.windows[0].id,
      layerId: layer.id,
      categoryId: layer.categories[0].id,
      geometry: {
        type: 'Polygon',
        coordinates: [
          [[-96, 42], [-94, 42], [-94, 44], [-96, 44], [-96, 42]],
          [[-95.5, 42.5], [-94.5, 42.5], [-94.5, 43.5], [-95.5, 43.5], [-95.5, 42.5]],
        ],
      },
    }];
    const shape = getCanvasShapes(doc, doc.windows[0].id)[0];
    expect(shape.rings).toHaveLength(2);
    expect(shape.rings[1].length).toBeGreaterThan(2);
  });
});

describe('convertAmount', () => {
  it('keeps open bounds open and leaves same-unit values unchanged', () => {
    expect(convertAmount(null, 'inches', 'centimeters')).toBeNull();
    expect(convertAmount(6, 'inches', 'inches')).toBe(6);
  });

  it('converts between inches and centimeters without drift over repeated toggles', () => {
    for (const value of [0, 0.05, 0.1, 0.25, 1, 1.75, 2.5, 6, 12, 12.7]) {
      let current: number | null = value;
      for (let i = 0; i < 50; i += 1) {
        current = convertAmount(current, 'inches', 'centimeters');
        current = convertAmount(current, 'centimeters', 'inches');
      }
      expect(current).toBe(value);
    }
  });

  it('uses 2.54 centimeters per inch in both directions', () => {
    expect(convertAmount(10, 'inches', 'centimeters')).toBe(25.4);
    expect(convertAmount(25.4, 'centimeters', 'inches')).toBe(10);
    expect(convertAmount(1, 'inches', 'centimeters')).toBe(2.54);
    expect(convertAmount(2.54, 'centimeters', 'inches')).toBe(1);
    expect(convertAmount(0.5, 'centimeters', 'inches')).toBe(0.1968503937);
  });

  it('keeps centimeter amounts exact when they are toggled to inches and back', () => {
    for (const value of [1, 2.54, 5, 7.62, 15.24, 30.48, 0.5, 12.7, 1.23]) {
      let current: number | null = value;
      for (let i = 0; i < 50; i += 1) {
        current = convertAmount(current, 'centimeters', 'inches');
        current = convertAmount(current, 'inches', 'centimeters');
      }
      expect(current).toBe(value);
    }
  });
});

describe('convertDocAmounts probability threshold labels', () => {
  const layerById = (doc: WinterForecastDoc, id: string) => {
    const layer = doc.layers.find((item) => item.id === id);
    if (!layer) throw new Error(`missing layer ${id}`);
    return layer;
  };

  const withThreshold = (threshold: string): WinterForecastDoc => {
    const doc = createExampleDoc();
    return { ...doc, layers: doc.layers.map((layer) => (layer.id === 'l3' ? { ...layer, threshold } : layer)) };
  };

  it('converts an exact number plus unit threshold label with the categorical conversion', () => {
    const cm = convertDocAmounts(createExampleDoc(), 'centimeters');
    expect(layerById(cm, 'l3').threshold).toBe('15.24 cm');
    expect(layerById(cm, 'l4').threshold).toBe('0.635 cm');
  });

  it('converts centimeter labels back to inches when switching to inches', () => {
    const cm = convertDocAmounts(createExampleDoc(), 'centimeters');
    const back = convertDocAmounts(cm, 'inches');
    expect(layerById(back, 'l3').threshold).toBe('6 in');
    expect(layerById(back, 'l4').threshold).toBe('0.25 in');
  });

  it('keeps an optional leading comparison sign', () => {
    expect(layerById(convertDocAmounts(withThreshold('≥ 6 in'), 'centimeters'), 'l3').threshold).toBe('≥ 15.24 cm');
  });

  it('leaves labels that are not exactly a number plus a unit untouched', () => {
    for (const label of ['6 in (heavy)', 'about 6 in', '60%', '6 inches of snow', 'six inches', '']) {
      expect(layerById(convertDocAmounts(withThreshold(label), 'centimeters'), 'l3').threshold).toBe(label);
    }
  });

  it('never changes layer names or probability thresholds', () => {
    const cm = convertDocAmounts(createExampleDoc(), 'centimeters');
    expect(layerById(cm, 'l3').name).toBe('Snow ≥ 6 in');
    expect(layerById(cm, 'l3').thresholds).toEqual(layerById(createExampleDoc(), 'l3').thresholds);
  });

  it('does not drift when the unit is switched back and forth repeatedly', () => {
    let doc = createExampleDoc();
    for (let i = 0; i < 50; i += 1) {
      doc = convertDocAmounts(convertDocAmounts(doc, 'centimeters'), 'inches');
    }
    expect(layerById(doc, 'l3').threshold).toBe('6 in');
    expect(layerById(doc, 'l4').threshold).toBe('0.25 in');
  });
});
