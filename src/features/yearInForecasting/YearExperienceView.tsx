/** Presentational composition of the stage: map world, chrome, scenes, footer, and review overlay. */
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { ChromeBar } from './ChromeBar';
import type { Voice, YearCopy } from './copy';
import type { DataSetId, YearInForecastingData } from './fixtures';
import MapWorld from './MapWorld';
import type { DerivedYear } from './model';
import ReviewPanel from './ReviewPanel';
import { SceneFooter } from './SceneFooter';
import { frameForScene, highlightMonthsForScene, mapModeForScene } from './sceneView';
import { SceneStage } from './SceneStage';
import type { SceneId } from './scenes';
import type { ExperienceAssets } from './useExperienceAssets';
import type { JourneyState } from './useJourneyState';

export interface ViewGestureHandlers {
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerCancel: () => void;
}

export interface YearExperienceViewProps {
  rootRef: RefObject<HTMLDivElement | null>;
  voice: Voice;
  dataSet: DataSetId;
  sceneId: SceneId;
  data: YearInForecastingData;
  derived: DerivedYear;
  copy: YearCopy;
  scenes: SceneId[];
  sceneIndex: number;
  total: number;
  reducedMotion: boolean;
  motionForced: boolean;
  assets: ExperienceAssets;
  journey: JourneyState;
  reviewOpen: boolean;
  showReview: boolean;
  gestures: ViewGestureHandlers;
  onChangeVoice: (voice: Voice) => void;
  onChangeDataSet: (dataSet: DataSetId) => void;
  onChangeMotionForced: (forced: boolean) => void;
  onOpenReview: () => void;
  onCloseReview: () => void;
  onSkipToCard: () => void;
  onPrev: () => void;
  onNext: () => void;
  onGoTo: (index: number) => void;
  onReplayAll: () => void;
  onJump: (scene: SceneId) => void;
}

/** Presentational stage composing map world, chrome, scene, footer, and drawer. */
export const YearExperienceView: React.FC<YearExperienceViewProps> = (props) => {
  const { rootRef, voice, dataSet, sceneId, data, derived, copy, scenes, sceneIndex, total, reducedMotion, assets, journey, reviewOpen, showReview, gestures } = props;
  const sceneState = { sceneId, rhythmHighlight: journey.rhythmHighlight };
  return (
    <div
      ref={rootRef}
      className="yif"
      data-voice={voice}
      data-data={dataSet}
      data-scene={sceneId}
      data-motion={reducedMotion ? 'reduce' : 'full'}
      data-testid="yif-root"
      onPointerDown={gestures.onPointerDown}
      onPointerUp={gestures.onPointerUp}
      onPointerCancel={gestures.onPointerCancel}
    >
      <MapWorld
        mode={mapModeForScene(sceneState)}
        stops={derived.stops}
        map={assets.mapPaths}
        reducedMotion={reducedMotion}
        active
        journeyKey={journey.journeyKey}
        highlightMonths={highlightMonthsForScene(sceneState)}
        frame={frameForScene({ sceneId })}
        onJourneyMonth={journey.handleJourneyMonth}
        onJourneyDone={journey.handleJourneyDone}
      />
      <div className="yif__scrim" aria-hidden="true" />
      <ChromeBar
        copy={copy}
        voice={voice}
        reviewOpen={reviewOpen}
        showReview={showReview}
        onChangeVoice={props.onChangeVoice}
        onOpenReview={props.onOpenReview}
        onSkipToCard={props.onSkipToCard}
      />
      <SceneStage
        sceneId={sceneId}
        dataSet={dataSet}
        data={data}
        derived={derived}
        copy={copy}
        voice={voice}
        reducedMotion={reducedMotion}
        map={assets.mapPaths}
        fontsReady={assets.fontsReady}
        fontsFailed={assets.fontsFailed}
        mapFailed={assets.mapFailed}
        journeyStep={journey.journeyStep}
        journeyDone={journey.journeyDone}
        onReplayJourney={journey.replayJourney}
        onReplayAll={props.onReplayAll}
        onHighlight={journey.setRhythmHighlight}
      />
      <SceneFooter
        copy={copy}
        scenes={scenes}
        sceneIndex={sceneIndex}
        total={total}
        onPrev={props.onPrev}
        onNext={props.onNext}
        onGoTo={props.onGoTo}
      />
      {assets.mapFailed ? (
        <p className="yif-map-warning" role="status">
          Map boundaries could not be loaded, so the map is hidden. Every number and scene still works.
        </p>
      ) : null}
      {showReview && reviewOpen ? (
        <ReviewPanel
          voice={voice}
          onChangeVoice={props.onChangeVoice}
          dataSet={dataSet}
          onChangeDataSet={props.onChangeDataSet}
          reducedMotion={reducedMotion}
          motionForced={props.motionForced}
          onChangeMotionForced={props.onChangeMotionForced}
          scenes={scenes}
          currentScene={sceneId}
          derived={derived}
          onJump={props.onJump}
          onClose={props.onCloseReview}
        />
      ) : null}
    </div>
  );
};
