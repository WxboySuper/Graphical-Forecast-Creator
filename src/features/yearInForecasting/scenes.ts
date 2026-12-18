/**
 * Scene order and data gating.
 *
 * A scene only appears when the data it needs exists. Sparse data drops the focus journey,
 * the shift separation, the hazard guess, and the graded-day scene instead of showing empty
 * or zero-filled versions of them.
 */
import { getFocusStops, getHazardSlices } from './derive';
import type { YearInForecastingData } from './fixtures';

export type SceneId =
  | 'cover'
  | 'volume'
  | 'rhythm'
  | 'journey'
  | 'split'
  | 'hazards'
  | 'graded'
  | 'convective'
  | 'title'
  | 'card';

/** Short neutral names used for scene navigation labels and progress controls. */
export const SCENE_LABELS: Record<SceneId, string> = {
  cover: 'Cover',
  volume: 'The year in numbers',
  rhythm: 'Forecasts by month',
  journey: 'Where focus moved',
  split: 'The shift',
  hazards: 'Hazard mix',
  graded: 'Graded forecasts',
  convective: 'Convective season',
  title: 'Your forecaster type',
  card: 'Share card',
};

/** Ordered scenes for a data set, with scenes that lack their input removed. */
export const getScenes = (data: YearInForecastingData): SceneId[] => {
  const scenes: SceneId[] = ['cover', 'volume', 'rhythm'];

  const hasFocusTrail = getFocusStops(data).length >= 2;
  if (hasFocusTrail) {
    scenes.push('journey', 'split');
  }

  if (getHazardSlices(data) !== null) {
    scenes.push('hazards');
  }

  if (data.gradedForecasts > 0 && data.bestGradedDay !== null) {
    scenes.push('graded');
  }

  scenes.push('convective', 'title', 'card');
  return scenes;
};
