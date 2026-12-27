/**
 * Two voices for the same year.
 *
 * `discussion` writes the recap like a meteorologist's forecast discussion (`.SECTION...`
 * headers, measured sentences). `playful` is the friendly version with a little humour.
 * Every number in every string comes from the fixture or a pure derivation, so the two
 * voices always agree on the facts. Each scene group builds its own slice in a sibling file.
 */
import type { CopyContext, YearCopy } from './copyTypes';
import { formatDegrees } from './format';
import {
  buildCoverCopy,
  buildJourneyCopy,
  buildRhythmCopy,
  buildSplitCopy,
  buildVolumeCopy,
} from './copyNarrative';
import {
  buildCardCopy,
  buildChromeCopy,
  buildConvectiveCopy,
  buildGradedCopy,
  buildHazardsCopy,
  buildSceneTitles,
  buildTitleCopy,
} from './copyRecap';

export * from './copyTypes';
export { buildRhythmFeedback, buildHazardFeedback } from './copyFeedback';

/** Builds the full copy deck for one voice and one data set. */
export const buildCopy = (context: CopyContext): YearCopy => ({
  sceneTitles: buildSceneTitles(context),
  chrome: buildChromeCopy(context),
  cover: buildCoverCopy(context),
  volume: buildVolumeCopy(context),
  rhythm: buildRhythmCopy(context),
  journey: buildJourneyCopy(context),
  split: buildSplitCopy(context),
  hazards: buildHazardsCopy(context),
  graded: buildGradedCopy(context),
  convective: buildConvectiveCopy(context),
  title: buildTitleCopy(context),
  card: buildCardCopy(context),
});

/** One-line summary used on the title scene's evidence strip. */
export const describeFocusSpan = ({ span }: { span: { latSpan: number; lonSpan: number } | null }): string =>
  span ? `${formatDegrees({ value: span.latSpan })} lat · ${formatDegrees({ value: span.lonSpan })} lon` : 'Needs two months of areas';
