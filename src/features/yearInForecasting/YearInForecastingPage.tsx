/**
 * Year in Forecasting 2026 prototype (issue #1858), builder A, round 2.
 *
 * SHIFT as slipped strata. The wordmark is hand-built block letters cut into
 * horizontal bands that offset against each other along a fault, with a
 * rust layer misregistered behind. That one gesture, layers moving against
 * each other, repeats per scene: stats slide in from opposite sides, month
 * bars rise through a hatched convective band, the focus track climbs the
 * map, and the title reveal parts the ground it sits on.
 *
 * Round 1 problems fixed here: no centred panel hiding the design (each
 * scene is full-bleed with its own composition), no side tap arrows (they
 * sat under the scroll container and could not be clicked), and the real
 * app top-bar cloud mark via BrandSection instead of a redrawn cloud.
 *
 * Data comes from fixture.ts only. Real history storage belongs to another
 * thread, so this page is safe to run signed out and on a local build.
 */
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  CONVECTIVE_WINDOW,
  DENSE_YEAR_DATA,
  MONTH_LABELS,
  SPARSE_YEAR_DATA,
  type Hazard,
  type YearInForecastingData,
} from './fixture';
import { buildSceneIds, convectiveBreakdown, countActiveMonths, focusDrift, pickForecasterTitle, topHazard, type SceneId } from './derive';
import { VOICE_COPY, fillCopy, type Voice } from './copy';
import { CARD_DIMENSIONS, ShareCardCanvas, type CardFormat } from './ShareCard';
import { ShiftWordmark } from './ShiftWordmark';
import { BrandSection } from '../../components/Layout/NavbarSections';
import './YearInForecastingPage.css';

const FocusMap = lazy(() => import('./FocusMap'));

const SCENE_NAMES: Record<SceneId, string> = {
  cover: 'Cover',
  volume: 'Volume',
  guess: 'Guess the top hazard',
  rhythm: 'Year by month',
  map: 'Focus track',
  'best-day': 'Best graded day',
  title: 'Your title',
  card: 'Share card',
};

const HAZARD_LABELS: Record<Hazard, string> = { hail: 'Hail', wind: 'Wind', tornado: 'Tornado' };
const HAZARD_BAR_CLASS: Record<Hazard, string> = { hail: 'yif-bar--hail', wind: 'yif-bar--wind', tornado: 'yif-bar--tornado' };

const PAPER = '#E9DFC6';
const RUST = '#B44A2A';

