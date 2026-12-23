/**
 * Year in Forecasting route (`/year-in-forecasting`), gated behind the `yearInForecasting` flag.
 *
 * Signed-out visitors and signed-in users with fewer than `PERSONAL_RECAP_MIN_FORECASTS` forecasts
 * this year get the generic recap (`GenericYearView`). Signed-in users with enough forecasts get the
 * personal stage experience from `useYearRecapData`, which is the single data-source seam. Loading,
 * auth-disabled, auth-error, and data-error states keep their own gates. Assets, journey state,
 * keyboard, gestures, and the view live in focused sibling modules.
 * Query switches: `?voice=discussion|playful`, `?motion=reduce`; development builds also read `?data=`
 * and `?view=generic`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../auth/AuthProvider';
import { trackEvent } from '../../lib/telemetry/events';
import { buildCopy, type Voice } from './copy';
import type { DataSetId, YearInForecastingData } from './fixtures';
import { deriveYear } from './model';
import { isGenericYearPreviewEnabled, isReviewDrawerEnabled } from './reviewTools';
import { getScenes, type SceneId } from './scenes';
import { useMediaQuery } from './sceneHooks';
import { readInitialParams, syncUrl, type InitialParams } from './urlSettings';
import { useExperienceAssets } from './useExperienceAssets';
import { useJourneyState } from './useJourneyState';
import { useSceneGestures } from './useSceneGestures';
import { useSceneKeyboard } from './useSceneKeyboard';
import { useYearRecapData } from './useYearRecapData';
import { AuthDisabledPrompt, AuthErrorPrompt, RecapErrorPrompt, RecapLoadingPrompt } from './YearRecapGate';
import { YearExperienceView } from './YearExperienceView';
import { GenericYearView } from './GenericYearView';
import { PERSONAL_RECAP_MIN_FORECASTS } from './genericData';
import './yearInForecasting.css';

interface YearRecapStageProps {
  initial: InitialParams;
  dataSet: DataSetId;
  data: YearInForecastingData;
  onChangeDataSet: (dataSet: DataSetId) => void;
}

/** Recap stage controller for a signed-in visitor with ready data. */
const YearRecapStage: React.FC<YearRecapStageProps> = ({ initial, dataSet, data, onChangeDataSet }) => {
  const [voice, setVoice] = useState<Voice>(initial.voice);
  const [motionForced, setMotionForced] = useState<boolean>(initial.motionForced);
  const [sceneIndex, setSceneIndex] = useState(0);
  const [reviewOpen, setReviewOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const lastSceneTrackedRef = useRef(false);
  const showReview = isReviewDrawerEnabled();

  const assets = useExperienceAssets();
  const systemReducedMotion = useMediaQuery({ query: '(prefers-reduced-motion: reduce)' });
  const reducedMotion = systemReducedMotion || motionForced;

  const derived = useMemo(() => deriveYear(data), [data]);
  const scenes = useMemo(() => getScenes(data), [data]);
  const copy = useMemo(() => buildCopy({ voice, data, derived }), [voice, data, derived]);
  const safeIndex = Math.min(sceneIndex, scenes.length - 1);
  const sceneId: SceneId = scenes[safeIndex] ?? 'cover';
  const total = scenes.length;
  const journey = useJourneyState({ sceneId, dataSet });

  useEffect(() => {
    trackEvent('year_in_forecasting_opened');
  }, []);

  useEffect(() => {
    if (safeIndex !== total - 1 || lastSceneTrackedRef.current) return;
    lastSceneTrackedRef.current = true;
    trackEvent('year_in_forecasting_last_scene_reached');
  }, [safeIndex, total]);

  const goToScene = useCallback(
    (index: number) => setSceneIndex(Math.max(0, Math.min(total - 1, index))),
    [total],
  );
  const goNext = useCallback(() => setSceneIndex((previous) => Math.min(total - 1, previous + 1)), [total]);
  const goPrev = useCallback(() => setSceneIndex((previous) => Math.max(0, previous - 1)), []);
  const skipToCard = useCallback(() => goToScene(total - 1), [goToScene, total]);
  const replayAll = useCallback(() => goToScene(0), [goToScene]);
  const openReview = useCallback(() => {
    if (showReview) setReviewOpen(true);
  }, [showReview]);
  const closeReview = useCallback(() => setReviewOpen(false), []);

  /** Switches the copy voice, records the switch, and mirrors it in the query string. */
  const changeVoice = (next: Voice) => {
    if (next === voice) return;
    trackEvent('year_in_forecasting_voice_switched', next);
    setVoice(next);
    syncUrl({ voice: next, dataSet, motion: motionForced });
  };
  /** Toggles forced reduced motion and mirrors it in the query string. */
  const changeMotionForced = (forced: boolean) => {
    setMotionForced(forced);
    syncUrl({ voice, dataSet, motion: forced });
  };
  /** Switches the data source selection through the seam and restarts at the cover. */
  const changeDataSet = (next: DataSetId) => {
    onChangeDataSet(next);
    setSceneIndex(0);
    syncUrl({ voice, dataSet: next, motion: motionForced });
  };
  /** Jumps to a scene picked in the review drawer and closes the drawer. */
  const jumpToScene = (scene: SceneId) => {
    const index = scenes.indexOf(scene);
    goToScene(index >= 0 ? index : 0);
    closeReview();
  };

  const actions = useMemo(() => ({ goNext, goPrev, goToScene, total }), [goNext, goPrev, goToScene, total]);
  const activeReviewOpen = showReview && reviewOpen;
  useSceneKeyboard({ reviewOpen: activeReviewOpen, onCloseReview: closeReview, actions });
  const gestures = useSceneGestures({ rootRef, reviewOpen: activeReviewOpen, goNext, goPrev });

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
      reviewOpen={activeReviewOpen}
      showReview={showReview}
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

/**
 * Signed-in recap controller: owns the data seam. Loading and data-error states keep their gates;
 * no history, or fewer than `PERSONAL_RECAP_MIN_FORECASTS` forecasts, shows the generic recap with
 * forecast calls to action. Only a ready personal recap mounts the stage and its map assets.
 */
const YearRecapExperience: React.FC<{ userId: string }> = ({ userId }) => {
  const [initial] = useState(readInitialParams);
  const [dataSet, setDataSet] = useState<DataSetId>(initial.dataSet);
  const source = useYearRecapData({ userId, dataSet });

  if (source.status === 'loading') return <RecapLoadingPrompt />;
  if (source.status === 'signed-out') return <GenericYearView motionForced={readInitialParams().motionForced} />;
  if (source.status === 'empty') return <GenericYearView signedIn motionForced={initial.motionForced} />;
  if (source.status === 'error') return <RecapErrorPrompt />;
  if (source.data.forecastCount < PERSONAL_RECAP_MIN_FORECASTS) return <GenericYearView signedIn motionForced={initial.motionForced} />;
  return (
    <YearRecapStage
      initial={initial}
      dataSet={dataSet}
      data={source.data}
      onChangeDataSet={setDataSet}
    />
  );
};

/** Page entry: loads account data or map assets only for a signed-in visitor with a personal recap. */
const YearInForecastingPage: React.FC = () => {
  const { status, user } = useAuth();
  if (isGenericYearPreviewEnabled(window.location.search)) return <GenericYearView motionForced={readInitialParams().motionForced} />;
  if (status === 'loading') return <RecapLoadingPrompt />;
  if (status === 'error') return <AuthErrorPrompt />;
  if (status === 'disabled') return <AuthDisabledPrompt />;
  if (status !== 'signed_in' || !user) return <GenericYearView motionForced={readInitialParams().motionForced} />;
  return <YearRecapExperience userId={user.uid} />;
};

export default YearInForecastingPage;
export { YearInForecastingPage };
