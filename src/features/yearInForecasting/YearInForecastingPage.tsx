/**
 * Year in Forecasting route (`/year-in-forecasting`), gated behind the local-only
 * `yearInForecasting` dev flag.
 *
 * One map world stays behind every scene while the camera and copy move through the year.
 * Fixture data is the only input; nothing here reads forecast history storage.
 * Query switches: `?voice=discussion|playful`, `?data=sparse`, `?motion=reduce`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChromeBar } from './ChromeBar';
import { buildCopy, resolveVoice, type Voice } from './copy';
import { resolveDataSetId, YEAR_IN_FORECASTING_FIXTURES, type DataSetId } from './fixtures';
import { loadExperienceFonts } from './fonts';
import {
  isEditableTarget,
  isModifiedKeyEvent,
  runSceneIntent,
  sceneIntentForKey,
} from './keyboardNavigation';
import MapWorld from './MapWorld';
import { loadBaseMapPaths, type BaseMapPaths } from './mapProjection';
import { deriveYear } from './model';
import ReviewPanel from './ReviewPanel';
import { SceneFooter } from './SceneFooter';
import { useMediaQuery } from './sceneHooks';
import { frameForScene, highlightMonthsForScene, mapModeForScene } from './sceneView';
import { SceneStage } from './SceneStage';
import { getScenes, type SceneId } from './scenes';
import { useSceneGestures } from './useSceneGestures';
import './yearInForecasting.css';

interface InitialParams {
  voice: Voice;
  dataSet: DataSetId;
  motionForced: boolean;
}

const readInitialParams = (): InitialParams => {
  if (typeof window === 'undefined') {
    return { voice: 'playful', dataSet: 'dense', motionForced: false };
  }
  const params = new URLSearchParams(window.location.search);
  return {
    voice: resolveVoice(params.get('voice')),
    dataSet: resolveDataSetId(params.get('data')),
    motionForced: params.get('motion') === 'reduce',
  };
};

const syncUrl = (next: { voice: Voice; dataSet: DataSetId; motion: boolean }): void => {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  if (next.voice === 'playful') params.delete('voice');
  else params.set('voice', next.voice);
  if (next.dataSet === 'sparse') params.set('data', 'sparse');
  else params.delete('data');
  if (next.motion) params.set('motion', 'reduce');
  else params.delete('motion');
  const query = params.toString();
  window.history.replaceState(
    window.history.state,
    '',
    `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`,
  );
};

const YearInForecastingPage: React.FC = () => {
  const [initial] = useState(readInitialParams);
  const [voice, setVoice] = useState<Voice>(initial.voice);
  const [dataSet, setDataSet] = useState<DataSetId>(initial.dataSet);
  const [motionForced, setMotionForced] = useState<boolean>(initial.motionForced);
  const [sceneIndex, setSceneIndex] = useState(0);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [journeyKey, setJourneyKey] = useState(0);
  const [journeyStep, setJourneyStep] = useState(0);
  const [journeyDone, setJourneyDone] = useState(false);
  const [rhythmHighlight, setRhythmHighlight] = useState<number[] | null>(null);
  const [fontsReady, setFontsReady] = useState(false);
  const [mapPaths, setMapPaths] = useState<BaseMapPaths | null>(null);
  const [mapFailed, setMapFailed] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const systemReducedMotion = useMediaQuery({ query: '(prefers-reduced-motion: reduce)' });
  const reducedMotion = systemReducedMotion || motionForced;

  const data = YEAR_IN_FORECASTING_FIXTURES[dataSet];
  const derived = useMemo(() => deriveYear(data), [data]);
  const scenes = useMemo(() => getScenes(data), [data]);
  const copy = useMemo(() => buildCopy({ voice, data, derived }), [voice, data, derived]);
  const safeIndex = Math.min(sceneIndex, scenes.length - 1);
  const sceneId: SceneId = scenes[safeIndex] ?? 'cover';
  const total = scenes.length;

  // Fonts and vendored boundaries load once; the stage works before either finishes.
  useEffect(() => {
    let alive = true;
    loadExperienceFonts().then(() => {
      if (alive) setFontsReady(true);
    });
    loadBaseMapPaths()
      .then((paths) => {
        if (alive) setMapPaths(paths);
      })
      .catch(() => {
        if (alive) setMapFailed(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  // Every entry into the journey restarts the camera loop; leaving the rhythm scene clears its map spotlight.
  useEffect(() => {
    if (sceneId === 'journey') {
      setJourneyKey((key) => key + 1);
      setJourneyStep(0);
      setJourneyDone(false);
    }
    if (sceneId !== 'rhythm') setRhythmHighlight(null);
  }, [sceneId, dataSet]);

  const goToScene = useCallback(
    (index: number) => {
      setSceneIndex(Math.max(0, Math.min(total - 1, index)));
    },
    [total],
  );
  const goNext = useCallback(() => {
    setSceneIndex((previous) => Math.min(total - 1, previous + 1));
  }, [total]);
  const goPrev = useCallback(() => {
    setSceneIndex((previous) => Math.max(0, previous - 1));
  }, []);
  const skipToCard = useCallback(() => goToScene(total - 1), [goToScene, total]);
  const replayAll = useCallback(() => goToScene(0), [goToScene]);
  const replayJourney = useCallback(() => {
    setJourneyKey((key) => key + 1);
    setJourneyStep(0);
    setJourneyDone(false);
  }, []);
  const handleJourneyMonth = useCallback((stopIndex: number) => setJourneyStep(stopIndex), []);
  const handleJourneyDone = useCallback(() => setJourneyDone(true), []);

  const changeVoice = (next: Voice) => {
    setVoice(next);
    syncUrl({ voice: next, dataSet, motion: motionForced });
  };
  const changeMotionForced = (forced: boolean) => {
    setMotionForced(forced);
    syncUrl({ voice, dataSet, motion: forced });
  };
  const changeDataSet = (next: DataSetId) => {
    const nextScenes = getScenes(YEAR_IN_FORECASTING_FIXTURES[next]);
    const currentId = scenes[safeIndex] ?? 'cover';
    const nextIndex = nextScenes.indexOf(currentId);
    setDataSet(next);
    setSceneIndex(nextIndex >= 0 ? nextIndex : 0);
    setRhythmHighlight(null);
    syncUrl({ voice, dataSet: next, motion: motionForced });
  };

  const intentActions = useMemo(
    () => ({ goNext, goPrev, goToScene, total }),
    [goNext, goPrev, goToScene, total],
  );

  // Arrow keys, page keys, Space on the page body, and Escape for the review drawer.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isModifiedKeyEvent({ event })) return;
      if (reviewOpen) {
        if (event.key === 'Escape') {
          event.preventDefault();
          setReviewOpen(false);
        }
        return;
      }
      const target = event.target as HTMLElement | null;
      if (isEditableTarget({ target })) return;
      const intent = sceneIntentForKey({ key: event.key, target });
      if (!intent) return;
      event.preventDefault();
      runSceneIntent({ intent, actions: intentActions });
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [intentActions, reviewOpen]);

  const gestures = useSceneGestures({ rootRef, reviewOpen, goNext, goPrev });

  const mapMode = mapModeForScene({ sceneId, rhythmHighlight });
  const highlightMonths = highlightMonthsForScene({ sceneId, rhythmHighlight });
  const frame = frameForScene({ sceneId });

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
    >
      <MapWorld
        mode={mapMode}
        stops={derived.stops}
        map={mapPaths}
        reducedMotion={reducedMotion}
        active
        journeyKey={journeyKey}
        highlightMonths={highlightMonths}
        frame={frame}
        onJourneyMonth={handleJourneyMonth}
        onJourneyDone={handleJourneyDone}
      />
      <div className="yif__scrim" aria-hidden="true" />

      <ChromeBar
        copy={copy}
        voice={voice}
        reviewOpen={reviewOpen}
        onChangeVoice={changeVoice}
        onOpenReview={() => setReviewOpen(true)}
        onSkipToCard={skipToCard}
      />

      <SceneStage
        sceneId={sceneId}
        dataSet={dataSet}
        data={data}
        derived={derived}
        copy={copy}
        voice={voice}
        reducedMotion={reducedMotion}
        map={mapPaths}
        fontsReady={fontsReady}
        journeyStep={journeyStep}
        journeyDone={journeyDone}
        onReplayJourney={replayJourney}
        onReplayAll={replayAll}
        onHighlight={setRhythmHighlight}
      />

      <SceneFooter
        copy={copy}
        scenes={scenes}
        sceneIndex={safeIndex}
        total={total}
        onPrev={goPrev}
        onNext={goNext}
        onGoTo={goToScene}
      />

      {mapFailed ? (
        <p className="yif-map-warning" role="status">
          Map boundaries could not be loaded, so the map is hidden. Every number and scene still works.
        </p>
      ) : null}

      {reviewOpen ? (
        <ReviewPanel
          voice={voice}
          onChangeVoice={changeVoice}
          dataSet={dataSet}
          onChangeDataSet={changeDataSet}
          reducedMotion={reducedMotion}
          motionForced={motionForced}
          onChangeMotionForced={changeMotionForced}
          scenes={scenes}
          currentScene={sceneId}
          derived={derived}
          onJump={(scene) => {
            const index = scenes.indexOf(scene);
            if (index >= 0) goToScene(index);
            setReviewOpen(false);
          }}
          onClose={() => setReviewOpen(false)}
        />
      ) : null}
    </div>
  );
};

export default YearInForecastingPage;
export { YearInForecastingPage };
