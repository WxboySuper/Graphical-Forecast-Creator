/**
 * Unit tests for createAccessibleMapConfig: verifies keyboardEventTarget binding
 * and Zoom control defaults for OpenLayers map instances.
 */
import View from 'ol/View';
import Zoom from 'ol/control/Zoom';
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
