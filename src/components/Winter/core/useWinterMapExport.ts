/**
 * Winter adapter for the shared map-image export hook. It exposes the Winter
 * OpenLayers map through the shared map handle contract and points the export
 * pipeline at Winter's live legend and map stage.
 */
import { useMemo, type RefObject } from 'react';
import type OLMap from 'ol/Map';
import { isExportMapExposed } from '../../../config/productExposureSelectors';
import { trackEvent } from '../../../lib/telemetry/events';
import { useExportMap } from '../../DrawingTools/useExportMap';
import type { ForecastMapHandle } from '../../Map/ForecastMap';
import type { WinterNotify } from './winterTypes';

export const WINTER_EXPORT_FILENAME_PREFIX = 'winter-forecast-map';
export const WINTER_EXPORT_ROOT_SELECTOR = '.winter-map-export-root';
export const WINTER_LEGEND_SELECTOR = '.winter-legend__panel';
export const WINTER_EXPORT_HIDDEN_SELECTORS = ['.winter-legend__toggle'];

const createWinterMapHandle = (map: OLMap): ForecastMapHandle => ({
  getMap: () => map,
  getEngine: () => 'openlayers',
  getView: () => {
    const view = map.getView();
    const center = view.getCenter();
    return {
      center: [center?.[0] ?? 0, center?.[1] ?? 0],
      zoom: view.getZoom() ?? 0,
    };
  },
});

export const useWinterMapExport = (map: OLMap | null, notify: WinterNotify) => {
  const mapRef = useMemo<RefObject<ForecastMapHandle | null>>(
    () => ({ current: map ? createWinterMapHandle(map) : null }),
    [map],
  );
  const onExported = useMemo(() => () => trackEvent('winter_exported', 'jpeg'), []);
  return useExportMap({
    mapRef,
    isExportDisabled: !isExportMapExposed(),
    addToast: notify,
    filenamePrefix: WINTER_EXPORT_FILENAME_PREFIX,
    legendSelector: WINTER_LEGEND_SELECTOR,
    exportRootSelector: WINTER_EXPORT_ROOT_SELECTOR,
    hiddenSelectors: WINTER_EXPORT_HIDDEN_SELECTORS,
    onExported,
  });
};
