/**
 * The recap deck. One scene at a time: arrow keys, wheel, swipe, tap or the Continue button move
 * to the next scene. URL params choose the voice (`voice`), the sample (`data`) and the review view
 * (`review=1`, every scene stacked and at rest). Reduced motion shows the resting state of every scene.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type TouchEvent } from 'react';
import { useSearchParams } from 'react-router';
import { COPY, isVoice, type Voice } from './copy';
import { SAMPLE_YEARS, type SampleYearKey } from './yearData';
import { sceneAvailability, type SceneId } from './yearStats';
import { usePrefersReducedMotion } from './useMotion';
import BrandMark from './BrandMark';
import {
  CoverScene,
  GradedScene,
  HazardScene,
  MonthsScene,
  SeasonScene,
  ShareScene,
  ShiftScene,
  TitleScene,
  VolumeScene,
} from './scenes';
import './YearInForecasting.css';

const SCENE_ORDER: SceneId[] = ['cover', 'volume', 'months', 'shift', 'season', 'hazard', 'graded', 'title', 'share'];

const SCENE_NAME: Record<SceneId, string> = {
  cover: 'Cover',
  volume: 'Forecasts',
  months: 'Months',
  shift: 'Shift',
  season: 'Convective season',
  hazard: 'Hazard mix',
  graded: 'Verification',
  title: 'Your title',
  share: 'Share card',
};

const INTERACTIVE_SELECTOR = 'button, input, label, a, select, textarea';
const WHEEL_THRESHOLD = 24;
const WHEEL_LOCK_MS = 700;
const SWIPE_THRESHOLD = 40;

/** The recap deck: navigation, URL controls (voice, sample, review) and the scene list. */
const YearInForecastingExperience = () => {
  const [params, setParams] = useSearchParams();
  const voiceParam = params.get('voice');
  const voice: Voice = isVoice(voiceParam) ? voiceParam : 'discussion';
  const dataKey: SampleYearKey = params.get('data') === 'sparse' ? 'sparse' : 'dense';
  const review = params.get('review') === '1';
  const copy = COPY[voice];
  const data = SAMPLE_YEARS[dataKey];
  const reduced = usePrefersReducedMotion();
  const final = reduced || review;

  const available = useMemo(() => {
    const scenes = sceneAvailability(data);
    return SCENE_ORDER.filter((id) => scenes[id]);
  }, [data]);

  const [index, setIndex] = useState(0);
  const safeIndex = Math.min(index, available.length - 1);
  const current = available[safeIndex];
  const shareIndex = available.indexOf('share');

  const stageRef = useRef<HTMLDivElement>(null);
  const indexRef = useRef(safeIndex);
  const lengthRef = useRef(available.length);
  const reviewRef = useRef(review);
  const lastMoveRef = useRef(0);
  const touchStartRef = useRef<number | null>(null);
  indexRef.current = safeIndex;
  lengthRef.current = available.length;
  reviewRef.current = review;

  const goTo = useCallback((next: number) => {
    const clamped = Math.max(0, Math.min(lengthRef.current - 1, next));
    indexRef.current = clamped;
    setIndex(clamped);
  }, []);

  const step = useCallback(
    (direction: 1 | -1): boolean => {
      const next = indexRef.current + direction;
      if (next < 0 || next >= lengthRef.current) return false;
      const now = Date.now();
      if (now - lastMoveRef.current < WHEEL_LOCK_MS) return true;
      lastMoveRef.current = now;
      goTo(next);
      return true;
    },
    [goTo]
  );

  // Keyboard: arrows and page keys move scenes. A focused range input keeps its own arrow keys.
  /** Arrow keys and page keys move scenes. */
  useEffect(() => {
    if (review) return undefined;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target instanceof Element && target.closest('input[type="range"], textarea, select')) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      let direction: 1 | -1 | 0 = 0;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown' || event.key === 'PageDown') direction = 1;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowUp' || event.key === 'PageUp') direction = -1;
      if (direction !== 0 && step(direction)) event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [review, step]);

  // Wheel: a scroll moves one scene, and page scroll resumes at the first and last scene.
  /** Wheel moves one scene; page scroll resumes at the first and last scene. */
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || review) return undefined;
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) < WHEEL_THRESHOLD) return;
      const direction = event.deltaY > 0 ? 1 : -1;
      const next = indexRef.current + direction;
      if (next < 0 || next >= lengthRef.current) return;
      event.preventDefault();
      step(direction);
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [review, step]);

  /** Records where a touch began, for swipe detection. */
  const onTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    touchStartRef.current = event.touches[0]?.clientY ?? null;
  };

  /** A swipe of at least the threshold moves one scene. */
  const onTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    const end = event.changedTouches[0]?.clientY;
    touchStartRef.current = null;
    if (start === null || end === undefined || reviewRef.current) return;
    const delta = start - end;
    if (Math.abs(delta) >= SWIPE_THRESHOLD) step(delta > 0 ? 1 : -1);
  };

  /** A tap on the stage, outside any control, moves to the next scene. */
  const onStageClick = (event: MouseEvent<HTMLDivElement>) => {
    if (review) return;
    const target = event.target as Element;
    if (target.closest(INTERACTIVE_SELECTOR)) return;
    step(1);
  };

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value === null) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };

  const renderScene = (id: SceneId) => {
    const props = { data, copy, final };
    switch (id) {
      case 'cover':
        return <CoverScene key={id} copy={copy} final={final} />;
      case 'volume':
        return <VolumeScene key={id} {...props} />;
      case 'months':
        return <MonthsScene key={id} {...props} />;
      case 'shift':
        return <ShiftScene key={id} {...props} />;
      case 'season':
        return <SeasonScene key={id} {...props} />;
      case 'hazard':
        return <HazardScene key={id} {...props} />;
      case 'graded':
        return <GradedScene key={id} {...props} />;
      case 'title':
        return <TitleScene key={id} {...props} />;
      case 'share':
        return <ShareScene key={id} {...props} />;
    }
  };

  const isLast = safeIndex >= available.length - 1;

  return (
    <div className={`yiy-root${review ? ' is-review' : ''}`} data-voice={voice} data-sample={dataKey}>
      <header className="yiy-topbar">
        <div className="yiy-brand">
          <BrandMark size="32px" tone="dark" />
          <span className="yiy-brand-text">
            <span className="yiy-brand-name">Graphical Forecast Creator</span>
            <span className="yiy-brand-sub">Year in Forecasting</span>
          </span>
        </div>
        <div className="yiy-controls">
          <div className="yiy-seg" role="group" aria-label={copy.voiceLabel}>
            {(['discussion', 'playful'] as Voice[]).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={voice === option}
                onClick={() => setParam('voice', option)}
              >
                {option === 'discussion' ? 'Discussion' : 'Playful'}
              </button>
            ))}
          </div>
          <div className="yiy-seg" role="group" aria-label="Sample data">
            {(['dense', 'sparse'] as SampleYearKey[]).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={dataKey === option}
                onClick={() => {
                  setIndex(0);
                  setParam('data', option === 'sparse' ? 'sparse' : null);
                }}
              >
                {option === 'dense' ? 'Dense sample' : 'Sparse sample'}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="yiy-button-quiet"
            aria-pressed={review}
            onClick={() => setParam('review', review ? null : '1')}
          >
            {copy.reviewToggle}
          </button>
          {!review && shareIndex >= 0 ? (
            <button type="button" className="yiy-button" onClick={() => goTo(shareIndex)}>
              {copy.skip}
            </button>
          ) : null}
        </div>
      </header>

      <p className="yiy-data-note">{copy.dataNote}</p>

      <div
        ref={stageRef}
        className="yiy-stage"
        onClick={onStageClick}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        {review
          ? available.map((id) => (
              <div key={id} className="yiy-review-block">
                {renderScene(id)}
              </div>
            ))
          : current
            ? renderScene(current)
            : null}
      </div>

      {!review ? (
        <nav className="yiy-deck-nav" aria-label="Scene navigation">
          <button type="button" className="yiy-button-quiet" onClick={() => step(-1)} disabled={safeIndex === 0}>
            Back
          </button>
          <ol className="yiy-dots">
            {available.map((id, position) => (
              <li key={id}>
                <button
                  type="button"
                  aria-label={`Scene ${position + 1} of ${available.length}: ${SCENE_NAME[id]}`}
                  aria-current={position === safeIndex ? 'step' : undefined}
                  onClick={() => goTo(position)}
                />
              </li>
            ))}
          </ol>
          {isLast ? (
            <span className="yiy-deck-end">End of your year</span>
          ) : (
            <button type="button" className="yiy-button" onClick={() => step(1)}>
              {copy.next}
            </button>
          )}
        </nav>
      ) : null}
    </div>
  );
};

export default YearInForecastingExperience;
