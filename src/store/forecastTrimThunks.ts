import { produce } from 'immer';
import type { ThunkAction } from '@reduxjs/toolkit';
import type { UnknownAction } from 'redux';
import type { OutlookData, DayType } from '../types/outlooks';
import type { CustomLayerCollection } from '../types/customProducts';
import type { TrimOutlookDataResult } from '../utils/outlookPolygonMasking/trimOutlookData';
import type { LandMaskStrategy } from '../utils/outlookPolygonMasking/types';
import type { RootState } from './index';
import { applyTrimmedCurrentDayOutlooks } from './forecastSlice';

/** Trims the active day after loading the geometry code on demand. */
export const trimCurrentDayOutlooksToLand = ({
  strategy,
  day,
}: {
  strategy: LandMaskStrategy;
  day?: DayType;
}): ThunkAction<Promise<void>, RootState, unknown, UnknownAction> => async (dispatch, getState) => {
  const forecast = getState().forecast;
  const targetDay = day ?? forecast.forecastCycle.currentDay;
  const cycleGeneration = forecast.cycleGeneration;
  const cycleDate = forecast.forecastCycle.cycleDate;
  const dayData = forecast.forecastCycle.days[targetDay];
  if (!dayData) {
    return;
  }

  const [{ getCachedLandMask }, trimModule] = await Promise.all([
    import('../utils/outlookPolygonMasking/landMaskRuntime'),
    import('../utils/outlookPolygonMasking/trimOutlookData'),
  ]);
  const landMask = getCachedLandMask(strategy);
  if (!landMask) {
    return;
  }

  // One result covers standard outlook maps and custom layer features together.
  const result: TrimOutlookDataResult = trimModule.createTrimResult();
  const data = produce(dayData.data, (draft) => {
    trimModule.trimOutlookDataInPlace(draft as unknown as OutlookData, landMask, strategy, result);
  });
  const customLayers = dayData.customLayers
    ? produce(dayData.customLayers, (draft) => {
      trimModule.trimCustomLayersInPlace(draft as unknown as CustomLayerCollection, landMask, strategy, result);
    })
    : undefined;

  dispatch(applyTrimmedCurrentDayOutlooks({
    day: targetDay,
    cycleGeneration,
    cycleDate,
    data,
    customLayers,
    result,
  }));
};
