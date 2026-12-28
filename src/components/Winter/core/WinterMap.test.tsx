/**
 * Unit tests for WinterMap: verifies accessible region semantics, keyboard
 * event target binding, and restored OpenLayers Zoom controls.
 */
import { render, screen } from '@testing-library/react';
import OLMap from 'ol/Map';
import Zoom from 'ol/control/Zoom';
import type View from 'ol/View';
import { fromLonLat, toLonLat, transformExtent } from 'ol/proj';
import { WinterMap } from './WinterMap';
import { createBlankDoc, createExampleDoc, getWinterOpeningBounds } from './winterModel';

const mockView = { fit: jest.fn() };
const mockMapInstance = {
  updateSize: jest.fn(),
  getSize: jest.fn(() => [800, 600]),
  getView: jest.fn(() => mockView),
  addLayer: jest.fn(),
  removeLayer: jest.fn(),
  setTarget: jest.fn(),
  on: jest.fn(),
  un: jest.fn(),
};

jest.mock('ol/Map', () => jest.fn(() => mockMapInstance));
jest.mock('ol-mapbox-style', () => ({ apply: jest.fn() }));
jest.mock('../../../lib/openFreeMap', () => ({
  getOpenFreeMapStyleSet: jest.fn(() => Promise.reject(new Error('offline'))),
}));
jest.mock('./WinterAreaLayer', () => ({
  AreaLayer: () => null,
}));

describe('WinterMap', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders a focusable map region and configures keyboard navigation with Zoom controls', () => {
    render(
      <WinterMap
        doc={createBlankDoc()}
        activeWindowId={null}
        selectedAreaId={null}
        tool="select"
        onSelectArea={jest.fn()}
        onAreaDrawn={jest.fn()}
        onAreaModified={jest.fn()}
      />,
    );

    const viewport = screen.getByRole('region', { name: 'Winter forecast map' });
    expect(viewport).toHaveAttribute('tabindex', '0');
    expect(viewport).toHaveAttribute('aria-roledescription', 'interactive map');
    expect(viewport).toHaveAttribute('data-testid', 'winter-map');
    expect(viewport).not.toHaveAttribute('role', 'application');
    expect(viewport).toHaveAccessibleDescription(/arrow keys/i);

    expect(OLMap).toHaveBeenCalledTimes(1);
    const mapOptions = jest.mocked(OLMap).mock.calls[0]?.[0];
    expect(mapOptions?.target).toBe(viewport);
    expect(mapOptions?.keyboardEventTarget).toBe(viewport);
    expect(Array.isArray(mapOptions?.controls)).toBe(true);
    expect((mapOptions?.controls as unknown[])[0]).toBeInstanceOf(Zoom);
  });

  it('lets the view center move outside the Great Lakes box and zoom out like the Severe map', () => {
    render(
      <WinterMap
        doc={createBlankDoc()}
        activeWindowId={null}
        selectedAreaId={null}
        tool="select"
        onSelectArea={jest.fn()}
        onAreaDrawn={jest.fn()}
        onAreaModified={jest.fn()}
      />,
    );
    const view = jest.mocked(OLMap).mock.calls[0]?.[0]?.view as View;

    view.setCenter(fromLonLat([-75, 40]));
    const [lon, lat] = toLonLat(view.getCenter() ?? [0, 0]);
    expect(lon).toBeCloseTo(-75, 2);
    expect(lat).toBeCloseTo(40, 2);

    view.setZoom(2);
    expect(view.getZoom()).toBe(2);
  });

  it('re-frames once when saved areas arrive after the map has loaded', () => {
    const { rerender } = render(
      <WinterMap doc={createBlankDoc()} activeWindowId={null} selectedAreaId={null} tool="select"
        onSelectArea={jest.fn()} onAreaDrawn={jest.fn()} onAreaModified={jest.fn()} />,
    );
    mockView.fit.mockClear();
    const loaded = createExampleDoc();

    rerender(
      <WinterMap doc={loaded} activeWindowId={null} selectedAreaId={null} tool="select"
        onSelectArea={jest.fn()} onAreaDrawn={jest.fn()} onAreaModified={jest.fn()} />,
    );

    const bounds = getWinterOpeningBounds(loaded, loaded.activeWindowId);
    expect(mockView.fit).toHaveBeenCalledTimes(1);
    expect(mockView.fit).toHaveBeenCalledWith(
      transformExtent([bounds.west, bounds.south, bounds.east, bounds.north], 'EPSG:4326', 'EPSG:3857'),
      expect.objectContaining({ maxZoom: 6 }),
    );
  });

  it('does not re-frame saved areas after the user has moved the map', () => {
    const { rerender } = render(
      <WinterMap doc={createBlankDoc()} activeWindowId={null} selectedAreaId={null} tool="select"
        onSelectArea={jest.fn()} onAreaDrawn={jest.fn()} onAreaModified={jest.fn()} />,
    );
    const userUse = jest.mocked(mockMapInstance.on).mock.calls.find(([type]) => type === 'pointerdrag')?.[1] as () => void;
    expect(userUse).toBeDefined();
    userUse();
    mockView.fit.mockClear();

    rerender(
      <WinterMap doc={createExampleDoc()} activeWindowId={null} selectedAreaId={null} tool="select"
        onSelectArea={jest.fn()} onAreaDrawn={jest.fn()} onAreaModified={jest.fn()} />,
    );

    expect(mockView.fit).not.toHaveBeenCalled();
  });
});
