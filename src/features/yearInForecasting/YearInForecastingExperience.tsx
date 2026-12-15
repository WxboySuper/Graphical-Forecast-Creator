/**
 * Main orchestrator for Year in Forecasting 2026 ("SHIFT").
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router';
import { getYearInForecastingFixture } from './fixtures';
import { loadRealBoundaries, type ProjectedBoundaries } from './geoMap';
import { GfcCloudMark } from './GfcCloudMark';
import { renderActiveScene } from './RecapScenes';
import { exportShareCardPng } from './ShareCardRenderer';
import { buildRecapMetrics, deriveForecasterTitle, selectVisibleScenes } from './titleRules';
import type { HazardKind, ShareCardFormat, YearRecapDatasetKey, YearRecapVoice } from './types';
import { buildVoiceCopy } from './voiceCopy';
import './YearInForecasting.css';

interface ToastContext {
  addToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const VOICE_OPTIONS: ReadonlyArray<[YearRecapVoice, string]> = [
  ['playful', 'Playful'],
  ['discussion', 'Discussion'],
];

const DATASET_OPTIONS: ReadonlyArray<[YearRecapDatasetKey, string]> = [
  ['dense', 'Dense (48)'],
  ['sparse', 'Sparse (3)'],
];

/** Checks whether the user prefers reduced motion. */
const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;

