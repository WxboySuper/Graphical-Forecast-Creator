/**
 * Main orchestrator for Year in Forecasting 2026 ("SHIFT").
 */
import React, { useEffect, useRef, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router';
import { getYearInForecastingFixture } from './fixtures';
import { loadRealBoundaries, type ProjectedBoundaries } from './geoMap';
import { GfcCloudMark } from './GfcCloudMark';
import { btn, e, renderActiveScene } from './RecapScenes';
import { exportShareCardPng } from './ShareCardRenderer';
import { buildRecapMetrics, deriveForecasterTitle, selectVisibleScenes } from './titleRules';
import type { HazardKind, ShareCardFormat, YearRecapDatasetKey, YearRecapVoice } from './types';
import { buildVoiceCopy } from './voiceCopy';
import './YearInForecasting.css';

interface ToastContext {
  addToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const VOICE_OPTS: ReadonlyArray<[YearRecapVoice, string]> = [['playful', 'Playful'], ['discussion', 'Discussion']];
const DATA_OPTS: ReadonlyArray<[YearRecapDatasetKey, string]> = [['dense', 'Dense (48)'], ['sparse', 'Sparse (3)']];

const getMq = (): MediaQueryList | null =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

/** Renders the complete Year in Forecasting 2026 Wrapped-style experience. */
export const YearInForecastingExperience: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const outlet = useOutletContext<ToastContext | null>();
  const voice: YearRecapVoice = params.get('voice') === 'discussion' ? 'discussion' : 'playful';
  const datasetKey: YearRecapDatasetKey = params.get('data') === 'sparse' ? 'sparse' : 'dense';
  const initReduced = Boolean(getMq()?.matches);

  const [reduced, setReduced] = useState(initReduced);
  const [step, setStep] = useState(0);
  const [play, setPlay] = useState(!initReduced);
  const [rev, setRev] = useState(initReduced);
  const [guess, setGuess] = useState<HazardKind | 'skip' | null>(null);
  const [centre, setCentre] = useState(0);
  const [fmt, setFmt] = useState<ShareCardFormat>('story');
  const [busy, setBusy] = useState(false);
  const [boundsState, setBoundsState] = useState<[ProjectedBoundaries | null, string | null]>([null, null]);

  const stageRef = useRef<HTMLDivElement>(null);
  const wheelRef = useRef(0);
  const touchRef = useRef<[number, number] | null>(null);
  const lockRef = useRef(false);

  const data = getYearInForecastingFixture(datasetKey);
  const met = buildRecapMetrics(data);
  const titleRes = deriveForecasterTitle(data, met);
  const scenes = selectVisibleScenes(data);
  const copy = buildVoiceCopy(voice, data, met);
  const idx = Math.min(step, scenes.length - 1);
  const cur = scenes[idx];
  const last = scenes.length - 1;
  const auto = play && !reduced && cur !== 'card' && !(cur === 'hazard-guess' && guess === null);

  const clamp = (val: number) => Math.max(0, Math.min(last, val));
  const move = (d: number) => setStep((p) => clamp(p + d));
  const skip = () => { const c = scenes.indexOf('card'); if (c >= 0) { setPlay(false); setStep(c); } };

  useEffect(() => {
    let dead = false;
    loadRealBoundaries().then((b) => { if (!dead) setBoundsState([b, null]); }).catch((err: unknown) => { if (!dead) setBoundsState([null, err instanceof Error ? err.message : 'Map error.']); });
    const mq = getMq();
    const onMq = () => { if (mq) setReduced(mq.matches); };
    const onKey = (ev: KeyboardEvent) => {
      if (/INPUT|TEXTAREA|SELECT/.test((ev.target as HTMLElement | null)?.tagName ?? '')) return;
      const d = /^Arrow(Right|Down)$/.test(ev.key) ? 1 : /^Arrow(Left|Up)$/.test(ev.key) ? -1 : 0;
      if (d) { ev.preventDefault(); setStep((p) => Math.max(0, Math.min(last, p + d))); }
    };
    mq?.addEventListener?.('change', onMq); window.addEventListener('keydown', onKey);
    return () => { dead = true; mq?.removeEventListener?.('change', onMq); window.removeEventListener('keydown', onKey); };
  }, [last]);

  useEffect(() => { lockRef.current = false; setStep(0); setGuess(null); setCentre(0); }, [datasetKey]);

  useEffect(() => {
    setRev(reduced);
    const t1 = reduced ? undefined : setTimeout(() => setRev(true), 900);
    const t2 = auto ? setTimeout(() => setStep((p) => Math.min(last, p + 1)), 7500) : undefined;
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [idx, datasetKey, reduced, auto, last]);

  useEffect(() => {
    const cnt = data.monthlyCentres?.length ?? 0;
    if (cur !== 'focus-shift' || reduced || lockRef.current || cnt < 2) return undefined;
    const id = setInterval(() => { if (!lockRef.current) setCentre((p) => (p + 1) % cnt); }, 900);
    return () => clearInterval(id);
  }, [cur, data.monthlyCentres, reduced]);

  const onTouch = (ev: React.TouchEvent<HTMLDivElement>, end: boolean) => {
    const pt = (end ? ev.changedTouches : ev.touches)[0];
    if (!end) { touchRef.current = pt ? [pt.clientX, pt.clientY] : null; return; }
    const st = touchRef.current; touchRef.current = null;
    if (!st || !pt) return;
    const d = Math.abs(pt.clientX - st[0]) >= Math.abs(pt.clientY - st[1]) ? pt.clientX - st[0] : pt.clientY - st[1];
    if (Math.abs(d) >= 42) move(d < 0 ? 1 : -1);
  };

  const setParam = (key: string, val: string) => { const n = new URLSearchParams(params); n.set(key, val); setParams(n, { replace: true }); };

  return e(
    '.stage',
    {
      ref: stageRef,
      'data-testid': 'yif-stage',
      'data-voice': voice,
      'data-dataset': datasetKey,
      onWheel: (ev: React.WheelEvent) => {
        const st = stageRef.current;
        if (Math.abs(ev.deltaY) < 28 || Date.now() - wheelRef.current < 450) return;
        if (st && (ev.deltaY > 0 ? st.scrollTop + st.clientHeight < st.scrollHeight - 2 : st.scrollTop > 2)) return;
        wheelRef.current = Date.now(); move(ev.deltaY > 0 ? 1 : -1);
      },
      onTouchStart: (ev: React.TouchEvent<HTMLDivElement>) => onTouch(ev, false),
      onTouchEnd: (ev: React.TouchEvent<HTMLDivElement>) => onTouch(ev, true),
    },
    e(
      'header.ct',
      e(
        '.pr',
        { style: { gridTemplateColumns: `repeat(${scenes.length}, minmax(0, 1fr))` }, role: 'tablist' },
        ...scenes.map((id, si) =>
          btn(`ps.${si < idx ? 'is-d.' : ''}${si === idx ? (auto ? 'is-a.is-p' : 'is-a') : ''}`, e('span.pf'), () => setStep(si), { key: id, role: 'tab', 'aria-selected': si === idx, 'aria-label': `Scene ${si + 1}` }),
        ),
      ),
      e(
        '.tr',
        e('.bc', e(GfcCloudMark, { tone: 'dark', compact: true }), e('.bt', e('strong', 'Year in Forecasting'), e('span', '2026 · SHIFT'))),
        e(
          '.cc',
          ...([['voice', 'Voice', voice, VOICE_OPTS], ['data', 'Dataset', datasetKey, DATA_OPTS]] as const).map(([key, lbl, act, opts]) =>
            e('.seg', { key, role: 'group', 'aria-label': lbl }, ...opts.map(([ov, ol]) => btn(`sb.${act === ov ? 'is-a' : ''}`, ol, () => setParam(key, ov), { key: ov }))),
          ),
          cur !== 'card' ? e('.ap', btn('pb', play ? 'Pause' : 'Play', () => setPlay((p) => !p)), btn('pb.pba', 'Skip to my card', skip, { 'data-testid': 'yif-skip-to-card' })) : null,
        ),
      ),
    ),
    e(
      'main.vp',
      { key: cur },
      renderActiveScene(
        [cur, data, met, copy, titleRes, voice],
        [rev, guess, centre, fmt, boundsState[0], boundsState[1], busy],
        [() => setRev(true), () => move(1), skip, setGuess, (mIdx) => { lockRef.current = true; setCentre(mIdx); }, setFmt, async () => {
          setBusy(true);
          try { await exportShareCardPng({ format: fmt, data, metrics: met, titleResult: titleRes, voice }); outlet?.addToast?.(`Exported ${fmt} PNG.`, 'success'); }
          catch { outlet?.addToast?.('Export failed.', 'error'); }
          finally { setBusy(false); }
        }],
      ),
    ),
    e('footer.cb', e('.bi', btn('nb', 'Previous', () => move(-1), { disabled: idx === 0 }), e('.cnt', e('span', `Scene ${idx + 1} / ${scenes.length}`), e('span.sch', ' · Keys, swipe')), btn('nb.nbp', 'Next', () => move(1), { disabled: idx >= last }))),
  );
};
