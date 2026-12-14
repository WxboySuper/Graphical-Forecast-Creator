/**
 * Year in Forecasting route (`/year-in-forecasting`), gated behind the local-only
 * `yearInForecasting` dev flag.
 *
 * One map world stays behind every scene while the camera and copy move through the year.
 * Fixture data is the only input; nothing here reads forecast history storage.
 * Query switches: `?voice=discussion|playful`, `?data=sparse`, `?motion=reduce`.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { ArrowLeft, ArrowRight, SlidersHorizontal } from 'lucide-react';
import {
  CLOUD_MARK_PATH,
  CLOUD_MARK_STROKE_WIDTH,
  CLOUD_MARK_VIEWBOX,
} from './brand';
import CardScene from './CardScene';
import { buildCopy, resolveVoice, type Voice } from './copy';
import { CONVECTIVE_WINDOW_MONTHS } from './derive';
import { resolveDataSetId, YEAR_IN_FORECASTING_FIXTURES, type DataSetId } from './fixtures';
import { loadExperienceFonts } from './fonts';
import { HazardScene, RhythmScene } from './GuessScenes';
import { ConvectiveScene, CoverScene, GradedScene, TitleScene, VolumeScene } from './InfoScenes';
import { JourneyScene, SplitScene } from './MapScenes';
import MapWorld, { type MapFrame, type MapMode } from './MapWorld';
import { loadBaseMapPaths, type BaseMapPaths } from './mapProjection';
import { deriveYear } from './model';
import ReviewPanel from './ReviewPanel';
import { getScenes, type SceneId } from './scenes';
import { useMediaQuery } from './sceneHooks';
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

/** Camera framing for scenes that do not drive the camera themselves. */
const SCENE_FRAMES: Record<SceneId, MapFrame> = {
  cover: { lon: -95.2, lat: 38.4, zoom: 1.12 },
  volume: { lon: -96.4, lat: 37.6, zoom: 1.02 },
  rhythm: { lon: -96.4, lat: 37.6, zoom: 1.02 },
  journey: { lon: -94, lat: 37, zoom: 1.02 },
  split: { lon: -96.4, lat: 37.6, zoom: 1.02 },
  hazards: { lon: -96.4, lat: 37.6, zoom: 1.02 },
  graded: { lon: -95.2, lat: 37.2, zoom: 1.05 },
  convective: { lon: -95.2, lat: 36.2, zoom: 1.1 },
  title: { lon: -96.2, lat: 37.6, zoom: 1.02 },
  card: { lon: -96.2, lat: 37.6, zoom: 1.02 },
};