/** Renders the complete Year in Forecasting 2026 Wrapped-style experience. */
export const YearInForecastingExperience: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const outlet = useOutletContext<ToastContext | null>();
  const voice: YearRecapVoice = params.get('voice') === 'discussion' ? 'discussion' : 'playful';
  const datasetKey: YearRecapDatasetKey = params.get('data') === 'sparse' ? 'sparse' : 'dense';

  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);
  const data = useMemo(() => getYearInForecastingFixture(datasetKey), [datasetKey]);
  const metrics = useMemo(() => buildRecapMetrics(data), [data]);
  const titleResult = useMemo(() => deriveForecasterTitle(data, metrics), [data, metrics]);
  const scenes = useMemo(() => selectVisibleScenes(data), [data]);
  const copy = useMemo(() => buildVoiceCopy(voice, data, metrics), [voice, data, metrics]);

  const [sceneIdx, setSceneIdx] = useState(0);
  const [playing, setPlaying] = useState(() => !prefersReducedMotion());
  const [progress, setProgress] = useState(0);
  const [revealed, setRevealed] = useState(() => prefersReducedMotion());
  const [entering, setEntering] = useState(() => !prefersReducedMotion());
  const [guess, setGuess] = useState<HazardKind | 'skip' | null>(null);
  const [centreIdx, setCentreIdx] = useState(0);
  const [cardFormat, setCardFormat] = useState<ShareCardFormat>('story');
  const [isExporting, setIsExporting] = useState(false);
  const [boundaries, setBoundaries] = useState<ProjectedBoundaries | null>(null);
  const [boundaryError, setBoundaryError] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const lastWheelMsRef = useRef(0);
  const touchStartRef = useRef<{ posX: number; posY: number } | null>(null);
  const scrubLockedRef = useRef(false);

  const activeIdx = Math.min(sceneIdx, Math.max(0, scenes.length - 1));
  const activeScene = scenes[activeIdx];

  /** Steps forward or backward across scenes within valid bounds. */
  const stepScene = (delta: number) => {
    setSceneIdx((prev) => Math.max(0, Math.min(scenes.length - 1, prev + delta)));
  };

  /** Jumps straight to the final Share Card scene and pauses autoplay. */
  const skipToCard = () => {
    const cardIndex = scenes.indexOf('card');
    if (cardIndex >= 0) {
      setPlaying(false);
      setSceneIdx(cardIndex);
    }
  };

  useEffect(() => {
    let cancelled = false;
    loadRealBoundaries()
      .then((loaded) => {
        if (!cancelled) {
          setBoundaries(loaded);
          setBoundaryError(null);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) setBoundaryError(error instanceof Error ? error.message : 'Map boundaries unavailable.');
      });

    const mediaQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    /** Updates reduced-motion state when OS accessibility settings change. */
    const onMotionChange = () => {
      if (mediaQuery) setReducedMotion(mediaQuery.matches);
    };
    mediaQuery?.addEventListener?.('change', onMotionChange);

    /** Advances or rewinds scenes on arrow-key presses when not typing in inputs. */
    const onKeyDown = (event: KeyboardEvent) => {
      const tagName = (event.target as HTMLElement | null)?.tagName;
      if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') return;
      if (/^Arrow(Right|Down)$/.test(event.key)) {
        event.preventDefault();
        setSceneIdx((prev) => Math.min(scenes.length - 1, prev + 1));
      } else if (/^Arrow(Left|Up)$/.test(event.key)) {
        event.preventDefault();
        setSceneIdx((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      cancelled = true;
      mediaQuery?.removeEventListener?.('change', onMotionChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [scenes.length]);

  useEffect(() => {
    setSceneIdx(0);
    setGuess(null);
    setCentreIdx(0);
    scrubLockedRef.current = false;
  }, [datasetKey]);

  useEffect(() => {
    setProgress(0);
    if (reducedMotion) {
      setEntering(false);
      setRevealed(true);
      return undefined;
    }
    setEntering(true);
    setRevealed(false);
    const frameId = requestAnimationFrame(() => setEntering(false));
    const revealTimer = setTimeout(() => setRevealed(true), 900);
    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(revealTimer);
    };
  }, [activeIdx, datasetKey, reducedMotion]);

  const autoPlaying = playing && !reducedMotion && activeScene !== 'card' && !(activeScene === 'hazard-guess' && guess === null);

  useEffect(() => {
    if (!autoPlaying) return undefined;
    const startMs = Date.now();
    const intervalId = setInterval(() => {
      const fraction = Math.min(1, (Date.now() - startMs) / 7500);
      setProgress(fraction);
      if (fraction >= 1) {
        clearInterval(intervalId);
        setSceneIdx((prev) => Math.min(scenes.length - 1, prev + 1));
      }
    }, 80);
    return () => clearInterval(intervalId);
  }, [autoPlaying, activeIdx, scenes.length]);

  useEffect(() => {
    const centreCount = data.monthlyCentres?.length ?? 0;
    if (activeScene !== 'focus-shift' || reducedMotion || scrubLockedRef.current || centreCount < 2) {
      return undefined;
    }
    const intervalId = setInterval(() => {
      if (!scrubLockedRef.current) setCentreIdx((prev) => (prev + 1) % centreCount);
    }, 900);
    return () => clearInterval(intervalId);
  }, [activeScene, data.monthlyCentres, reducedMotion]);

  /** Handles mouse-wheel scene navigation once inner scroll reaches top/bottom. */
  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    const stageEl = stageRef.current;
    const canDown = stageEl ? stageEl.scrollTop + stageEl.clientHeight < stageEl.scrollHeight - 2 : false;
    const canUp = stageEl ? stageEl.scrollTop > 2 : false;
    if (Math.abs(event.deltaY) < 28 || Date.now() - lastWheelMsRef.current < 450) return;
    if ((event.deltaY > 0 && canDown) || (event.deltaY < 0 && canUp)) return;
    lastWheelMsRef.current = Date.now();
    stepScene(event.deltaY > 0 ? 1 : -1);
  };

  /** Records initial pointer coordinates for touch swipe navigation. */
  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    const touchPt = event.touches[0];
    touchStartRef.current = touchPt ? { posX: touchPt.clientX, posY: touchPt.clientY } : null;
  };

  /** Advances or rewinds on horizontal or vertical swipe gestures. */
  const handleTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    const startTouch = touchStartRef.current;
    const endTouch = event.changedTouches[0];
    touchStartRef.current = null;
    if (!startTouch || !endTouch) return;
    const deltaX = endTouch.clientX - startTouch.posX;
    const deltaY = endTouch.clientY - startTouch.posY;
    const dominantDelta = Math.abs(deltaX) >= Math.abs(deltaY) ? deltaX : deltaY;
    if (Math.abs(dominantDelta) >= 42) stepScene(dominantDelta < 0 ? 1 : -1);
  };

  /** Updates voice or dataset search params without stacking history entries. */
  const setSearchParam = (key: 'voice' | 'data', value: string) => {
    const nextParams = new URLSearchParams(params);
    nextParams.set(key, value);
    setParams(nextParams, { replace: true });
  };

  /** Renders and downloads the active Story or Post Share Card PNG. */
  const handleExportPng = async () => {
    setIsExporting(true);
    try {
      await exportShareCardPng({ format: cardFormat, data, metrics, titleResult, voice });
      outlet?.addToast?.(`Exported ${cardFormat} PNG card.`, 'success');
    } catch {
      outlet?.addToast?.('Could not export PNG.', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      ref={stageRef}
      className="yif-stage"
      data-testid="yif-stage"
      data-voice={voice}
      data-dataset={datasetKey}
      onWheel={handleWheel}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <header className="yif-ct">
        <div className="yif-pr" style={{ gridTemplateColumns: `repeat(${scenes.length}, minmax(0, 1fr))` }} role="tablist">
          {scenes.map((sceneId, sceneIndex) => (
            <button
              key={sceneId}
              type="button"
              role="tab"
              aria-selected={sceneIndex === activeIdx}
              aria-label={`Scene ${sceneIndex + 1}`}
              onClick={() => setSceneIdx(sceneIndex)}
              className={`yif-ps ${sceneIndex < activeIdx ? 'is-complete' : ''} ${sceneIndex === activeIdx ? 'is-active' : ''}`}
            >
              <span className="yif-pf" style={{ width: `${sceneIndex < activeIdx ? 100 : sceneIndex > activeIdx ? 0 : autoPlaying ? Math.round(progress * 100) : 100}%` }} />
            </button>
          ))}
        </div>

        <div className="yif-tr">
          <div className="yif-bc">
            <GfcCloudMark tone="dark" compact />
            <div className="yif-bt">
              <strong>Year in Forecasting</strong>
              <span>2026 · SHIFT</span>
            </div>
          </div>

          <div className="yif-cc">
            {([['voice', 'Voice', voice, VOICE_OPTIONS], ['data', 'Dataset', datasetKey, DATASET_OPTIONS]] as const).map(([key, label, activeVal, opts]) => (
              <div key={key} className="yif-seg" role="group" aria-label={label}>
                {opts.map(([optVal, optLbl]) => (
                  <button key={optVal} type="button" onClick={() => setSearchParam(key, optVal)} className={`yif-sb ${activeVal === optVal ? 'is-active' : ''}`}>
                    {optLbl}
                  </button>
                ))}
              </div>
            ))}
            {activeScene !== 'card' ? (
              <div className="yif-ap">
                <button type="button" onClick={() => setPlaying((prev) => !prev)} className="yif-pb">{playing ? 'Pause' : 'Play'}</button>
                <button type="button" onClick={skipToCard} className="yif-pb yif-pba" data-testid="yif-skip-to-card">Skip to my card</button>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <main className={`yif-vp ${entering ? 'is-entering' : ''}`}>
        {renderActiveScene(
          [activeScene, data, metrics, copy, titleResult, voice],
          [revealed, guess, centreIdx, cardFormat, boundaries, boundaryError, isExporting],
          [
            () => setRevealed(true),
            () => stepScene(1),
            skipToCard,
            setGuess,
            (monthIndex) => {
              scrubLockedRef.current = true;
              setCentreIdx(monthIndex);
            },
            setCardFormat,
            handleExportPng,
          ],
        )}
      </main>

      <footer className="yif-cb">
        <div className="yif-bi">
          <button type="button" onClick={() => stepScene(-1)} disabled={activeIdx === 0} className="yif-nb">Previous</button>
          <div className="yif-cnt">
            <span>Scene {activeIdx + 1} / {scenes.length}</span>
            <span className="yif-sch"> · Keys, scroll, swipe</span>
          </div>
          <button type="button" onClick={() => stepScene(1)} disabled={activeIdx >= scenes.length - 1} className="yif-nb yif-nbp">Next</button>
        </div>
      </footer>
    </div>
  );
};
