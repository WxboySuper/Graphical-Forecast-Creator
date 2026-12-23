/**
 * Unit tests for the Winter draw handler: a bowtie or sub-pixel polygon is never
 * committed silently, and a valid polygon still reaches onAreaDrawn.
 */
import { render } from '@testing-library/react';
import type OLMap from 'ol/Map';
import Feature from 'ol/Feature';
import Modify from 'ol/interaction/Modify';
import Polygon from 'ol/geom/Polygon';
import { AreaLayer } from './WinterAreaLayer';
import { createBlankDoc } from './winterModel';
import type { WinterForecastDoc } from './winterTypes';

type DrawEndHandler = (event: { feature: Feature }) => void;
const drawHandlers: DrawEndHandler[] = [];

jest.mock('ol/interaction/Draw', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    on: (type: string, handler: DrawEndHandler) => {
      if (type === 'drawend') drawHandlers.push(handler);
    },
  })),
}));
jest.mock('ol/interaction/Snap', () => ({ __esModule: true, default: jest.fn(() => ({})) }));
type ModifyHandler = () => void;
const modifyHandlers: Record<string, ModifyHandler[]> = {};

jest.mock('ol/interaction/Modify', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    set: jest.fn(),
    on: (type: string, handler: ModifyHandler) => {
      (modifyHandlers[type] ??= []).push(handler);
    },
  })),
}));

const makeMap = (resolution: number): OLMap => ({
  addLayer: jest.fn(),
  removeLayer: jest.fn(),
  addInteraction: jest.fn(),
  removeInteraction: jest.fn(),
  on: jest.fn(),
  un: jest.fn(),
  getView: () => ({ getResolution: () => resolution }),
}) as unknown as OLMap;

const drawFeature = (ring: number[][]): Feature => new Feature({
  geometry: new Polygon([ring]),
});

const renderDrawLayer = (resolution: number) => {
  const onAreaDrawn = jest.fn();
  const onDrawRejected = jest.fn();
  drawHandlers.length = 0;
  render(
    <AreaLayer
      map={makeMap(resolution)}
      doc={createBlankDoc()}
      activeWindowId={null}
      selectedAreaId={null}
      tool="draw"
      onSelectArea={jest.fn()}
      onAreaDrawn={onAreaDrawn}
      onAreaModified={jest.fn()}
      onDrawRejected={onDrawRejected}
    />,
  );
  expect(drawHandlers).toHaveLength(1);
  return { onAreaDrawn, onDrawRejected, fireDrawEnd: (ring: number[][]) => drawHandlers[0]({ feature: drawFeature(ring) }) };
};

describe('WinterAreaLayer draw validation', () => {
  it('rejects a self-intersecting bowtie instead of committing it', () => {
    const { onAreaDrawn, onDrawRejected, fireDrawEnd } = renderDrawLayer(1);
    fireDrawEnd([[0, 0], [100, 100], [100, 0], [0, 100], [0, 0]]);
    expect(onAreaDrawn).not.toHaveBeenCalled();
    expect(onDrawRejected).toHaveBeenCalledWith(expect.stringMatching(/cross/i));
  });

  it('rejects a sub-pixel triangle instead of committing it', () => {
    const { onAreaDrawn, onDrawRejected, fireDrawEnd } = renderDrawLayer(1);
    fireDrawEnd([[0, 0], [1, 0], [0.5, 1], [0, 0]]);
    expect(onAreaDrawn).not.toHaveBeenCalled();
    expect(onDrawRejected).toHaveBeenCalledWith(expect.stringMatching(/too small/i));
  });

  it('still commits a valid polygon unchanged', () => {
    const { onAreaDrawn, onDrawRejected, fireDrawEnd } = renderDrawLayer(1);
    fireDrawEnd([[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]]);
    expect(onDrawRejected).not.toHaveBeenCalled();
    expect(onAreaDrawn).toHaveBeenCalledWith({
      type: 'Polygon',
      coordinates: [[
        [expect.any(Number), expect.any(Number)],
        [expect.any(Number), expect.any(Number)],
        [expect.any(Number), expect.any(Number)],
        [expect.any(Number), expect.any(Number)],
        [expect.any(Number), expect.any(Number)],
      ]],
    });
  });
});

const AREA_ID = 'area-1';
const SELECT_DOC: WinterForecastDoc = {
  ...createBlankDoc(),
  layers: [{
    id: 'layer-1', name: 'Snow', kind: 'snow', mode: 'categorical', threshold: '',
    visible: true, activeCategoryId: null, categories: [],
  }],
  areas: [{
    id: AREA_ID, windowId: null, layerId: 'layer-1', categoryId: null,
    // A 1 x 1 degree square: roughly 111 km per side, far above the pixel floor at zoom 1.
    geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] },
  }],
};

