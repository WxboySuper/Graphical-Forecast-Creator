import type { WorkflowMetadata } from '../../types/workflow';
import type { DayType, ForecastCycle, OutlookDay } from '../../types/outlooks';
import { getDiscussionGroupings, getDiscussionForGrouping, getDiscussionGroupingForDay } from '../../utils/discussionGrouping';

/** Only publish the active discussion mode and let the server supply its author. */
function publicDiscussion(cycle: ForecastCycle, day: OutlookDay) {
  const group = getDiscussionGroupingForDay(cycle.discussionGroupings ?? [], day.day);
  const discussion = group ? getDiscussionForGrouping(cycle, group) : day.discussion;
  if (!discussion) return undefined;
  const { mode, validStart, validEnd, diyContent, guidedContent } = discussion;
  return { mode, validStart, validEnd, ...(mode === 'diy' ? { diyContent } : { guidedContent }) };
}

/** Strip draft metadata and feature properties before sending the selected outlooks. */
function publicDay(cycle: ForecastCycle, item: OutlookDay) {
  const { validDate, issueDate, issuanceTime, lowProbabilityOutlooks, outlookOpacities } = item.metadata;
  const fields = ['tornado', 'wind', 'hail', 'categorical', 'totalSevere', 'day4-8'] as const;
  const allowedLowProbabilityOutlooks = item.day <= 2
    ? ['tornado', 'wind', 'hail', 'categorical']
    : item.day === 3 ? ['totalSevere', 'categorical'] : ['day4-8'];
  const outlooks = Object.fromEntries(fields.filter(type => item.data[type]).map(type => [
    type, Array.from(item.data[type] ?? []).map(([label, features]) => [
      label, features.map(({ geometry, properties }) => ({
        type: 'Feature', geometry, properties: { isSignificant: properties?.isSignificant === true },
      })),
    ]),
  ]));
  return { day: item.day, validDate, issueDate, issuanceTime,
    lowProbabilityOutlooks: lowProbabilityOutlooks?.filter(type => allowedLowProbabilityOutlooks.includes(type)) ?? [], outlookOpacities,
    outlooks, discussion: publicDiscussion(cycle, item) };
}

/** Build a frozen Severe snapshot from the checked days. */
export function shareSnapshot(cycle: ForecastCycle, selected: DayType[], template?: WorkflowMetadata) {
  const grouped = { ...cycle, discussionGroupings: getDiscussionGroupings(cycle, template) };
  const days = Object.values(cycle.days).filter(item => selected.includes(item.day));
  return { schemaVersion: 1, workspaceId: 'severe', cycleDate: cycle.cycleDate,
    days: days.map(item => publicDay(grouped, item)) } as const;
}
