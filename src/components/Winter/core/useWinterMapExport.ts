/**
 * Winter adapter for the shared map-image export hook. It exposes the Winter
 * OpenLayers map through the shared map handle contract and points the export
 * pipeline at Winter's live legend and map stage.
 */
import { useMemo, type RefObject } from 'react';
import type OLMap from 'ol/Map';
import type Interaction from 'ol/interaction/Interaction';
import { isExportMapExposed } from '../../../config/productExposureSelectors';
import { trackEvent } from '../../../lib/telemetry/events';
import { useExportMap } from '../../DrawingTools/useExportMap';
import type { ForecastMapHandle } from '../../Map/ForecastMap';
import type { WinterNotify } from './winterTypes';
import { WINTER_VERTEX_HANDLE_KEY } from './winterVertexHandles';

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

interface VertexHandleSuspension {
  /** Captures still running on this map; editing returns only when the last one ends. */
  depth: number;
  /** Vertex-handle interactions this suspension switched off. */
  suspended: Set<Interaction>;
  stopWatching: () => void;
}

const suspensionByMap = new WeakMap<OLMap, VertexHandleSuspension>();

const isVertexHandle = (interaction: Interaction): boolean =>
  interaction.get(WINTER_VERTEX_HANDLE_KEY) === true;

/**
 * Turns off the vertex-edit interactions for the whole capture, including ones added
 * while it runs, so the selected area's handles are not drawn into the image. Overlapping
 * captures share one suspension. Returns the restore callback for this capture.
 */
const hideVertexHandles = (map: OLMap): (() => void) => {
  let suspension = suspensionByMap.get(map);
  if (!suspension) {
    const interactions = map.getInteractions();
    const suspended = new Set<Interaction>();
    const suspend = (interaction: Interaction) => {
      if (!isVertexHandle(interaction) || !interaction.getActive()) return;
      interaction.setActive(false);
      suspended.add(interaction);
    };
    const onAdd = (event: { element: Interaction }) => suspend(event.element);
    interactions.getArray().forEach(suspend);
    interactions.on('add', onAdd);
    suspension = {
      depth: 0,
      suspended,
      stopWatching: () => interactions.un('add', onAdd),
    };
    suspensionByMap.set(map, suspension);
  }
  const current = suspension;
  current.depth += 1;
  let restored = false;
  return () => {
    if (restored) return;
    restored = true;
    current.depth -= 1;
    if (current.depth > 0) return;
    current.stopWatching();
    current.suspended.forEach((interaction) => interaction.setActive(true));
    current.suspended.clear();
    suspensionByMap.delete(map);
  };
};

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
    prepareCapture: hideVertexHandles,
  });
};
