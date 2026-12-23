/**
 * Forecast day-rollover transformations: this module derives the next cycle or
 * day state, carries workflow metadata, and preserves supported outlook data.
 * It owns pure rollover rules; storage, user prompts, and route orchestration
 * stay in their respective modules.
 */
import type { DayType, ForecastCycle, OutlookData, OutlookType } from '../types/outlooks';
import type { CycleMetadata, WorkflowMetadata } from '../types/workflow';
import { getWorkflowTemplateById } from '../components/ForecastWorkflow/workflowTemplates';
import { cloneEntries, cloneIntegratedCustomLayers } from './forecastSnapshotHelpers';
import { clearHistory } from './forecastHistory';
import { advanceCycleGeneration } from './forecastSliceWorkspaceHelpers';
import type { ForecastState } from './forecastSlice';
import { hasProbabilisticSource } from '../utils/categoricalLegacyMigration';

type DayBucket = 'day12' | 'day3' | 'day48';

interface CopyFeatureRule {
  sourceType: OutlookType;
  targetType: OutlookType;
}

const DIRECT_DAY12_COPY_TYPES: OutlookType[] = ['tornado', 'wind', 'hail', 'categorical'];

const COPY_FEATURE_RULES: Record<DayBucket, Record<DayBucket, CopyFeatureRule[]>> = {
  day12: {
    day12: DIRECT_DAY12_COPY_TYPES.map((type) => ({ sourceType: type, targetType: type })),
    day3: [{ sourceType: 'categorical', targetType: 'categorical' }],
    day48: [],
  },
  day3: {
    day12: [{ sourceType: 'categorical', targetType: 'categorical' }],
    day3: [
      { sourceType: 'totalSevere', targetType: 'totalSevere' },
      { sourceType: 'categorical', targetType: 'categorical' },
    ],
    day48: [],
  },
  day48: {
    day12: [],
    day3: [{ sourceType: 'day4-8', targetType: 'totalSevere' }],
    day48: [{ sourceType: 'day4-8', targetType: 'day4-8' }],
  },
};

/** Collapses the eight forecast days into the compatibility groups used for copying. */
const getDayBucket = (day: DayType): DayBucket => {
  if (day === 1 || day === 2) return 'day12';
  if (day === 3) return 'day3';
  return 'day48';
};

<<<<<<< HEAD
=======
/**
 * Turns generated categorical features into ordinary content on a copy or rollover
 * target whose probabilistic source does not travel with them, so
 * they can never be regenerated there; keeping `derivedFrom: 'auto-generated'`
 * would leave them read-only in the editor and skipped by land trimming.
 */
const markCopiedCategorical = (map: Map<string, GeoJSON.Feature[]>): Map<string, GeoJSON.Feature[]> => {
  const copied = new Map<string, GeoJSON.Feature[]>();
  map.forEach((features, probability) => {
    copied.set(probability, features.map((feature) => ({
      ...feature,
      // Only generated provenance is downgraded; manual areas keep theirs.
      properties: feature.properties?.derivedFrom === 'auto-generated'
        ? { ...feature.properties, derivedFrom: 'copied' }
        : { ...feature.properties },
    })));
  });
  return copied;
};

