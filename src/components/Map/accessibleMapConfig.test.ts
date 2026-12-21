/**
 * Unit tests for createAccessibleMapConfig: verifies keyboardEventTarget binding
 * and Zoom control defaults for OpenLayers map instances.
 */
import View from 'ol/View';
import Zoom from 'ol/control/Zoom';
import { within } from '@testing-library/react';
import { createAccessibleMapConfig } from './accessibleMapConfig';

describe('createAccessibleMapConfig', () => {
  it('binds target and keyboardEventTarget to the focusable map container', () => {
    const target = document.createElement('div');
    const view = new View({ center: [0, 0], zoom: 4 });

    const config = createAccessibleMapConfig({
      target,
      layers: [],
      view,
    });

    expect(config.target).toBe(target);
    expect(config.keyboardEventTarget).toBe(target);
    expect(config.view).toBe(view);
    expect(config.controls).toBeUndefined();
  });

  it('provides an OpenLayers Zoom control when zoomOnlyControls is enabled', () => {
    const target = document.createElement('div');

    const config = createAccessibleMapConfig({
      target,
      layers: [],
      zoomOnlyControls: true,
    });

    expect(config.keyboardEventTarget).toBe(target);
    expect(Array.isArray(config.controls)).toBe(true);
    const controls = config.controls as unknown[];
    expect(controls).toHaveLength(1);
    expect(controls[0]).toBeInstanceOf(Zoom);
  });

  it('labels the zoom buttons with accessible names instead of symbols', () => {
    const target = document.createElement('div');

    const config = createAccessibleMapConfig({
      target,
      layers: [],
      zoomOnlyControls: true,
    });

    const [zoom] = config.controls as Zoom[];
    const element = (zoom as unknown as { element: HTMLElement }).element;
    document.body.appendChild(element);
    try {
      expect(within(element).getByRole('button', { name: 'Zoom in' })).toHaveClass('ol-zoom-in');
      expect(within(element).getByRole('button', { name: 'Zoom out' })).toHaveClass('ol-zoom-out');
    } finally {
      element.remove();
    }
  });

  it('preserves explicit controls when supplied by the caller', () => {
    const target = document.createElement('div');
    const zoom = new Zoom();

    const config = createAccessibleMapConfig({
      target,
      layers: [],
      controls: [zoom],
      zoomOnlyControls: true,
    });

    expect(config.controls).toEqual([zoom]);
  });
});
