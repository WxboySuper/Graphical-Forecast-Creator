/** Minimal OpenLayers map surface used by land-mask sliver Playwright helpers. */
export type E2eForecastMap = {
  getPixelFromCoordinate: (coordinate: number[]) => number[] | undefined;
  getTargetElement: () => HTMLElement;
  getLayers: () => {
    getArray: () => Array<{
      getSource?: () => {
        getFeatures?: () => Array<{
          get?: (key: string) => unknown;
          getGeometry?: () => {
            getType?: () => string;
            getCoordinates?: () => number[][][] | number[][][][];
          } | undefined;
        }>;
      } | undefined;
    }>;
  };
};