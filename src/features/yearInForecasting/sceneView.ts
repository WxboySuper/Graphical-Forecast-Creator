/** Maps scene state to map-world inputs and footer labels. */
import type { YearCopy } from './copyTypes';
import { CONVECTIVE_WINDOW_MONTHS } from './derive';
import type { MapFrame, MapMode } from './mapCamera';
import type { SceneId } from './scenes';

/** Camera framing for scenes that do not drive the camera themselves. */
export const SCENE_FRAMES: Partial<Record<SceneId, MapFrame>> = {
  cover: { lon: -95.2, lat: 38.4, zoom: 1.12 },
  volume: { lon: -96.4, lat: 37.6, zoom: 1.02 },
  rhythm: { lon: -96.4, lat: 37.6, zoom: 1.02 },
  journey: { lon: -94, lat: 37, zoom: 1.02 },
  split: { lon: -96.4, lat: 37.6, zoom: 1.02 },
  hazards: { lon: -96.4, lat: 37.6, zoom: 1.02 },
  graded: { lon: -95.2, lat: 37.2, zoom: 1.05 },
  convective: { lon: -95.2, lat: 36.2, zoom: 1.1 },
  title: { lon: -96.2, lat: 37.6, zoom: 1.02 },
  card: { lon: -96.2, lat: 37.6, zoom: 1.02 },
};

interface SceneStateOptions {
  sceneId: SceneId;
  rhythmHighlight: number[] | null;
}

/** Selects the map-world mode for the active scene. */
export const mapModeForScene = ({ sceneId, rhythmHighlight }: SceneStateOptions): MapMode => {
  if (sceneId === 'journey') return 'journey';
  if (sceneId === 'cover') return 'cover';
  if (sceneId === 'convective') return 'highlight';
  if (sceneId === 'rhythm' && rhythmHighlight !== null) return 'highlight';
  return 'ambient';
};

/** Selects which months to emphasise in highlight mode. */
export const highlightMonthsForScene = ({ sceneId, rhythmHighlight }: SceneStateOptions): readonly number[] | null => {
  if (sceneId === 'convective') return CONVECTIVE_WINDOW_MONTHS;
  if (sceneId === 'rhythm') return rhythmHighlight;
  return null;
};

/** Camera framing for scenes that do not drive the camera themselves. */
export const frameForScene = ({ sceneId }: { sceneId: SceneId }): MapFrame => SCENE_FRAMES[sceneId] ?? SCENE_FRAMES.cover!;

/** Label for the footer next button on the cover, middle, and last scenes. */
export const nextButtonLabel = ({
  copy,
  index,
  total,
}: {
  copy: YearCopy;
  index: number;
  total: number;
}): string => {
  if (index === 0) return copy.cover.cta;
  if (index === total - 1) return copy.chrome.end;
  return copy.chrome.next;
};