const HOLE_RING = [[0.3, 0.3], [0.6, 0.3], [0.6, 0.6], [0.3, 0.6], [0.3, 0.3]];
const HOLE_DOC: WinterForecastDoc = {
  ...SELECT_DOC,
  areas: [{
    ...SELECT_DOC.areas[0],
    geometry: { type: 'Polygon', coordinates: [SELECT_DOC.areas[0].geometry.coordinates[0], HOLE_RING] },
  }],
};

const renderSelectLayer = (
  onAreaModified: jest.Mock,
  onDrawRejected: jest.Mock,
  doc: WinterForecastDoc = SELECT_DOC,
) => {
  for (const key of Object.keys(modifyHandlers)) delete modifyHandlers[key];
  render(
    <AreaLayer
      map={makeMap(1)}
      doc={doc}
      activeWindowId={null}
      selectedAreaId={AREA_ID}
      tool="select"
      onSelectArea={jest.fn()}
      onAreaDrawn={jest.fn()}
      onAreaModified={onAreaModified}
      onDrawRejected={onDrawRejected}
    />,
  );
  const modifyOptions = (Modify as unknown as jest.Mock).mock.calls.at(-1)?.[0] as { features: { getArray: () => Feature[] } };
  const feature = modifyOptions.features.getArray()[0] as Feature<Polygon>;
  // Takes every ring of the polygon, in order: outer ring first, then holes.
  const drag = (rings: number[][][]) => {
    modifyHandlers.modifystart?.forEach((handler) => handler());
    feature.getGeometry()?.setCoordinates(rings);
    modifyHandlers.modifyend?.forEach((handler) => handler());
  };
  return { feature, drag };
};

describe('WinterAreaLayer vertex edit validation', () => {
  beforeEach(() => {
    (Modify as unknown as jest.Mock).mockClear();
  });

  // Each case edits the outer ring of the square, using its map extent.
  it.each([
    {
      name: 'crosses itself',
      ring: ([x0, y0, x1, y1]: number[]) => [[x0, y0], [x1, y1], [x1, y0], [x0, y1], [x0, y0]],
      message: /cross itself.*undone/i,
    },
    {
      name: 'shrinks below a visible size',
      ring: ([x0, y0]: number[]) => [[x0, y0], [x0 + 0.5, y0], [x0 + 0.5, y0 + 0.5], [x0, y0 + 0.5], [x0, y0]],
      message: /too small.*undone/i,
    },
  ])('refuses a vertex drag that $name and reverts the geometry', ({ ring, message }) => {
    const onAreaModified = jest.fn();
    const onDrawRejected = jest.fn();
    const { feature, drag } = renderSelectLayer(onAreaModified, onDrawRejected);
    const committed = feature.getGeometry()?.getCoordinates();
    const extent = feature.getGeometry()?.getExtent() ?? [0, 0, 0, 0];
    drag([ring(extent)]);
    expect(onAreaModified).not.toHaveBeenCalled();
    expect(onDrawRejected).toHaveBeenCalledWith(expect.stringMatching(message));
    expect(feature.getGeometry()?.getCoordinates()).toEqual(committed);
  });

  it('refuses a drag that makes a hole cross itself, even when the outer ring is valid', () => {
    const onAreaModified = jest.fn();
    const onDrawRejected = jest.fn();
    const { feature, drag } = renderSelectLayer(onAreaModified, onDrawRejected, HOLE_DOC);
    const committed = feature.getGeometry()?.getCoordinates();
    const outer = committed?.[0] ?? [];
    const [x0, y0, x1, y1] = feature.getGeometry()?.getExtent() ?? [0, 0, 0, 0];
    const hole = [[x0 + (x1 - x0) * 0.3, y0 + (y1 - y0) * 0.3], [x0 + (x1 - x0) * 0.6, y0 + (y1 - y0) * 0.6]];
    const [h0, h1] = hole;
    const holeBowtie = [h0, h1, [h1[0], h0[1]], [h0[0], h1[1]], h0];
    drag([outer, holeBowtie]);
    expect(onAreaModified).not.toHaveBeenCalled();
    expect(onDrawRejected).toHaveBeenCalledWith(expect.stringMatching(/cross itself.*undone/i));
    expect(feature.getGeometry()?.getCoordinates()).toEqual(committed);
  });

  it('still commits a valid vertex drag', () => {
    const onAreaModified = jest.fn();
    const onDrawRejected = jest.fn();
    const { feature, drag } = renderSelectLayer(onAreaModified, onDrawRejected);
    const [x0, y0, x1, y1] = feature.getGeometry()?.getExtent() ?? [0, 0, 0, 0];
    const dx = (x1 - x0) * 0.1;
    drag([[[x0 + dx, y0], [x1 + dx, y0], [x1 + dx, y1], [x0 + dx, y1], [x0 + dx, y0]]]);
    expect(onDrawRejected).not.toHaveBeenCalled();
    expect(onAreaModified).toHaveBeenCalledWith(AREA_ID, expect.objectContaining({ type: 'Polygon' }));
  });
});
