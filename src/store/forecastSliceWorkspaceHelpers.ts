import type { DayType } from '../types/outlooks';
import type { StandardGrouping, WorkflowMetadata } from '../types/workflow';
import type { UnknownAction } from '@reduxjs/toolkit';
import { getLocalCalendarDate } from '../utils/localDate';
import { readActionTimestamp } from './timestampMiddleware';
import { resolveForecastWorkspaceId } from '../config/forecastWorkspaces';
import { getFirstExposedOutlookType } from '../config/productExposureSelectors';
import type { ForecastState, SavedCycle } from './forecastSlice';

export const SAVED_CYCLES_LIMIT = 50;
/** Storage key for the workflow-active flag; persisted by the store subscription, not by reducers. */
export const WORKFLOW_ACTIVE_STORAGE_KEY = 'gfc-active-forecast-workflow';

/** Resolves the local calendar date from an action's stamped timestamp instead of the clock. */
export const getActionLocalCalendarDate = (action: UnknownAction): string =>
  getLocalCalendarDate(new Date(readActionTimestamp(action)));

/**
 * Builds a collision-free, deterministic saved-cycle id. The sequence is the
 * highest trailing number already used among saved cycles, plus one, so
 * replaying the same action sequence from the same state produces the same ids
 * while deleting a cycle can never cause a later id to collide.
 */
export const createSavedCycleId = (state: ForecastState, now: string): string => {
  const highest = (state.savedCycles ?? []).reduce((max, cycle) => {
    const match = /-(\d+)$/.exec(cycle?.id ?? '');
    const sequence = match ? Number(match[1]) : 0;
    return Number.isFinite(sequence) && sequence > max ? sequence : max;
  }, 0);
  return `cycle-${now}-${highest + 1}`;
};

/** Resolves the starting forecast day implied by a workflow template's first grouping. */
export const getWorkflowStartDay = (template?: WorkflowMetadata): DayType => {
  const firstGrouping = template?.groupings[0];
  if (firstGrouping === 'day2') return 2;
  if (firstGrouping === 'day3') return 3;
  if (firstGrouping === 'day4-8') return 4;
  return 1;
};

/** Keeps only standard groupings used by completion validation. */
export const getWorkflowValidationGroupings = (
  template?: WorkflowMetadata,
): StandardGrouping[] | undefined => {
  const standardGroupings = (template?.groupings ?? []).filter(
    (grouping): grouping is StandardGrouping =>
      grouping === 'day1' || grouping === 'day2' || grouping === 'day3' || grouping === 'day4-8',
  );
  return standardGroupings.length > 0 ? standardGroupings : undefined;
};

/** Bumps the cycle generation when the active forecast document is fully replaced. */
export const advanceCycleGeneration = (state: ForecastState) => {
  state.cycleGeneration = (state.cycleGeneration ?? 0) + 1;
};

/** Normalizes hydrated cycle ownership so direct or legacy payloads cannot bypass Severe fallback. */
export const normalizeCycleWorkspace = (cycle: SavedCycle | null | undefined): SavedCycle | null => {
  if (!cycle || typeof cycle !== 'object') return null;
  return {
    ...cycle,
    workspaceId: resolveForecastWorkspaceId(cycle.workspaceId),
  };
};

/**
 * Returns neutral tool and custom-editor selection defaults for a workspace.
 * Workspace identity owns editor context; editor state only tracks selected
 * custom layers and categories.
 */
export const createWorkspaceEditorDefaults = (): Pick<ForecastState, 'drawingState' | 'customEditor'> => ({
  drawingState: {
    activeOutlookType: getFirstExposedOutlookType() ?? 'tornado',
    activeProbability: '2%',
    isSignificant: false,
  },
  customEditor: {
    activeLayerId: null,
    activeCategoryId: null,
  },
});
