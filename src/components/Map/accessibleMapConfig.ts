/**
 * Shared OpenLayers Map configuration helper for keyboard accessibility.
 *
 * Ensures every OpenLayers map binds `keyboardEventTarget` to its focusable
 * viewport element (enabling built-in KeyboardPan and KeyboardZoom) and
 * provides an accessible Zoom control option for workspaces that omit the
 * default OpenLayers control suite.
 */
import type { MapOptions } from 'ol/Map';
import Zoom from 'ol/control/Zoom';
import { defaults as defaultInteractions } from 'ol/interaction/defaults';

export interface AccessibleMapConfigOptions
  extends Omit<MapOptions, 'target' | 'keyboardEventTarget'> {
  /** The focusable map viewport element rendered by AccessibleMapViewport. */
  target: HTMLElement;
  /**
   * When true and no explicit `controls` are supplied, installs only the
   * OpenLayers `Zoom` control so keyboard and single-pointer users retain
   * zoom buttons without adding default attribution or rotate chrome.
   */
  zoomOnlyControls?: boolean;
}

/** OpenLayers Zoom control that exposes accessible names instead of symbol glyphs. */
class AccessibleZoom extends Zoom {
  constructor() {
    super();
    this.labelButton('.ol-zoom-in', 'Zoom in');
    this.labelButton('.ol-zoom-out', 'Zoom out');
  }

  private labelButton(selector: string, label: string): void {
    this.element?.querySelector<HTMLButtonElement>(selector)?.setAttribute('aria-label', label);
  }
}

/** Builds OpenLayers MapOptions with keyboardEventTarget and accessible zoom controls. */
export const createAccessibleMapConfig = ({
  target,
  controls,
  zoomOnlyControls = false,
  interactions,
  ...rest
}: AccessibleMapConfigOptions): MapOptions => {
  let resolvedControls = controls;
  if (resolvedControls === undefined && zoomOnlyControls) {
    resolvedControls = [new AccessibleZoom()];
  }

  return {
    ...rest,
    target,
    keyboardEventTarget: target,
    // OpenLayers otherwise ignores drag and wheel on a focusable target until it has
    // focus, and AccessibleMapViewport gives focus up after every pointer press.
    interactions: interactions ?? defaultInteractions({ onFocusOnly: false }),
    ...(resolvedControls !== undefined ? { controls: resolvedControls } : {}),
  };
};