>>>>>>> 965f8f68 (Merge pull request #2325 from WxboySuper/t3/preserve-legacy-categorical-areas)
/** Copies outlook maps allowed by the source and target day compatibility rules. */
export const copyCompatibleOutlooks = (
  sourceData: OutlookData,
  targetData: OutlookData,
  sourceDay: DayType,
  targetDay: DayType,
) => {
  const copyRules = COPY_FEATURE_RULES[getDayBucket(sourceDay)][getDayBucket(targetDay)];

  copyRules.forEach(({ sourceType, targetType }) => {
    const clonedMap = cloneEntries(sourceData[sourceType]);
<<<<<<< HEAD
    if (clonedMap) targetData[targetType] = clonedMap;
=======
    if (!clonedMap) return;
    // Areas stay generated only when the source that can regenerate or clear them travels too.
    const losesSource = getDayBucket(sourceDay) !== getDayBucket(targetDay)
      || !hasProbabilisticSource(sourceData, sourceDay);
    targetData[targetType] = targetType === 'categorical' && losesSource
      ? markCopiedCategorical(clonedMap)
      : clonedMap;
>>>>>>> 965f8f68 (Merge pull request #2325 from WxboySuper/t3/preserve-legacy-categorical-areas)
  });
};

/** Resolves the workflow ID from template or cycle metadata, falling back to the default workflow. */
const resolveWorkflowId = (template?: WorkflowMetadata, cycleMetadata?: CycleMetadata): string =>
  template?.id || cycleMetadata?.workflowId || 'default';

/** Creates initial workflow metadata for a new cycle. */
const createInitialCycleMetadata = (workflowId: string, cycleDate: string, now: string): CycleMetadata => ({
  id: `WF-${workflowId}-${cycleDate}`,
  workflowId,
  cycleDate,
  status: 'in-progress',
  outlookVersions: [{
    version: 1,
    status: 'in-progress',
    createdAt: now,
  }],
  createdAt: now,
  updatedAt: now,
});

export interface ApplyRolloverArgs {
  sourceCycle: ForecastState['savedCycles'][number];
  sourceDayData: NonNullable<ForecastCycle['days'][DayType]>;
  sourceDayNumber: DayType;
  targetDay: DayType;
  targetDate: string;
  workflowTemplate?: WorkflowMetadata;
}

/** Builds a fresh cycle and copies compatible outlooks and custom layers into its target day. */
const buildRolloverCycle = ({
  sourceDayData,
  sourceDayNumber,
  targetDay,
  targetDate,
  now,
  createEmptyDay,
}: Omit<ApplyRolloverArgs, 'sourceCycle' | 'workflowTemplate'> & {
  now: string;
  createEmptyDay: (day: DayType, timestamp: string) => NonNullable<ForecastCycle['days'][DayType]>;
}): ForecastCycle => {
  const newCycle: ForecastCycle = {
    days: { [targetDay]: createEmptyDay(targetDay, now) },
    currentDay: targetDay,
    cycleDate: targetDate,
  };
  const targetDayData = newCycle.days[targetDay];
  if (targetDayData) {
    copyCompatibleOutlooks(sourceDayData.data, targetDayData.data, sourceDayNumber, targetDay);
    targetDayData.customLayers = cloneIntegratedCustomLayers(sourceDayData.customLayers);
  }
  return newCycle;
};

/** Applies workflow metadata to a rollover while keeping plain cycles plain. */
const applyRolloverWorkflowState = (
  state: ForecastState,
  { sourceCycle, targetDate, workflowTemplate }: Pick<ApplyRolloverArgs, 'sourceCycle' | 'targetDate' | 'workflowTemplate'>,
  now: string,
) => {
  const sourceHadWorkflow = Boolean(sourceCycle.workflowMetadata);
  if (workflowTemplate || sourceHadWorkflow) {
    const workflowId = resolveWorkflowId(workflowTemplate, sourceCycle.workflowMetadata);
    state.workflowMetadata = createInitialCycleMetadata(workflowId, targetDate, now);
    state.isWorkflowActive = true;
    state.workflowTemplate = workflowTemplate || getWorkflowTemplateById(workflowId) || undefined;
    return;
  }
  state.workflowMetadata = undefined;
  state.isWorkflowActive = false;
  state.workflowTemplate = undefined;
};

/** Resets the in-memory cycle to a fresh rollover derived from the requested source. */
export const applyRolloverFromPreviousCycle = (
  state: ForecastState,
  args: ApplyRolloverArgs,
  now: string,
  createEmptyDay: (day: DayType, timestamp: string) => NonNullable<ForecastCycle['days'][DayType]>,
) => {
  clearHistory(state);
  state.discussionDraftsByScope = {};
  state.forecastCycle = buildRolloverCycle({ ...args, now, createEmptyDay });
  advanceCycleGeneration(state);
  state.isSaved = false;
  state.outlookVersionSnapshots = [];
  applyRolloverWorkflowState(state, args, now);
};
