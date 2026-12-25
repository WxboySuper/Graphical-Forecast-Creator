/**
 * Map-export hook. It captures the active OpenLayers map, formats export
 * metadata, and exposes image/download state to drawing-tool controls.
 */
import { useState, useCallback, type RefObject } from 'react';
import { exportMapAsImage, downloadDataUrl, getFormattedDate } from '../../utils/exportUtils';
import type OLMap from 'ol/Map';
import { ForecastMapHandle } from '../Map/ForecastMap';
import type { MapAdapterHandle } from '../../maps/contracts';
import { trackEvent } from '../../lib/telemetry/events';

type ExportToast = (message: string, type?: 'info' | 'success' | 'warning' | 'error') => void;

export interface UseExportMapParams {
  mapRef: RefObject<ForecastMapHandle | null>;
  isExportDisabled: boolean;
  addToast: ExportToast;
  /** File name prefix placed before the timestamp. Defaults to `forecast-outlook`. */
  filenamePrefix?: string;
  /** Live legend selector inside the export root. Defaults to the shared `.map-legend`. */
  legendSelector?: string;
  /** Ancestor selector that defines the export root. Defaults to the shared map containers. */
  exportRootSelector?: string;
  /** Workspace-specific controls to hide in the cloned export root. */
  hiddenSelectors?: string[];
  /** Runs after a successful download so a workspace can record its own export event. */
  onExported?: () => void;
  /** Prepares the map before capture and returns a restore callback that runs after it. */
  prepareCapture?: (map: OLMap) => () => void;
}

interface PerformExportOptions {
  filenamePrefix?: string;
  legendSelector?: string;
  exportRootSelector?: string;
  hiddenSelectors?: string[];
  onExported?: () => void;
  prepareCapture?: (map: OLMap) => () => void;
}

/** Captures the map image, running the optional prepareCapture hook around the capture only. */
async function captureForExport(
  map: OLMap,
  title: string | undefined,
  options: PerformExportOptions
): Promise<string> {
  const restoreCapture = options.prepareCapture?.(map);
  try {
    return await exportMapAsImage(map, {
      title: title || undefined,
      format: 'jpeg',
      quality: 0.92,
      includeLegendAndStatus: true,
      legendSelector: options.legendSelector,
      exportRootSelector: options.exportRootSelector,
      hiddenSelectors: options.hiddenSelectors,
    });
  } finally {
    restoreCapture?.();
  }
}

/**
 * Perform the actual export (generate image, download, and toast result).
 * Extracted to reduce complexity inside the hook and keep side-effects isolated.
 */
async function performExport(
  map: OLMap,
  title: string | undefined,
  addToast: ExportToast,
  options: PerformExportOptions = {}
): Promise<void> {
  try {
    const dataUrl = await captureForExport(map, title, options);

    const filename = `${options.filenamePrefix ?? 'forecast-outlook'}-${getFormattedDate()}.jpg`;
    downloadDataUrl(dataUrl, filename);
    trackEvent('forecast_exported', 'jpeg');
    options.onExported?.();
    addToast('Export download started. Choose a save location to finish.', 'info');
  } catch (err) {
    addToast('Failed to export the map. Please try again.', 'error');
    throw err;
  }
}

/**
 * Validate common preconditions for running an export. Shows user-facing toasts
 * when a precondition fails. Kept as a top-level function to reduce hook complexity
 * and keep branching out of the hook body for easier testing.
 */
const validateExportPreconditions = (
  current: MapAdapterHandle<unknown> | null,
  isExportDisabled: boolean,
  addToast: ExportToast
): boolean => {
  if (isExportDisabled) {
    addToast('The export feature is currently unavailable due to an issue. Please check back later or visit the GitHub repository for more information.', 'warning');
    return false;
  }

  if (!current) {
    addToast('Map reference not available. Cannot export.', 'error');
    return false;
  }

  const map = current.getMap();
  if (!map) {
    addToast('Map not fully loaded. Please try again.', 'error');
    return false;
  }

  return true;
};

/**
 * Hook to manage map export actions (open modal, generate image, download).
 *
 * @param param0 - mapRef, isExportDisabled, addToast, and optional file/legend/event overrides
 * @returns { isExporting, isModalOpen, initiateExport, confirmExport, cancelExport }
 */
export const useExportMap = ({
  mapRef,
  isExportDisabled,
  addToast,
  filenamePrefix,
  legendSelector,
  exportRootSelector,
  hiddenSelectors,
  onExported,
  prepareCapture,
}: UseExportMapParams) => {
  const [isExporting, setIsExporting] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const initiateExport = useCallback(() => {
    if (!validateExportPreconditions(mapRef.current, isExportDisabled, addToast)) return;
    // Open modal to get title
    setIsModalOpen(true);
  }, [mapRef, isExportDisabled, addToast]);

  const confirmExport = useCallback(async (title: string) => {
    setIsModalOpen(false); // Close modal

    const current = mapRef.current;
    if (!validateExportPreconditions(current, isExportDisabled, addToast)) return;
    if (!current) return;

    const map = current.getMap();
    if (!map) return;

    try {
      setIsExporting(true);
      await performExport(map, title || undefined, addToast, {
        filenamePrefix,
        legendSelector,
        exportRootSelector,
        hiddenSelectors,
        onExported,
        prepareCapture,
      });
    } catch {
      // performExport already handles user-facing error toasts
    } finally {
      setIsExporting(false);
    }
  }, [mapRef, isExportDisabled, addToast, filenamePrefix, legendSelector, exportRootSelector, hiddenSelectors, onExported, prepareCapture]);

  const cancelExport = useCallback(() => {
    setIsModalOpen(false);
  }, []);

  return { isExporting, isModalOpen, initiateExport, confirmExport, cancelExport };
};

