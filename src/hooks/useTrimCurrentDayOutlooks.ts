/**
 * Provides the current-day outlook trimming workflow used by forecast editing screens.
 * This hook owns UI state, store selection, and toast coordination; geometry trimming and land-mask calculation remain utility responsibilities.
 */
import { useCallback, useState } from 'react';
import { useDispatch, useSelector, useStore } from 'react-redux';
import type { AppDispatch, RootState } from '../store';
import { selectCurrentOutlooks } from '../store/forecastSlice';
import { trimCurrentDayOutlooksToLand } from '../store/forecastTrimThunks';
import type { AddToastFn } from '../components/Layout';
import { ensureLandMask } from '../utils/outlookPolygonMasking/landMaskRuntime';
import type { LandMaskStrategy } from '../utils/outlookPolygonMasking/types';
import { trimOutlookGeometry } from '../utils/outlookPolygonMasking/trimOutlookGeometry';
import { hasTrimmableOutlookPolygons } from '../utils/outlookPolygonMasking/trimOutlookData';
import type { Polygon, MultiPolygon } from 'geojson';

interface UseTrimCurrentDayOutlooksOptions {
  addToast: AddToastFn;
}

const trimSessionMatches = (
  forecast: RootState['forecast'],
  expected: { day: number; cycleDate: string; generation: number },
) => [
  forecast.cycleGeneration === expected.generation,
  forecast.forecastCycle.cycleDate === expected.cycleDate,
  forecast.forecastCycle.currentDay === expected.day,
].every(Boolean);

/** Runs the on-demand trim action after preloading the cached land mask. */
// @codescene(disable:"Complex Method")
export const useTrimCurrentDayOutlooks = ({ addToast }: UseTrimCurrentDayOutlooksOptions) => {
  const dispatch = useDispatch<AppDispatch>();
  const store = useStore<RootState>();
  const strategy = useSelector((state: RootState) => state.overlays.outlookTrimStrategy);
  const currentDay = useSelector((state: RootState) => state.forecast.forecastCycle.currentDay);
  const cycleDate = useSelector((state: RootState) => state.forecast.forecastCycle.cycleDate);
  const cycleGeneration = useSelector((state: RootState) => state.forecast.cycleGeneration);
  const currentOutlooks = useSelector(selectCurrentOutlooks);
  const currentCustomLayers = useSelector(
    (state: RootState) => state.forecast.forecastCycle.days[state.forecast.forecastCycle.currentDay]?.customLayers,
  );
  const [isTrimming, setIsTrimming] = useState(false);

  const trimCurrentDayOutlooks = useCallback(async () => {
    const trimDay = currentDay;
    const trimCycleDate = cycleDate;
    const trimCycleGeneration = cycleGeneration;
    setIsTrimming(true);
    try {
      const landMask = await ensureLandMask(strategy);
      if (!landMask) {
        addToast('Land mask could not be built for trimming.', 'error');
        return;
      }

      const latestCycle = store.getState().forecast;
      if (!trimSessionMatches(latestCycle, {
        day: trimDay,
        cycleDate: trimCycleDate,
        generation: trimCycleGeneration,
      })) {
        addToast('Forecast changed while the land mask was loading. Try trimming again.', 'info');
        return;
      }

      if (!hasTrimmableOutlookPolygons(currentOutlooks, currentCustomLayers)) {
        addToast(`No outlook polygons to trim on day ${trimDay}.`, 'info');
        return;
      }

      await dispatch(trimCurrentDayOutlooksToLand({ strategy, day: trimDay }));
      const result = store.getState().forecast.lastTrimResult;
      if (!result || result.failedCount > 0) {
        addToast(
          `Trimmed outlooks on day ${trimDay} with ${result?.failedCount ?? 0} failure(s).`,
          'error',
        );
      } else if (result.trimmedCount === 0 && result.removedCount === 0) {
        addToast(`No outlook polygons changed on day ${trimDay}.`, 'info');
      } else {
        addToast(
          `Trimmed outlooks on day ${trimDay}: ${result.trimmedCount} adjusted, ${result.removedCount} removed.`,
          'success',
        );
      }
    } catch (error) {
      addToast(
        error instanceof Error ? error.message : 'Failed to trim outlook polygons.',
        'error',
      );
    } finally {
      setIsTrimming(false);
    }
  }, [addToast, currentCustomLayers, currentDay, currentOutlooks, cycleDate, cycleGeneration, dispatch, store, strategy]);

  return { trimCurrentDayOutlooks, isTrimming };
};

/** Applies auto-trim to one geometry when enabled and not in preview-only mode. */
export const trimGeometryForAutoDraw = async (
  geometry: Polygon | MultiPolygon,
  strategy: LandMaskStrategy,
  autoOnDraw: boolean,
  previewOnly: boolean,
): Promise<Polygon | MultiPolygon | null> => {
  if (!autoOnDraw || previewOnly) {
    return geometry;
  }

  const landMask = await ensureLandMask(strategy);
  if (!landMask) {
    return geometry;
  }

  const trimmed = trimOutlookGeometry(geometry, landMask, strategy);
  if (trimmed.error) {
    throw new Error(trimmed.error);
  }
  return trimmed.geometry;
};