/** Counts up to value when start flips true. Reduced motion lands on the final number at once. */
const CountUp: React.FC<{ value: number; start: boolean; reducedMotion: boolean }> = ({ value, start, reducedMotion }) => {
  const [display, setDisplay] = useState(reducedMotion ? value : 0);
  useEffect(() => {
    if (!start) {
      setDisplay(reducedMotion ? value : 0);
      return undefined;
    }
    if (reducedMotion) {
      setDisplay(value);
      return undefined;
    }
    let frame = 0;
    const startedAt = performance.now();
    const duration = 1000;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(value * eased));
      if (progress < 1) {
        frame = requestAnimationFrame(tick);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [start, value, reducedMotion]);
  return <>{display}</>;
};

/** The fault band: a rust strata strip with ink ticks. Decorative, always in empty space. */
const FaultBand: React.FC<{ className?: string }> = ({ className }) => (
  <div className={`yif-fault-band${className ? ` ${className}` : ''}`} aria-hidden="true" />
);

export const YearInForecastingPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const voice: Voice = searchParams.get('voice') === 'playful' ? 'playful' : 'discussion';
  const sparse = searchParams.get('data') === 'sparse';
  const data: YearInForecastingData = sparse ? SPARSE_YEAR_DATA : DENSE_YEAR_DATA;

  const scenes = useMemo(() => buildSceneIds(data), [data]);
  const [sceneIndex, setSceneIndex] = useState(0);
  const currentScene: SceneId = scenes[Math.min(sceneIndex, scenes.length - 1)];
  const [settled, setSettled] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [guessedHazard, setGuessedHazard] = useState<Hazard | null>(null);
  const [revealedWithoutGuess, setRevealedWithoutGuess] = useState(false);
  const [cardFormat, setCardFormat] = useState<CardFormat>('story');
  const sceneRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastWheelNavRef = useRef(0);

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(query.matches);
    const onChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    setSettled(false);
    if (sceneRef.current) sceneRef.current.scrollTop = 0;
    const timer = window.setTimeout(() => setSettled(true), reducedMotion ? 0 : 420);
    return () => window.clearTimeout(timer);
  }, [sceneIndex, currentScene, reducedMotion]);

  const goToScene = useCallback(
    (index: number) => {
      setSceneIndex(Math.max(0, Math.min(index, scenes.length - 1)));
    },
    [scenes.length]
  );
  const goNext = useCallback(() => goToScene(sceneIndex + 1), [goToScene, sceneIndex]);
  const goPrev = useCallback(() => goToScene(sceneIndex - 1), [goToScene, sceneIndex]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown' || event.key === 'PageDown') {
        event.preventDefault();
        goNext();
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp' || event.key === 'PageUp') {
        event.preventDefault();
        goPrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev]);

  const setVoiceParam = (nextVoice: Voice) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('voice', nextVoice);
    setSearchParams(params, { replace: true });
  };
  const setDataParam = (nextSparse: boolean) => {
    const params = new URLSearchParams(searchParams.toString());
    if (nextSparse) params.set('data', 'sparse');
    else params.delete('data');
    setSearchParams(params, { replace: true });
    setSceneIndex(0);
    setGuessedHazard(null);
    setRevealedWithoutGuess(false);
  };

  const onWheel = (event: React.WheelEvent) => {
    if (Math.abs(event.deltaY) < 24) return;
    const now = Date.now();
    if (now - lastWheelNavRef.current < 1100) return;
    const scene = sceneRef.current;
    if (scene && scene.scrollHeight > scene.clientHeight + 4) {
      const atBottom = scene.scrollTop + scene.clientHeight >= scene.scrollHeight - 4;
      const atTop = scene.scrollTop <= 4;
      if (event.deltaY > 0 && !atBottom) return;
      if (event.deltaY < 0 && !atTop) return;
    }
    lastWheelNavRef.current = now;
    if (event.deltaY > 0) goNext();
    else goPrev();
  };

  const onTouchStart = (event: React.TouchEvent) => {
    const touch = event.touches[0];
    touchStartRef.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
  };
  const onTouchEnd = (event: React.TouchEvent) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch) return;
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    if (Math.abs(deltaX) < 56 || Math.abs(deltaX) < Math.abs(deltaY) * 1.4) return;
    if (deltaX < 0) goNext();
    else goPrev();
  };

  const titleInfo = useMemo(() => pickForecasterTitle(data), [data]);
  const top = topHazard(data);
  const breakdown = convectiveBreakdown(data);
  const drift = focusDrift(data);
  const copy = VOICE_COPY[voice];
  const tokens: Record<string, string | number> = {
    forecasts: data.forecasts,
    days: data.forecastDays,
    streak: data.longestStreakDays,
    graded: data.gradedCount,
    activeMonths: countActiveMonths(data),
    topHazard: top ? HAZARD_LABELS[top.hazard] : '—',
    topShare: top ? Math.round(top.share * 100) : 0,
    windowLabel: breakdown.windowLabel,
    windowForecasts: breakdown.windowForecasts,
    windowShare: breakdown.share === null ? 0 : Math.round(breakdown.share * 100),
    latRange: drift ? drift.latRange : 0,
    bestDate: data.bestGradedDay?.dateLabel ?? '—',
    bestGrade: data.bestGradedDay?.grade ?? '—',
    bestHazard: data.bestGradedDay ? HAZARD_LABELS[data.bestGradedDay.hazard] : '—',
    title: titleInfo.title,
  };
  const filled = (text: string): string => fillCopy(text, tokens);
  const sceneCopy = copy[currentScene];
  const isLastScene = sceneIndex >= scenes.length - 1;
  const hazardRevealed = guessedHazard !== null || revealedWithoutGuess;
  const counter = `${String(sceneIndex + 1).padStart(2, '0')} / ${String(scenes.length).padStart(2, '0')}`;

  const downloadCard = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `gfc-year-in-forecasting-2026-${cardFormat}.png`;
      link.click();
      URL.revokeObjectURL(url);
    }, 'image/png');
  };

  const renderGuessScene = () => (
    <div className="yif-guess-rows">
      {data.hazardMix?.map((entry) => {
        const isPicked = guessedHazard === entry.hazard;
        const isTop = top?.hazard === entry.hazard;
        return (
          <div key={entry.hazard} className={`yif-guess-row${isPicked ? ' is-picked' : ''}`}>
            <button
              type="button"
              className="yif-guess-button"
              aria-pressed={isPicked}
              onClick={() => {
                setGuessedHazard(entry.hazard);
                setRevealedWithoutGuess(false);
              }}
            >
              {HAZARD_LABELS[entry.hazard]}
            </button>
            <div className="yif-guess-track" aria-hidden="true">
              <div
                className={`yif-guess-fill ${HAZARD_BAR_CLASS[entry.hazard]}`}
                style={{ width: hazardRevealed ? `${entry.share * 100}%` : '0%' }}
              />
            </div>
            <span className="yif-guess-share">{hazardRevealed ? `${Math.round(entry.share * 100)}%` : '?'}</span>
            {hazardRevealed && isTop ? <span className="yif-guess-led">led the mix</span> : null}
          </div>
        );
      })}
      {guessedHazard && top ? (
        <p className="yif-feedback" role="status">
          {fillCopy(guessedHazard === top.hazard ? copy.guessRight : copy.guessWrong, tokens)}
        </p>
      ) : (
        <button type="button" className="yif-text-button" onClick={() => setRevealedWithoutGuess(true)}>
          Reveal without guessing
        </button>
      )}
    </div>
  );

  const renderRhythmScene = () => {
    const maxCount = Math.max(...data.forecastsByMonth, 1);
    return (
      <div className="yif-bars-wrap">
        <div className="yif-window-band" aria-hidden="true" />
        <div
          className="yif-bars"
          role="img"
          aria-label={`Forecasts by month. ${data.forecastsByMonth.map((count, index) => `${MONTH_LABELS[index]} ${count}`).join(', ')}`}
        >
          {data.forecastsByMonth.map((count, index) => {
            const inWindow = index >= CONVECTIVE_WINDOW.startMonthIndex && index <= CONVECTIVE_WINDOW.endMonthIndex;
            const pct = Math.max((count / maxCount) * 100, count > 0 ? 4 : 0);
            return (
              <div key={MONTH_LABELS[index]} className="yif-bar-column">
                <div className="yif-bar-track">
                  <span className="yif-bar-value" style={{ bottom: `calc(${pct}% + 6px)` }}>
                    {count > 0 ? count : ''}
                  </span>
                  <div
                    className={`yif-bar-fill${inWindow ? ' is-window' : ''}${settled ? ' is-grown' : ''}`}
                    style={{ height: `${pct}%`, transitionDelay: `${index * 70}ms` }}
                  />
                </div>
                <span className="yif-bar-month">{MONTH_LABELS[index]}</span>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderTitleLines = (ghost: boolean) => {
    const words = titleInfo.title.split(' ');
    return words.map((word, index) => (
      <span
        key={`${word}-${index}`}
        className={`yif-title-line${ghost ? ' is-ghost' : ''}`}
        style={{ marginLeft: ghost ? undefined : `${[0, 54, 18, 38][index % 4]}px` }}
      >
        {word}
      </span>
    ));
  };

  const renderScene = (): React.ReactNode => {
    switch (currentScene) {
      case 'cover':
        return (
          <div className="yif-cover">
            <p className="yif-kicker yif-kicker--paper">{filled(sceneCopy.kicker)}</p>
            <h2 className="yif-sr-only">{filled(sceneCopy.heading)}</h2>
            <ShiftWordmark ink={PAPER} ghost={RUST} settled={settled} className="yif-cover-word" />
            <FaultBand className="yif-cover-fault" />
            <div className="yif-cover-bottom">
              <p className="yif-cover-body">{filled(sceneCopy.body)}</p>
              <div className="yif-cover-actions">
                <p className="yif-cover-teaser">
                  {data.forecasts < 5
                    ? `Somewhere in here: ${data.forecasts} forecasts, counted honestly.`
                    : `Somewhere in here: ${data.forecasts} forecasts and ${data.forecastDays} forecast days.`}
                </p>
                <button type="button" className="yif-primary-button" onClick={goNext}>
                  {voice === 'playful' ? 'Start the slide' : 'Begin'}
                </button>
              </div>
            </div>
            <span className="yif-vertical-label" aria-hidden="true">
              Two layers · one year
            </span>
          </div>
        );
      case 'volume':
        return (
          <div className="yif-volume">
            <div className="yif-scene-head">
              <p className="yif-kicker">{filled(sceneCopy.kicker)}</p>
              <h2 className="yif-sr-only">{filled(sceneCopy.heading)}</h2>
              <p className="yif-lede">{filled(sceneCopy.body)}</p>
            </div>
            <div className="yif-volume-grid">
              <div className="yif-big-stat yif-big-stat--forecasts">
                <span className="yif-big-num-wrap">
                  <span className="yif-big-num-ghost" aria-hidden="true">
                    <CountUp value={data.forecasts} start={settled} reducedMotion={reducedMotion} />
                  </span>
                  <span className="yif-big-num">
                    <CountUp value={data.forecasts} start={settled} reducedMotion={reducedMotion} />
                  </span>
                </span>
                <span className="yif-stat-label">Forecasts made</span>
              </div>
              <div className="yif-big-stat yif-big-stat--days">
                <span className="yif-big-num-wrap yif-big-num-wrap--small">
                  <span className="yif-big-num-ghost yif-big-num-ghost--moss" aria-hidden="true">
                    <CountUp value={data.forecastDays} start={settled} reducedMotion={reducedMotion} />
                  </span>
                  <span className="yif-big-num yif-big-num--moss">
                    <CountUp value={data.forecastDays} start={settled} reducedMotion={reducedMotion} />
                  </span>
                </span>
                <span className="yif-stat-label">Forecast days</span>
              </div>
            </div>
            <div className="yif-streak-row">
              <span className="yif-streak-value">{data.longestStreakDays}</span>
              <span className="yif-stat-label yif-stat-label--inline">Longest streak, days</span>
              <span className="yif-streak-ticks" aria-hidden="true">
                {Array.from({ length: data.longestStreakDays }, (_, index) => (
                  <span
                    key={index}
                    className={`yif-streak-tick${settled ? ' is-lit' : ''}`}
                    style={{ transitionDelay: `${index * 140}ms` }}
                  />
                ))}
              </span>
              <span className="yif-streak-note">
                {data.forecasts < 5 ? 'A short record. No averages, no scores.' : `Forecasts in ${countActiveMonths(data)} of 12 months.`}
              </span>
            </div>
          </div>
        );
      case 'guess':
        return (
          <div className="yif-guess-scene">
            <p className="yif-kicker">{filled(sceneCopy.kicker)}</p>
            <h2 className="yif-heading">{filled(sceneCopy.heading)}</h2>
            <p className="yif-lede">{filled(sceneCopy.body)}</p>
            {renderGuessScene()}
          </div>
        );
      case 'rhythm':
        return (
          <div className="yif-rhythm">
            <div className="yif-rhythm-head">
              <div>
                <p className="yif-kicker">{filled(sceneCopy.kicker)}</p>
                <h2 className="yif-heading">{filled(sceneCopy.heading)}</h2>
              </div>
              <p className="yif-lede">{filled(sceneCopy.body)}</p>
            </div>
            {renderRhythmScene()}
            <p className="yif-window-note">
              Convective season placeholder ({breakdown.windowLabel}): {breakdown.windowForecasts} of {breakdown.totalForecasts} forecasts
              {breakdown.share !== null ? ` (${Math.round(breakdown.share * 100)}%)` : ''}.
            </p>
          </div>
        );
      case 'map':
        return (
          <>
            <div className="yif-map-layer">
              {data.focusCentres ? (
                <Suspense fallback={<div className="yif-map-loading">Loading the real map…</div>}>
                  <FocusMap centres={data.focusCentres} reducedMotion={reducedMotion} />
                </Suspense>
              ) : null}
            </div>
            <div className="yif-map-label">
              <p className="yif-kicker yif-kicker--rust">{filled(sceneCopy.kicker)}</p>
              <h2 className="yif-heading yif-heading--paper">{filled(sceneCopy.heading)}</h2>
              <p className="yif-map-body">{filled(sceneCopy.body)}</p>
            </div>
            <div className="yif-map-strip">
              <span>Monthly centres on the OpenFreeMap basemap GFC maps already use. Centres, not outlines.</span>
              {drift ? <span className="yif-map-strip-stat">{drift.latRange}° latitude span</span> : null}
            </div>
          </>
        );
      case 'best-day':
        return (
          <div className={`yif-best${settled ? ' is-open' : ''}`}>
            <h2 className="yif-sr-only">{filled(sceneCopy.heading)}</h2>
            <p className="yif-kicker yif-kicker--paper">{filled(sceneCopy.kicker)}</p>
            <div className="yif-best-grid">
              <span className="yif-best-grade-wrap">
                <span className="yif-best-grade-ghost" aria-hidden="true">
                  {data.bestGradedDay?.grade}
                </span>
                <span className="yif-best-grade">{data.bestGradedDay?.grade}</span>
              </span>
              <div className="yif-best-side">
                <span className="yif-best-date">{data.bestGradedDay?.dateLabel}</span>
                <span className="yif-best-hazard">
                  {data.bestGradedDay ? `${HAZARD_LABELS[data.bestGradedDay.hazard]} forecast` : ''} · 1 of {data.gradedCount} graded
                </span>
                <p className="yif-best-body">{filled(sceneCopy.body)}</p>
              </div>
            </div>
          </div>
        );
      case 'title':
        return (
          <div className="yif-title-scene">
            <p className="yif-kicker">{filled(sceneCopy.kicker)}</p>
            <h2 className="yif-sr-only">{titleInfo.title}</h2>
            <div className="yif-title-stack-wrap">
              <div className="yif-title-stack yif-title-stack--ghost" aria-hidden="true">
                {renderTitleLines(true)}
              </div>
              <div className="yif-title-stack yif-title-stack--main">{renderTitleLines(false)}</div>
            </div>
            <p className="yif-lede yif-title-lede">{filled(sceneCopy.body)}</p>
            <ul className="yif-rules">
              {titleInfo.rulesApplied.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
            <p className="yif-basis-note">
              Based on {data.forecasts} forecasts
              {top ? ` · top hazard ${HAZARD_LABELS[top.hazard]} at ${Math.round(top.share * 100)}%` : ''} · {countActiveMonths(data)} active months
            </p>
          </div>
        );
      case 'card':
        return (
          <div className="yif-card-scene">
            <div className="yif-card-head">
              <p className="yif-kicker yif-kicker--rust">{filled(sceneCopy.kicker)}</p>
              <h2 className="yif-heading yif-heading--paper yif-heading--card">{filled(sceneCopy.heading)}</h2>
              <p className="yif-card-body">{filled(sceneCopy.body)}</p>
            </div>
            <div className="yif-card-row">
              <div className="yif-card-preview">
                <ShareCardCanvas data={data} title={titleInfo.title} format={cardFormat} canvasRef={canvasRef} />
              </div>
              <div className="yif-card-actions">
                <div className="yif-card-controls" role="group" aria-label="Card size">
                  {(Object.keys(CARD_DIMENSIONS) as CardFormat[]).map((format) => (
                    <button
                      key={format}
                      type="button"
                      className={`yif-choice-button${cardFormat === format ? ' is-active' : ''}`}
                      aria-pressed={cardFormat === format}
                      onClick={() => setCardFormat(format)}
                    >
                      {format === 'story' ? 'Story' : 'Post'} ({CARD_DIMENSIONS[format].width}×{CARD_DIMENSIONS[format].height})
                    </button>
                  ))}
                </div>
                <button type="button" className="yif-primary-button" onClick={downloadCard}>
                  Download PNG ({CARD_DIMENSIONS[cardFormat].width}×{CARD_DIMENSIONS[cardFormat].height})
                </button>
                <p className="yif-card-note">Drawn at export size from this page. Includes the focus map. No waiting on animation.</p>
              </div>
            </div>
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <div className={`yif-root${settled ? ' is-open' : ''}${reducedMotion ? ' yif-reduced' : ''}`}>
      <h1 className="yif-sr-only">Your year in forecasting, 2026</h1>
      <header className="yif-header">
        <BrandSection />
        <div className="yif-header-controls">
          <span className="yif-counter" aria-label={`Scene ${sceneIndex + 1} of ${scenes.length}`}>
            {counter}
          </span>
          <div className="yif-toggle-group" role="group" aria-label="Voice">
            <button type="button" className={voice === 'discussion' ? 'is-active' : ''} aria-pressed={voice === 'discussion'} onClick={() => setVoiceParam('discussion')}>
              Discussion
            </button>
            <button type="button" className={voice === 'playful' ? 'is-active' : ''} aria-pressed={voice === 'playful'} onClick={() => setVoiceParam('playful')}>
              Playful
            </button>
          </div>
          <div className="yif-toggle-group yif-toggle-group--data" role="group" aria-label="Sample data">
            <button type="button" className={!sparse ? 'is-active' : ''} aria-pressed={!sparse} onClick={() => setDataParam(false)}>
              Dense
            </button>
            <button type="button" className={sparse ? 'is-active' : ''} aria-pressed={sparse} onClick={() => setDataParam(true)}>
              Sparse
            </button>
          </div>
          <button type="button" className="yif-skip-button" onClick={() => goToScene(scenes.length - 1)}>
            Skip to my card
          </button>
        </div>
      </header>

      <main
        className="yif-stage"
        onWheel={onWheel}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        aria-label="Year in Forecasting story. Use arrow keys, swipe, scroll, or the buttons to move between scenes."
      >
        <section
          key={`${currentScene}-${voice}-${sparse ? 'sparse' : 'dense'}`}
          ref={sceneRef}
          className={`yif-scene yif-scene--${currentScene}`}
          aria-live="polite"
        >
          {renderScene()}
        </section>
      </main>

      <nav className="yif-footer" aria-label="Story controls">
        <button type="button" className="yif-nav-button" onClick={goPrev} disabled={sceneIndex === 0}>
          Back
        </button>
        <div className="yif-progress" role="group" aria-label="Scenes">
          {scenes.map((scene, index) => (
            <button
              key={scene}
              type="button"
              className={`yif-progress-tick${index === sceneIndex ? ' is-current' : ''}`}
              aria-label={`Scene ${index + 1}: ${SCENE_NAMES[scene]}`}
              aria-current={index === sceneIndex ? 'step' : undefined}
              onClick={() => goToScene(index)}
            />
          ))}
        </div>
        {isLastScene ? (
          <button type="button" className="yif-nav-button yif-nav-button--primary" onClick={() => goToScene(0)}>
            Watch again
          </button>
        ) : (
          <button type="button" className="yif-nav-button yif-nav-button--primary" onClick={goNext}>
            Next
          </button>
        )}
      </nav>
    </div>
  );
};

export default YearInForecastingPage;