const CloudMark: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    className={className}
    viewBox={`${CLOUD_MARK_VIEWBOX.x} ${CLOUD_MARK_VIEWBOX.y} ${CLOUD_MARK_VIEWBOX.width} ${CLOUD_MARK_VIEWBOX.height}`}
    aria-hidden="true"
    focusable="false"
  >
    <path
      d={CLOUD_MARK_PATH}
      fill="none"
      stroke="currentColor"
      strokeWidth={CLOUD_MARK_STROKE_WIDTH}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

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
  const wheelRef = useRef({ accum: 0, lastTime: 0, lockUntil: 0 });
  const swipeRef = useRef<{ x: number; y: number; time: number } | null>(null);

  const systemReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const reducedMotion = systemReducedMotion || motionForced;

  const data = YEAR_IN_FORECASTING_FIXTURES[dataSet];
  const derived = useMemo(() => deriveYear(data), [data]);
  const scenes = useMemo(() => getScenes(data), [data]);
  const copy = useMemo(() => buildCopy(voice, data, derived), [voice, data, derived]);
  const safeIndex = Math.min(sceneIndex, scenes.length - 1);
  const sceneId: SceneId = scenes[safeIndex] ?? 'cover';
  const total = scenes.length;

  const syncUrl = useCallback(
    (next: { voice: Voice; dataSet: DataSetId; motion: boolean }) => {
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
    },
    [],
  );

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

  const replayJourney = useCallback(() => {
    setJourneyKey((key) => key + 1);
    setJourneyStep(0);
    setJourneyDone(false);
  }, []);
  const handleJourneyMonth = useCallback((stopIndex: number) => setJourneyStep(stopIndex), []);
  const handleJourneyDone = useCallback(() => setJourneyDone(true), []);

  // Arrow keys, page keys, Space on the page body, and Escape for the review drawer.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (reviewOpen) {
        if (event.key === 'Escape') {
          event.preventDefault();
          setReviewOpen(false);
        }
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      switch (event.key) {
        case 'ArrowRight':
        case 'ArrowDown':
        case 'PageDown':
          event.preventDefault();
          goNext();
          break;
        case 'ArrowLeft':
        case 'ArrowUp':
        case 'PageUp':
          event.preventDefault();
          goPrev();
          break;
        case ' ':
          if (!target || target === document.body) {
            event.preventDefault();
            goNext();
          }
          break;
        case 'Home':
          event.preventDefault();
          goToScene(0);
          break;
        case 'End':
          event.preventDefault();
          goToScene(total - 1);
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [goNext, goPrev, goToScene, reviewOpen, total]);

  // One wheel notch (or trackpad gesture) moves one scene, with a lock so momentum cannot skip ahead.
  useEffect(() => {
    const node = rootRef.current;
    if (!node) return undefined;
    const handleWheel = (event: WheelEvent) => {
      if (reviewOpen) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('.yif-review')) return;
      const sceneEl = target?.closest('.yif-scene') as HTMLElement | null;
      if (sceneEl && sceneEl.scrollHeight > sceneEl.clientHeight + 4) return;
      const now = performance.now();
      const state = wheelRef.current;
      if (now < state.lockUntil) {
        state.accum = 0;
        state.lastTime = now;
        return;
      }
      if (now - state.lastTime > 240) state.accum = 0;
      state.lastTime = now;
      state.accum += event.deltaY;
      if (Math.abs(state.accum) < 32) return;
      const direction = state.accum > 0 ? 1 : -1;
      state.accum = 0;
      state.lockUntil = now + 1150;
      if (direction > 0) goNext();
      else goPrev();
    };
    node.addEventListener('wheel', handleWheel, { passive: true });
    return () => node.removeEventListener('wheel', handleWheel);
  }, [goNext, goPrev, reviewOpen]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (reviewOpen || event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, input, [data-no-swipe], .yif-review')) return;
    swipeRef.current = { x: event.clientX, y: event.clientY, time: performance.now() };
  };
  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = swipeRef.current;
    swipeRef.current = null;
    if (!start || reviewOpen) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const elapsed = performance.now() - start.time;
    if (elapsed > 950) return;
    if (Math.abs(dx) < 56 && Math.abs(dy) < 56) return;
    if (Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) goNext();
      else goPrev();
    } else if (dy < 0) {
      goNext();
    } else {
      goPrev();
    }
  };

  const mapMode: MapMode =
    sceneId === 'journey'
      ? 'journey'
      : sceneId === 'cover'
        ? 'cover'
        : sceneId === 'convective' || (sceneId === 'rhythm' && rhythmHighlight !== null)
          ? 'highlight'
          : 'ambient';
  const highlightMonths =
    sceneId === 'convective'
      ? CONVECTIVE_WINDOW_MONTHS
      : sceneId === 'rhythm'
        ? rhythmHighlight
        : null;
  const frame = SCENE_FRAMES[sceneId] ?? SCENE_FRAMES.cover;
  const sceneProps = { data, derived, copy, voice, reducedMotion, active: true };

  const renderScene = () => {
    switch (sceneId) {
      case 'cover':
        return <CoverScene {...sceneProps} />;
      case 'volume':
        return <VolumeScene {...sceneProps} />;
      case 'rhythm':
        return <RhythmScene {...sceneProps} onHighlight={setRhythmHighlight} />;
      case 'journey':
        return (
          <JourneyScene
            {...sceneProps}
            stepIndex={journeyStep}
            done={journeyDone}
            onReplay={replayJourney}
          />
        );
      case 'split':
        return <SplitScene {...sceneProps} map={mapPaths} />;
      case 'hazards':
        return <HazardScene {...sceneProps} />;
      case 'graded':
        return <GradedScene {...sceneProps} />;
      case 'convective':
        return <ConvectiveScene {...sceneProps} />;
      case 'title':
        return <TitleScene {...sceneProps} />;
      case 'card':
        return (
          <CardScene
            {...sceneProps}
            map={mapPaths}
            fontsReady={fontsReady}
            onReplay={() => goToScene(0)}
          />
        );
      default:
        return null;
    }
  };

  const nextLabel =
    safeIndex === 0 ? copy.cover.cta : safeIndex === total - 1 ? copy.chrome.end : copy.chrome.next;

  return (
    <div
      ref={rootRef}
      className="yif"
      data-voice={voice}
      data-data={dataSet}
      data-scene={sceneId}
      data-motion={reducedMotion ? 'reduce' : 'full'}
      data-testid="yif-root"
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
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

      <header className="yif__chrome">
        <div className="yif__brand">
          <span className="yif__brand-mark">
            <CloudMark className="yif__brand-cloud" />
          </span>
          <span className="yif__brand-copy">
            <span className="yif__brand-name">{copy.chrome.brand}</span>
            <span className="yif__brand-year">{copy.chrome.year}</span>
          </span>
        </div>
        <div className="yif__chrome-actions">
          <div className="yif-voice-switch" role="group" aria-label={copy.chrome.voiceLabel}>
            {(['playful', 'discussion'] as const).map((option) => (
              <button
                key={option}
                type="button"
                className={voice === option ? 'is-active' : ''}
                aria-pressed={voice === option}
                onClick={() => changeVoice(option)}
              >
                {copy.chrome.voiceNames[option]}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="yif-chip-btn"
            onClick={() => setReviewOpen(true)}
            aria-expanded={reviewOpen}
            aria-haspopup="dialog"
          >
            <SlidersHorizontal size={15} aria-hidden="true" />
            <span>{copy.chrome.review}</span>
          </button>
          <button type="button" className="yif-skip-btn" onClick={() => goToScene(total - 1)}>
            <span>{copy.chrome.skipToCard}</span>
            <ArrowRight size={15} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="yif__stage">
        <section
          key={`${dataSet}:${sceneId}`}
          className={`yif-scene yif-scene--${sceneId}`}
          aria-labelledby={`yif-heading-${sceneId}`}
        >
          {renderScene()}
        </section>
      </div>

      <footer className="yif__footer">
        <div className="yif__dots" role="group" aria-label="Scenes">
          {scenes.map((id, index) => (
            <button
              key={id}
              type="button"
              className={`yif-dot${index === safeIndex ? ' is-active' : ''}`}
              aria-label={`Scene ${index + 1}: ${copy.sceneTitles[id]}`}
              aria-current={index === safeIndex ? 'step' : undefined}
              onClick={() => goToScene(index)}
            >
              <span aria-hidden="true" />
            </button>
          ))}
        </div>
        <p className="yif__hint">{copy.chrome.navHint}</p>
        <div className="yif__nav">
          <button
            type="button"
            className="yif-navbtn yif-navbtn--ghost"
            onClick={goPrev}
            disabled={safeIndex === 0}
          >
            <ArrowLeft size={17} aria-hidden="true" />
            <span>{copy.chrome.prev}</span>
          </button>
          <span className="yif__count" aria-live="polite">
            {safeIndex + 1} / {total}
          </span>
          <button
            type="button"
            className="yif-navbtn yif-navbtn--primary"
            onClick={goNext}
            disabled={safeIndex === total - 1}
          >
            <span>{nextLabel}</span>
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        </div>
      </footer>
      <div className="yif__progress" aria-hidden="true">
        <span style={{ width: `${((safeIndex + 1) / total) * 100}%` }} />
      </div>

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
