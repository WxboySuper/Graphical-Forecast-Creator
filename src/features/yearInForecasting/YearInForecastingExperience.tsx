/**
 * Main orchestrator for Year in Forecasting 2026 ("SHIFT").
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router';
import { GfcCloudMark } from './GfcCloudMark';
import { getYearInForecastingFixture } from './fixtures';
import { loadRealBoundaries, type ProjectedBoundaries } from './geoMap';
import { buildScenePanels } from './RecapScenes';
import { exportShareCardPng } from './ShareCardRenderer';
import { buildRecapMetrics, deriveForecasterTitle, selectVisibleScenes } from './titleRules';
import type { HazardKind, ShareCardFormat, YearRecapDatasetKey, YearRecapVoice } from './types';
import { buildVoiceCopy } from './voiceCopy';
import './YearInForecasting.css';

interface ToastCtx { addToast?: (message: string, type?: 'success' | 'error' | 'info') => void; }

/** Renders the complete Year in Forecasting 2026 Wrapped-style experience. */
export const YearInForecastingExperience: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const outlet = useOutletContext<ToastCtx | null>();
  const voice: YearRecapVoice = params.get('voice') === 'discussion' ? 'discussion' : 'playful';
  const datasetKey: YearRecapDatasetKey = params.get('data') === 'sparse' ? 'sparse' : 'dense';

  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false);

  const data = useMemo(() => getYearInForecastingFixture(datasetKey), [datasetKey]);
  const metrics = useMemo(() => buildRecapMetrics(data), [data]);
  const titleResult = useMemo(() => deriveForecasterTitle(data, metrics), [data, metrics]);
  const scenes = useMemo(() => selectVisibleScenes(data), [data]);
  const copy = useMemo(() => buildVoiceCopy(voice, data, metrics), [voice, data, metrics]);

  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(!reduced);
  const [progress, setProgress] = useState(0);
  const [revealed, setRevealed] = useState(reduced);
  const [entering, setEntering] = useState(!reduced);
  const [guess, setGuess] = useState<HazardKind | 'skip' | null>(null);
  const [centreIdx, setCentreIdx] = useState(0);
  const [cardFormat, setCardFormat] = useState<ShareCardFormat>('story');
  const [isExporting, setIsExporting] = useState(false);
  const [boundaries, setBoundaries] = useState<ProjectedBoundaries | null>(null);
  const [boundaryError, setBoundaryError] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement>(null), wheelRef = useRef(0), touchRef = useRef<{ x: number; y: number } | null>(null), scrubLockRef = useRef(false);
  const safeIdx = Math.min(idx, Math.max(0, scenes.length - 1)), active = scenes[safeIdx];
  const step = (d: number) => setIdx((p) => Math.max(0, Math.min(scenes.length - 1, p + d)));
  const skipToCard = () => { const ci = scenes.indexOf('card'); if (ci >= 0) { setPlaying(false); setIdx(ci); } };

  useEffect(() => {
    let cancel = false;
    loadRealBoundaries().then((b) => { if (!cancel) { setBoundaries(b); setBoundaryError(null); } })
      .catch((e: unknown) => { if (!cancel) setBoundaryError(e instanceof Error ? e.message : 'Map error.'); });
    const mq = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    const onMq = () => mq && setReduced(mq.matches);
    mq?.addEventListener?.('change', onMq);
    const onKey = (e: KeyboardEvent) => {
      const t = (e.target as HTMLElement | null)?.tagName;
      if (t !== 'INPUT' && t !== 'TEXTAREA' && (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowUp')) {
        e.preventDefault(); setIdx((p) => Math.max(0, Math.min(scenes.length - 1, p + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1))));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => { cancel = true; mq?.removeEventListener?.('change', onMq); window.removeEventListener('keydown', onKey); };
  }, [scenes.length]);

  useEffect(() => { setIdx(0); setGuess(null); setCentreIdx(0); scrubLockRef.current = false; }, [datasetKey]);

  useEffect(() => {
    setProgress(0);
    if (reduced) { setEntering(false); setRevealed(true); return undefined; }
    setEntering(true); setRevealed(false);
    const raf = requestAnimationFrame(() => setEntering(false)), t = setTimeout(() => setRevealed(true), 1050);
    return () => { cancelAnimationFrame(raf); clearTimeout(t); };
  }, [safeIdx, datasetKey, reduced]);

  const auto = playing && !reduced && active !== 'card' && !(active === 'hazard-guess' && guess === null);
  useEffect(() => {
    if (!auto) return undefined;
    const t0 = Date.now(), id = setInterval(() => {
      const f = Math.min(1, (Date.now() - t0) / 7500); setProgress(f);
      if (f >= 1) { clearInterval(id); setIdx((p) => Math.min(scenes.length - 1, p + 1)); }
    }, 80);
    return () => clearInterval(id);
  }, [auto, safeIdx, scenes.length]);

  useEffect(() => {
    if (active !== 'focus-shift' || reduced || scrubLockRef.current || (data.monthlyCentres?.length ?? 0) < 2) return undefined;
    const id = setInterval(() => { if (!scrubLockRef.current) setCentreIdx((p) => (p + 1) % data.monthlyCentres!.length); }, 900);
    return () => clearInterval(id);
  }, [active, data.monthlyCentres, reduced]);

  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = stageRef.current;
    if (Math.abs(e.deltaY) < 28 || Date.now() - wheelRef.current < 450 ||
      (el && ((e.deltaY > 0 && el.scrollTop + el.clientHeight < el.scrollHeight - 2) || (e.deltaY < 0 && el.scrollTop > 2)))) return;
    wheelRef.current = Date.now(); step(e.deltaY > 0 ? 1 : -1);
  };

  const onTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const s = touchRef.current, t = e.changedTouches[0]; touchRef.current = null;
    if (!s || !t) return;
    const dx = t.clientX - s.x, dy = t.clientY - s.y, d = Math.abs(dx) >= Math.abs(dy) ? dx : dy;
    if (Math.abs(d) >= 42) step(d < 0 ? 1 : -1);
  };

  const setParam = (k: 'voice' | 'data', v: string) => { const n = new URLSearchParams(params); n.set(k, v); setParams(n, { replace: true }); };

  const onExportPng = async () => {
    setIsExporting(true);
    try { await exportShareCardPng({ format: cardFormat, data, metrics, titleResult, voice }); outlet?.addToast?.(`Exported ${cardFormat} PNG card.`, 'success'); }
    catch { outlet?.addToast?.('Could not export PNG.', 'error'); }
    finally { setIsExporting(false); }
  };

  const { u: upper, l: lower } = buildScenePanels({
    scene: active, data, metrics, copy, revealed, titleResult, voice, guess, centreIdx, cardFormat, boundaries, boundaryError, isExporting,
    onRevealNow: () => setRevealed(true), onBegin: () => step(1), onSkipToCard: skipToCard,
    onGuess: setGuess, onSelectCentre: (i) => { scrubLockRef.current = true; setCentreIdx(i); }, onChangeFormat: setCardFormat, onExportPng,
  });

  return (
    <div
      ref={stageRef} className="yif-stage" data-testid="yif-stage" data-voice={voice} data-dataset={datasetKey}
      onWheel={onWheel} onTouchStart={(e) => { const t = e.touches[0]; if (t) touchRef.current = { x: t.clientX, y: t.clientY }; }} onTouchEnd={onTouchEnd}
    >
      <header className="yif-chrome-top">
        <div className="yif-progress-rail" style={{ gridTemplateColumns: `repeat(${scenes.length},minmax(0,1fr))` }} role="tablist">
          {scenes.map((id, i) => (
            <button key={id} type="button" role="tab" aria-selected={i === safeIdx} aria-label={`Scene ${i + 1}`} onClick={() => setIdx(i)} className={`yif-progress-segment ${i < safeIdx ? 'is-complete' : ''} ${i === safeIdx ? 'is-active' : ''}`}>
              <span className="yif-progress-fill" style={{ width: `${i < safeIdx ? 100 : i === safeIdx ? (auto ? Math.round(progress * 100) : 100) : 0}%` }} />
            </button>
          ))}
        </div>

        <div className="yif-topbar-row">
          <div className="yif-brand-cluster"><GfcCloudMark size={30} /><div className="yif-brand-tag"><strong>Year in Forecasting</strong><span>2026 // SHIFT</span></div></div>
          <div className="yif-controls-cluster">
            {([['voice', 'Voice', voice, [['playful', 'Playful'], ['discussion', 'Discussion']]], ['data', 'Dataset', datasetKey, [['dense', 'Dense (48)'], ['sparse', 'Sparse (3)']]]] as const).map(([k, lbl, val, opts]) => (
              <div key={k} className="yif-segmented" role="group" aria-label={lbl}>
                {opts.map(([o, t]) => <button key={o} type="button" onClick={() => setParam(k, o)} className={`yif-segmented-btn ${val === o ? 'is-active' : ''}`}>{t}</button>)}
              </div>
            ))}
            {active !== 'card' ? (
              <><button type="button" onClick={() => setPlaying((p) => !p)} className="yif-pill-btn">{playing ? 'Pause' : 'Play'}</button><button type="button" onClick={skipToCard} className="yif-pill-btn yif-pill-btn--accent" data-testid="yif-skip-to-card">Skip to my card</button></>
            ) : null}
          </div>
        </div>
      </header>

      <div className="yif-scene-viewport">
        <div className={`yif-shear-frame ${entering ? 'is-entering' : ''}`}>
          <section className="yif-plane-upper"><div className="yif-plane-upper-inner">{upper}</div></section>
          <div className="yif-shear-seam" aria-hidden="true" />
          <section className="yif-plane-lower"><div className="yif-plane-lower-inner">{lower}</div></section>
        </div>
      </div>

      <footer className="yif-chrome-bottom">
        <div className="yif-bottom-inner">
          <button type="button" onClick={() => step(-1)} disabled={safeIdx === 0} className="yif-nav-btn">Previous</button>
          <div className="yif-scene-counter"><span>Scene {safeIdx + 1} / {scenes.length}</span><span className="yif-scene-counter-hint"> · Keys, scroll, swipe</span></div>
          <button type="button" onClick={() => step(1)} disabled={safeIdx >= scenes.length - 1} className="yif-nav-btn yif-nav-btn--primary">Next</button>
        </div>
      </footer>
    </div>
  );
};
