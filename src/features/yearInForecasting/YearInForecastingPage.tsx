/**
 * Year in Forecasting route (`/year-in-forecasting`), gated behind the local-only
 * `yearInForecasting` dev flag.
 *
 * Owns page state and URL sync; assets, journey state, keyboard, gestures, and the view
 * live in focused sibling modules. Fixture data is the only input.
 * Query switches: `?voice=discussion|playful`, `?data=sparse`, `?motion=reduce`.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { buildCopy, type Voice } from './copy';
import { YEAR_IN_FORECASTING_FIXTURES, type DataSetId } from './fixtures';
import { deriveYear } from './model';
import { getScenes, type SceneId } from './scenes';
import { useMediaQuery } from './sceneHooks';
import { readInitialParams, syncUrl } from './urlSettings';
import { useExperienceAssets } from './useExperienceAssets';
import { useJourneyState } from './useJourneyState';
import { useSceneGestures } from './useSceneGestures';
import { useSceneKeyboard } from './useSceneKeyboard';
import { YearExperienceView } from './YearExperienceView';
import './yearInForecasting.css';

/** Page controller: owns state and URL sync, and renders the stage view. */
const YearInForecastingPage: React.FC = () => {
  const [initial] = useState(readInitialParams);
  const [voice, setVoice] = useState<Voice>(initial.voice);
  const [dataSet, setDataSet] = useState<DataSetId>(initial.dataSet);
  const [motionForced, setMotionForced] = useState<boolean>(initial.motionForced);
  const [sceneIndex, setSceneIndex] = useState(0);
  const [reviewOpen, setReviewOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const assets = useExperienceAssets();
  const systemReducedMotion = useMediaQuery({ query: '(prefers-reduced-motion: reduce)' });
  const reducedMotion = systemReducedMotion || motionForced;

  const data = YEAR_IN_FORECASTING_FIXTURES[dataSet];
  const derived = useMemo(() => deriveYear(data), [data]);
  const scenes = useMemo(() => getScenes(data), [data]);
  const copy = useMemo(() => buildCopy({ voice, data, derived }), [voice, data, derived]);
  const safeIndex = Math.min(sceneIndex, scenes.length - 1);
  const sceneId: SceneId = scenes[safeIndex] ?? 'cover';
  const total = scenes.length;
  const journey = useJourneyState({ sceneId, dataSet });

  const goToScene = useCallback(
    (index: number) => setSceneIndex(Math.max(0, Math.min(total - 1, index))),
    [total],
  );
  const goNext = useCallback(() => setSceneIndex((previous) => Math.min(total - 1, previous + 1)), [total]);
  const goPrev = useCallback(() => setSceneIndex((previous) => Math.max(0, previous - 1)), []);
  const skipToCard = useCallback(() => goToScene(total - 1), [goToScene, total]);
  const replayAll = useCallback(() => goToScene(0), [goToScene]);
  const openReview = useCallback(() => setReviewOpen(true), []);
  const closeReview = useCallback(() => setReviewOpen(false), []);

  /** Switches the copy voice and mirrors it in the query string. */
  const changeVoice = (next: Voice) => {
    setVoice(next);
    syncUrl({ voice: next, dataSet, motion: motionForced });
  };
  /** Toggles forced reduced motion and mirrors it in the query string. */
  const changeMotionForced = (forced: boolean) => {
    setMotionForced(forced);
    syncUrl({ voice, dataSet, motion: forced });
  };
  /** Switches the fixture set, keeps a matching scene when present, and syncs the URL. */
  const changeDataSet = (next: DataSetId) => {
    const nextScenes = getScenes(YEAR_IN_FORECASTING_FIXTURES[next]);
    const nextIndex = nextScenes.indexOf(sceneId);
    setDataSet(next);
    setSceneIndex(nextIndex >= 0 ? nextIndex : 0);
    syncUrl({ voice, dataSet: next, motion: motionForced });
  };
  /** Jumps to a scene picked in the review drawer and closes the drawer. */
  const jumpToScene = (scene: SceneId) => {
    const index = scenes.indexOf(scene);
    goToScene(index >= 0 ? index : 0);
    closeReview();
  };

  const actions = useMemo(() => ({ goNext, goPrev, goToScene, total }), [goNext, goPrev, goToScene, total]);
  useSceneKeyboard({ reviewOpen, onCloseReview: closeReview, actions });
  const gestures = useSceneGestures({ rootRef, reviewOpen, goNext, goPrev });

  return (
    <YearExperienceView
      rootRef={rootRef}
      voice={voice}
      dataSet={dataSet}
      sceneId={sceneId}
      data={data}
      derived={derived}
      copy={copy}
      scenes={scenes}
      sceneIndex={safeIndex}
      total={total}
      reducedMotion={reducedMotion}
      motionForced={motionForced}
      assets={assets}
      journey={journey}
      reviewOpen={reviewOpen}
      gestures={gestures}
      onChangeVoice={changeVoice}
      onChangeDataSet={changeDataSet}
      onChangeMotionForced={changeMotionForced}
      onOpenReview={openReview}
      onCloseReview={closeReview}
      onSkipToCard={skipToCard}
      onPrev={goPrev}
      onNext={goNext}
      onGoTo={goToScene}
      onReplayAll={replayAll}
      onJump={jumpToScene}
    />
  );
};

export default YearInForecastingPage;
export { YearInForecastingPage };
