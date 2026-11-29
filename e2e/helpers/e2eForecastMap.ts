/**
 * Minimal OpenLayers map surface used by land-mask sliver Playwright helpers.
 * Keep in sync with the inline `E2eForecastMap` in `installLandmaskSliverObservers` (browser init scripts cannot import this module).
 */
export type E2eForecastMap = {
  getPixelFromCoordinate: (coordinate: number[]) => number[] | undefined;
  getTargetElement: () => HTMLElement;
  getLayers: () => {
    getArray: () => Array<{
      getSource?: () => {
        getFeatures?: () => Array<{
          get?: (key: string) => unknown;
          getId?: () => unknown;
          getGeometry?: () => {
            getType?: () => string;
            getCoordinates?: () => number[][][] | number[][][][];
          } | undefined;
        }>;
      } | undefined;
    }>;
  };
};
