/**
 * Unit tests for the Winter draw handler: a bowtie or sub-pixel polygon is never
 * committed silently, and a valid polygon still reaches onAreaDrawn.
 */
import { render } from '@testing-library/react';
import type OLMap from 'ol/Map';
import Feature from 'ol/Feature';
import Polygon from 'ol/geom/Polygon';
import { AreaLayer } from './WinterAreaLayer';
import { createBlankDoc } from './winterModel';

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
jest.mock('ol/interaction/Modify', () => ({ __esModule: true, default: jest.fn(() => ({ set: jest.fn(), on: jest.fn() })) }));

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
