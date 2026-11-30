/**
 * Minimal OpenLayers map surface used by land-mask sliver Playwright helpers.
 * Observer init scripts use this type-only import. `landmaskSliverOlPageFn.ts`
 * keeps a separate self-contained shape because Playwright serializes that function.
 */
export type E2eForecastMap = {
  getPixelFromCoordinate?: (coordinate: number[]) => number[] | undefined;
  getTargetElement?: () => HTMLElement;
  getLayers?: () => {
    getArray?: () => Array<{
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
