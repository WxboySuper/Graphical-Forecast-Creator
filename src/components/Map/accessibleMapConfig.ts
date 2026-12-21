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

/** Builds OpenLayers MapOptions with keyboardEventTarget and accessible zoom controls. */
export const createAccessibleMapConfig = ({
  target,
  controls,
  zoomOnlyControls = false,
  ...rest
}: AccessibleMapConfigOptions): MapOptions => {
  let resolvedControls = controls;
  if (resolvedControls === undefined && zoomOnlyControls) {
    resolvedControls = [new Zoom()];
  }

  return {
    ...rest,
    target,
    keyboardEventTarget: target,
    ...(resolvedControls !== undefined ? { controls: resolvedControls } : {}),
  };
};
