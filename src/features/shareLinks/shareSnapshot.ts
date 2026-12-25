import type { Feature } from 'geojson';
import type { DayType, ForecastCycle, OutlookDay } from '../../types/outlooks';
import { getDiscussionForGrouping, getDiscussionGroupingForDay } from '../../utils/discussionGrouping';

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
  const outlooks = Object.fromEntries(Object.entries<Map<string, Feature[]> | undefined>(item.data).map(([type, map]) => [
    type, Array.from(map ?? []).map(([label, features]) => [
      label, features.map(({ geometry, properties }) => ({
        type: 'Feature', geometry, properties: { isSignificant: properties?.isSignificant === true },
      })),
    ]),
  ]));
  return { day: item.day, validDate, issueDate, issuanceTime, lowProbabilityOutlooks, outlookOpacities,
    outlooks, discussion: publicDiscussion(cycle, item) };
}

/** Build a frozen Severe snapshot from the checked days. */
export function shareSnapshot(cycle: ForecastCycle, selected: DayType[]) {
  const days = Object.values(cycle.days).filter(item => selected.includes(item.day));
  return { schemaVersion: 1, workspaceId: 'severe', cycleDate: cycle.cycleDate,
    days: days.map(item => publicDay(cycle, item)) } as const;
}
