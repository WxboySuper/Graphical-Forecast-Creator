import { PersonalCoverScene, ForecastCountScene, TeaseScene, DaysScene, PeakScene, StreakScene, AccountScene } from './PersonalScenes';
import { CalendarScene, GradeSpreadScene, GradeTrendScene } from './PersonalCharts';
import { FootprintScene } from './FootprintScene';
/** Picks the view for the active scene and wraps it in the keyed scene section. */
import type { ComponentType, ReactNode } from 'react';
import CardScene from './CardScene';
import type { YearCopy, Voice } from './copy';
import type { YearInForecastingData } from './fixtures';
import { HazardScene, RhythmScene } from './GuessScenes';
import { ConvectiveScene, GradedScene, TitleScene } from './InfoScenes';
import type { BaseMapPaths } from './mapProjection';
import { JourneyScene, SplitScene } from './MapScenes';
import type { DerivedYear } from './model';
import type { SceneId } from './scenes';
import type { SceneProps } from './sceneTypes';

const PLAIN_SCENES: Partial<Record<SceneId, ComponentType<SceneProps>>> = {
  cover: PersonalCoverScene,
  tease: TeaseScene, calendar: CalendarScene, peak: PeakScene, days: DaysScene,
  streak: StreakScene, gradeSpread: GradeSpreadScene, gradeTrend: GradeTrendScene, account: AccountScene,
  volume: ForecastCountScene,
  graded: GradedScene,
  convective: ConvectiveScene,
  title: TitleScene,
};

export interface SceneStageProps {
  sceneId: SceneId;
  dataSet: string;
  data: YearInForecastingData;
  derived: DerivedYear;
  copy: YearCopy;
  voice: Voice;
  reducedMotion: boolean;
  map: BaseMapPaths | null;
  fontsReady: boolean;
  fontsFailed: boolean;
  mapFailed: boolean;
  journeyStep: number;
  journeyDone: boolean;
  onReplayJourney: () => void;
  onReplayAll: () => void;
  onHighlight: (months: number[] | null) => void;
}

/** Checks whether a scene's required data is available before creating its stage. */
const hasSceneData = ({ sceneId, data, derived }: SceneStageProps): boolean => {
  const availability: Partial<Record<SceneId, boolean>> = {
    graded: data.gradedForecasts > 0 && data.bestGradedDay !== null,
    hazards: derived.hazards !== null,
  };
  return availability[sceneId] ?? true;
};

/** Returns the view element for the active scene. */
const pickScene = ({
  sceneId,
  sceneProps,
  props,
}: {
  sceneId: SceneId;
  sceneProps: SceneProps;
  props: SceneStageProps;
}): ReactNode => {
  const PlainScene = PLAIN_SCENES[sceneId];
  if (PlainScene) return <PlainScene {...sceneProps} />;
  if (sceneId === 'footprint') return <FootprintScene {...sceneProps} map={props.map} />;
  if (sceneId === 'rhythm') return <RhythmScene {...sceneProps} onHighlight={props.onHighlight} />;
  if (sceneId === 'journey') {
    return (
      <JourneyScene
        {...sceneProps}
        map={props.map}
        stepIndex={props.journeyStep}
        done={props.journeyDone}
        onReplay={props.onReplayJourney}
      />
    );
  }
  if (sceneId === 'split') return <SplitScene {...sceneProps} map={props.map} />;
  if (sceneId === 'hazards') return <HazardScene {...sceneProps} />;
  return (
    <CardScene
      {...sceneProps}
      map={props.map}
      fontsReady={props.fontsReady}
      fontsFailed={props.fontsFailed}
      mapFailed={props.mapFailed}
      onReplay={props.onReplayAll}
    />
  );
};

/** Keyed scene section wrapper around the picked scene view. */
export const SceneStage: React.FC<SceneStageProps> = (props) => {
  const { sceneId, dataSet, data, derived, copy, voice, reducedMotion } = props;
  if (!hasSceneData(props)) return null;
  const sceneProps: SceneProps = { data, derived, copy, voice, reducedMotion, active: true };
  return (
    <div className="yif__stage">
      <section key={`${dataSet}:${sceneId}`} className={`yif-scene yif-scene--${sceneId}`} aria-labelledby={`yif-heading-${sceneId}`}>
        {pickScene({ sceneId, sceneProps, props })}
      </section>
    </div>
  );
};
