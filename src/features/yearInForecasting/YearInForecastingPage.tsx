/**
 * Year in Forecasting 2026 prototype (issue #1858), builder A concept.
 *
 * SHIFT as a fault line. Every scene sits on two plates that start joined
 * along a jagged seam, then ease apart. The left plate carries what was
 * issued, the right plate carries what the year did in return, and the
 * payoff for the scene lands in the gap between them. Plates close again
 * when the next scene arrives.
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
import './YearInForecastingPage.css';

const FocusMap = lazy(() => import('./FocusMap'));

const GATED_SCENE_NAMES: Record<SceneId, string> = {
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

/** GFC cloud mark outline, drawn to match the right half of the marketing brand lockup. */
const CloudMark: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 240 140" aria-hidden="true" focusable="false">
    <path
      d="M38 108 L182 108 C206 108 214 80 196 64 C184 40 152 34 134 46 C120 20 80 18 64 40 C40 46 30 68 40 86 C30 102 32 108 38 108 Z"
      fill="none"
      stroke="currentColor"
      strokeWidth="11"
      strokeLinejoin="round"
    />
  </svg>
);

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
    const duration = 900;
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

export const YearInForecastingPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const voice: Voice = searchParams.get('voice') === 'playful' ? 'playful' : 'discussion';
  const sparse = searchParams.get('data') === 'sparse';
  const data: YearInForecastingData = sparse ? SPARSE_YEAR_DATA : DENSE_YEAR_DATA;

  const scenes = useMemo(() => buildSceneIds(data), [data]);
  const [sceneIndex, setSceneIndex] = useState(0);
  const currentScene: SceneId = scenes[Math.min(sceneIndex, scenes.length - 1)];
  const [platesOpen, setPlatesOpen] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [guessedHazard, setGuessedHazard] = useState<Hazard | null>(null);
  const [revealedWithoutGuess, setRevealedWithoutGuess] = useState(false);
  const [cardFormat, setCardFormat] = useState<CardFormat>('story');
  const panelRef = useRef<HTMLDivElement>(null);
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
    setPlatesOpen(false);
    if (panelRef.current) panelRef.current.scrollTop = 0;
    const timer = window.setTimeout(() => setPlatesOpen(true), reducedMotion ? 0 : 420);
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
    const panel = panelRef.current;
    if (panel && panel.scrollHeight > panel.clientHeight + 4) {
      const atBottom = panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 4;
      const atTop = panel.scrollTop <= 4;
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
  const sceneCopy = copy[currentScene];
  const isLastScene = sceneIndex >= scenes.length - 1;
  const hazardRevealed = guessedHazard !== null || revealedWithoutGuess;

  const ghostLabels: Record<SceneId, [string, string]> = {
    cover: ['20', '26'],
    volume: [String(data.forecasts), String(data.forecastDays)],
    guess: ['?', '%'],
    rhythm: [String(countActiveMonths(data)), 'MOS'],
    map: ['N', 'S'],
    'best-day': [data.bestGradedDay?.grade ?? '—', data.bestGradedDay ? HAZARD_LABELS[data.bestGradedDay.hazard].toUpperCase() : '—'],
    title: ['2026', '26'],
    card: ['GFC', '2026'],
  };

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
    <div className="yif-scene-inner">
      {data.hazardMix ? (
        <div className="yif-guess-rows">
          {data.hazardMix.map((entry) => {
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
        </div>
      ) : null}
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
      <div className="yif-scene-inner">
        <div className="yif-bars" role="img" aria-label={`Forecasts by month. ${data.forecastsByMonth.map((count, index) => `${MONTH_LABELS[index]} ${count}`).join(', ')}`}>
          {data.forecastsByMonth.map((count, index) => {
            const inWindow = index >= CONVECTIVE_WINDOW.startMonthIndex && index <= CONVECTIVE_WINDOW.endMonthIndex;
            return (
              <div key={MONTH_LABELS[index]} className="yif-bar-column">
                <div className="yif-bar-track">
                  <span
                    className="yif-bar-value"
                    style={{ bottom: `calc(${Math.max((count / maxCount) * 100, count > 0 ? 4 : 0)}% + 6px)` }}
                  >
                    {count > 0 ? count : ''}
                  </span>
                  <div
                    className={`yif-bar-fill${inWindow ? ' is-window' : ''}${platesOpen ? ' is-grown' : ''}`}
                    style={{ height: `${Math.max((count / maxCount) * 100, count > 0 ? 4 : 0)}%`, transitionDelay: `${index * 70}ms` }}
                  />
                </div>
                <span className="yif-bar-month">{MONTH_LABELS[index]}</span>
              </div>
            );
          })}
        </div>
        <div className="yif-window-row" aria-hidden="true">
          {MONTH_LABELS.map((label, index) => (
            <span
              key={label}
              className={
                index >= CONVECTIVE_WINDOW.startMonthIndex && index <= CONVECTIVE_WINDOW.endMonthIndex ? 'is-window-segment' : undefined
              }
            />
          ))}
        </div>
        <p className="yif-window-note">
          Convective season placeholder ({breakdown.windowLabel}): {breakdown.windowForecasts} of {breakdown.totalForecasts} forecasts
          {breakdown.share !== null ? ` (${Math.round(breakdown.share * 100)}%)` : ''}.
        </p>
      </div>
    );
  };

  const renderSceneBody = (): React.ReactNode => {
    switch (currentScene) {
      case 'cover':
        return (
          <div className="yif-scene-inner yif-cover-inner">
            <p className="yif-teaser">
              {data.forecasts < 5
                ? `Somewhere in here: ${data.forecasts} forecasts, counted honestly.`
                : `Somewhere in here: ${data.forecasts} forecasts and ${data.forecastDays} forecast days.`}
            </p>
            <button type="button" className="yif-primary-button" onClick={goNext}>
              {voice === 'playful' ? 'Start the slide' : 'Begin'}
            </button>
          </div>
        );
      case 'volume':
        return (
          <div className="yif-scene-inner">
            <div className="yif-stat-row">
              <div className="yif-stat">
                <span className="yif-stat-value">
                  <CountUp value={data.forecasts} start={platesOpen} reducedMotion={reducedMotion} />
                </span>
                <span className="yif-stat-label">Forecasts made</span>
              </div>
              <div className="yif-stat">
                <span className="yif-stat-value">
                  <CountUp value={data.forecastDays} start={platesOpen} reducedMotion={reducedMotion} />
                </span>
                <span className="yif-stat-label">Forecast days</span>
              </div>
              <div className="yif-stat">
                <span className="yif-stat-value">{data.longestStreakDays}</span>
                <span className="yif-stat-label">Longest streak, days</span>
                <span className="yif-streak-ticks" aria-hidden="true">
                  {Array.from({ length: data.longestStreakDays }, (_, index) => (
                    <span
                      key={index}
                      className={`yif-streak-tick${platesOpen ? ' is-lit' : ''}`}
                      style={{ transitionDelay: `${index * 140}ms` }}
                    />
                  ))}
                </span>
              </div>
            </div>
            {data.forecasts < 5 ? (
              <p className="yif-small-note">A short record. No averages, no scores. Your title and card below say exactly that.</p>
            ) : (
              <p className="yif-small-note">Forecasts in {countActiveMonths(data)} of 12 months.</p>
            )}
          </div>
        );
      case 'guess':
        return renderGuessScene();
      case 'rhythm':
        return renderRhythmScene();
      case 'map':
        return (
          <div className="yif-scene-inner">
            {data.focusCentres ? (
              <Suspense fallback={<div className="yif-map-loading">Loading the real map…</div>}>
                <FocusMap centres={data.focusCentres} reducedMotion={reducedMotion} />
              </Suspense>
            ) : null}
            <p className="yif-small-note">Monthly focus centres on the OpenFreeMap basemap GFC maps already use. Centres, not outlines.</p>
          </div>
        );
      case 'best-day':
        return (
          <div className="yif-scene-inner">
            <div className={`yif-best-day${platesOpen ? ' is-open' : ''}`}>
              <span className="yif-grade-chip">{data.bestGradedDay?.grade}</span>
              <div className="yif-best-day-text">
                <span className="yif-best-day-date">{data.bestGradedDay?.dateLabel}</span>
                <span className="yif-best-day-hazard">
                  {data.bestGradedDay ? HAZARD_LABELS[data.bestGradedDay.hazard] : ''} forecast · 1 of {data.gradedCount} graded
                </span>
              </div>
            </div>
          </div>
        );
      case 'title':
        return (
          <div className="yif-scene-inner">
            <ul className="yif-rules">
              {titleInfo.rulesApplied.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
            <p className="yif-small-note">
              Based on {data.forecasts} forecasts
              {top ? ` · top hazard ${HAZARD_LABELS[top.hazard]} at ${Math.round(top.share * 100)}%` : ''} · {countActiveMonths(data)} active months
            </p>
          </div>
        );
      case 'card':
        return (
          <div className="yif-scene-inner yif-card-inner">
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
              <p className="yif-small-note">Drawn at export size from this page. No waiting on animation.</p>
            </div>
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <div className={`yif-root${platesOpen ? ' is-open' : ''}${reducedMotion ? ' yif-reduced' : ''}`}>
      <h1 className="yif-sr-only">Your year in forecasting, 2026</h1>
      <header className="yif-header">
        <div className="yif-brand">
          <CloudMark className="yif-cloud-mark" />
          <span className="yif-brand-name">GFC</span>
          <span className="yif-brand-divider" aria-hidden="true" />
          <span className="yif-brand-sub">Year in Forecasting</span>
        </div>
        <div className="yif-header-controls">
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
        <div className="yif-trench" aria-hidden="true">
          <span className="yif-trench-glow" />
        </div>
        <div className="yif-plate yif-plate--left" aria-hidden="true">
          <svg className="yif-seam-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <polyline points="58.5,0 53.2,18 56.5,36 50,54 53.2,72 46.3,88 44,100" />
          </svg>
          <span className="yif-ghost yif-ghost--left">{ghostLabels[currentScene][0]}</span>
          <span className="yif-plate-caption yif-plate-caption--left">Plate A · what you issued</span>
        </div>
        <div className="yif-plate yif-plate--right" aria-hidden="true">
          <svg className="yif-seam-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <polyline points="58.5,0 53.2,18 56.5,36 50,54 53.2,72 46.3,88 44,100" />
          </svg>
          <span className="yif-ghost yif-ghost--right">{ghostLabels[currentScene][1]}</span>
          <span className="yif-plate-caption yif-plate-caption--right">Plate B · what the year did</span>
        </div>

        <button type="button" className="yif-tap-zone yif-tap-zone--prev" aria-label="Previous scene" onClick={goPrev} disabled={sceneIndex === 0}>
          ‹
        </button>
        <button type="button" className="yif-tap-zone yif-tap-zone--next" aria-label="Next scene" onClick={goNext} disabled={isLastScene}>
          ›
        </button>

        <div className="yif-panel-scroll" ref={panelRef}>
          <section key={`${currentScene}-${voice}-${sparse ? 'sparse' : 'dense'}`} className="yif-panel" aria-live="polite">
            <p className="yif-kicker">{fillCopy(sceneCopy.kicker, tokens)}</p>
            <h2 className={`yif-heading${['volume', 'best-day', 'title'].includes(currentScene) ? ' yif-fade-late' : ''}`}>
              {fillCopy(sceneCopy.heading, tokens)}
            </h2>
            <p className="yif-body">{fillCopy(sceneCopy.body, tokens)}</p>
            {renderSceneBody()}
          </section>
        </div>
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
              aria-label={`Scene ${index + 1}: ${GATED_SCENE_NAMES[scene]}`}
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
