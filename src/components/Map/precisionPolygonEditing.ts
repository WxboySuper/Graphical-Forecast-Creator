/**
 * File: src/components/Map/precisionPolygonEditing.ts
 * Purpose: Provides precision polygon editing operations and geometry normalization.
 */

export const PAN_MODE_VERTEX_EDIT_HELP =
  'Pan mode: drag map to move, scroll to zoom. Click a polygon for details; Alt or Shift+click a vertex to remove it.';

export interface MapToolbarHelpOptions {
  interactionMode: 'pan' | 'draw' | 'delete' | 'edit';
  editBehavior: 'step' | 'assign';
  stepDirection: 'up' | 'down';
  activeProbability: string;
  paintBucketFeedback: string | null;
}

/** Returns the map toolbar help copy for the active interaction mode. */
export const getMapToolbarHelpText = ({
  interactionMode,
  editBehavior,
  stepDirection,
  activeProbability,
  paintBucketFeedback,
}: MapToolbarHelpOptions): string => {
  if (interactionMode === 'draw') {
    return 'Draw mode: click to place points, double-click to finish polygon.';
  }
  if (interactionMode === 'delete') {
    return 'Delete mode: click any polygon to remove it.';
  }
  if (interactionMode === 'edit') {
    return editBehavior === 'step'
      ? `Edit (Step): ${stepDirection === 'up' ? 'click to raise risk' : 'click to lower risk'}. Shift+click also lowers.`
      : (paintBucketFeedback ?? `Edit (Set): click a polygon to apply the active risk (${activeProbability}).`);
  }
  return PAN_MODE_VERTEX_EDIT_HELP;
};

/** Returns whether an OpenLayers feature belongs to the selected editable outlook tier. */
export const matchesPrecisionEditTier = (
  feature: { get: (key: string) => unknown },
  outlookType: string,
  probability: string,
): boolean =>
  feature.get('outlookType') === outlookType && feature.get('probability') === probability;
