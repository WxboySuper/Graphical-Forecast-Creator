/**
 * Unit tests for WinterMap: verifies accessible region semantics, keyboard
 * event target binding, and restored OpenLayers Zoom controls.
 */
import { render, screen } from '@testing-library/react';
import OLMap from 'ol/Map';
import Zoom from 'ol/control/Zoom';
import type View from 'ol/View';
import { fromLonLat, toLonLat } from 'ol/proj';
import { WinterMap } from './WinterMap';
import { createBlankDoc } from './winterModel';

const mockMapInstance = {
  updateSize: jest.fn(),
  getSize: jest.fn(() => [800, 600]),
  getView: jest.fn(() => ({ fit: jest.fn() })),
  addLayer: jest.fn(),
  removeLayer: jest.fn(),
  setTarget: jest.fn(),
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
});
