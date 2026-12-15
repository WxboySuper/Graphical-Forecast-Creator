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
import type { HazardKind, SceneId, ShareCardFormat, YearRecapDatasetKey, YearRecapVoice } from './types';
import { buildVoiceCopy } from './voiceCopy';
import './YearInForecasting.css';

interface ToastContext {
  addToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const VOICE_OPTS: ReadonlyArray<[YearRecapVoice, string]> = [['playful', 'Playful'], ['discussion', 'Discussion']];
const DATA_OPTS: ReadonlyArray<[YearRecapDatasetKey, string]> = [['dense', 'Dense (48)'], ['sparse', 'Sparse (3)']];

const getMq = (): MediaQueryList | null =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

function readKeyDirection(ev: KeyboardEvent): number {
  if (/INPUT|TEXTAREA|SELECT/.test((ev.target as HTMLElement | null)?.tagName ?? '')) return 0;
  if (/^Arrow(Right|Down)$/.test(ev.key)) return 1;
  return /^Arrow(Left|Up)$/.test(ev.key) ? -1 : 0;
}

function getWheelDirection(ev: React.WheelEvent, st: HTMLDivElement | null, lastWheelMs: number): number {
  if (Math.abs(ev.deltaY) < 28 || Date.now() - lastWheelMs < 450) return 0;
  const down = ev.deltaY > 0;
  if (st && (down ? st.scrollTop + st.clientHeight < st.scrollHeight - 2 : st.scrollTop > 2)) return 0;
  return down ? 1 : -1;
}

function getSwipeDirection(startPt: [number, number] | null, endPt: React.Touch | undefined): number {
  if (!startPt || !endPt) return 0;
  const dx = endPt.clientX - startPt[0];
  const dy = endPt.clientY - startPt[1];
  const delta = Math.abs(dx) >= Math.abs(dy) ? dx : dy;
  if (Math.abs(delta) < 42) return 0;
  return delta < 0 ? 1 : -1;
}

function tabClass(si: number, idx: number, auto: boolean): string {
  if (si < idx) return 'ps.is-d';
  if (si !== idx) return 'ps';
  return auto ? 'ps.is-a.is-p' : 'ps.is-a';
}

interface EnvSubscriptionOpts {
  setBounds: React.Dispatch<React.SetStateAction<[ProjectedBoundaries | null, string | null]>>;
  setReduced: React.Dispatch<React.SetStateAction<boolean>>;
  moveBy: (delta: number) => void;
}

function subscribeBoundaries(setBounds: EnvSubscriptionOpts['setBounds']): () => void {
  let dead = false;
  loadRealBoundaries()
    .then((b) => { if (!dead) setBounds([b, null]); })
    .catch((err: unknown) => { if (!dead) setBounds([null, err instanceof Error ? err.message : 'Map error.']); });
  return () => { dead = true; };
}

function subscribeReducedMotion(setReduced: EnvSubscriptionOpts['setReduced']): () => void {
  const mq = getMq();
  if (!mq) return () => undefined;
  const onMq = () => setReduced(mq.matches);
  mq.addEventListener?.('change', onMq);
  return () => mq.removeEventListener?.('change', onMq);
}

function subscribeKeyNav(moveBy: (delta: number) => void): () => void {
  const onKey = (ev: KeyboardEvent) => {
    const d = readKeyDirection(ev);
    if (!d) return;
    ev.preventDefault();
    moveBy(d);
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

function subscribeEnvironment({ setBounds, setReduced, moveBy }: EnvSubscriptionOpts): () => void {
  const stopBounds = subscribeBoundaries(setBounds);
  const stopMotion = subscribeReducedMotion(setReduced);
  const stopKeys = subscribeKeyNav(moveBy);
  return () => { stopBounds(); stopMotion(); stopKeys(); };
}

async function runShareExport(
  params: Parameters<typeof exportShareCardPng>[0],
  outlet: ToastContext | null,
  setBusy: React.Dispatch<React.SetStateAction<boolean>>,
): Promise<void> {
  setBusy(true);
  try {
    await exportShareCardPng(params);
    outlet?.addToast?.(`Exported ${params.format} PNG.`, 'success');
  } catch {
    outlet?.addToast?.('Export failed.', 'error');
  } finally {
    setBusy(false);
  }
}

interface FocusLoopOpts {
  isFocus: boolean;
  reduced: boolean;
  cnt: number;
  lockRef: React.RefObject<boolean>;
  setCentre: React.Dispatch<React.SetStateAction<number>>;
}

function canAdvanceFocus({ isFocus, reduced, cnt, lockRef }: FocusLoopOpts): boolean {
  if (!isFocus || reduced) return false;
  return !lockRef.current && cnt >= 2;
}

function useRecapTimers(opts: {
  idx: number;
  datasetKey: YearRecapDatasetKey;
  reduced: boolean;
  auto: boolean;
  last: number;
  setRev: React.Dispatch<React.SetStateAction<boolean>>;
  setStep: React.Dispatch<React.SetStateAction<number>>;
}): void {
  const { idx, datasetKey, reduced, auto, last, setRev, setStep } = opts;
  useEffect(() => {
    setRev(reduced);
    const t1 = reduced ? undefined : setTimeout(() => setRev(true), 900);
    const t2 = auto ? setTimeout(() => setStep((p) => Math.min(last, p + 1)), 7500) : undefined;
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [idx, datasetKey, reduced, auto, last, setRev, setStep]);
}

function useFocusCentreLoop(opts: FocusLoopOpts): void {
  const active = canAdvanceFocus(opts);
  const { cnt, lockRef, setCentre } = opts;
  useEffect(() => {
    if (!active) return undefined;
    const id = setInterval(() => { if (!lockRef.current) setCentre((p) => (p + 1) % cnt); }, 900);
    return () => clearInterval(id);
  }, [active, cnt, lockRef, setCentre]);
}

function readParam<T extends string>(params: URLSearchParams, key: string, target: T, fallback: T): T {
  return params.get(key) === target ? target : fallback;
}

function shouldAutoAdvance(play: boolean, reduced: boolean, cur: SceneId, guess: HazardKind | 'skip' | null): boolean {
  if (!play || reduced || cur === 'card') return false;
  return cur !== 'hazard-guess' || guess !== null;
}

const StageHeader: React.FC<{
  scenes: readonly SceneId[];
  idx: number;
  auto: boolean;
  cur: SceneId;
  voice: YearRecapVoice;
  datasetKey: YearRecapDatasetKey;
  play: boolean;
  onSelectStep: (si: number) => void;
  onSetParam: (key: string, val: string) => void;
  onTogglePlay: () => void;
  onSkip: () => void;
}> = ({ scenes, idx, auto, cur, voice, datasetKey, play, onSelectStep, onSetParam, onTogglePlay, onSkip }) =>
  e(
    'header.ct',
    e(
      '.pr',
      { style: { gridTemplateColumns: `repeat(${scenes.length}, minmax(0, 1fr))` }, role: 'tablist' },
      ...scenes.map((id, si) =>
        btn(tabClass(si, idx, auto), e('span.pf'), () => onSelectStep(si), { key: id, role: 'tab', 'aria-selected': si === idx, 'aria-label': `Scene ${si + 1}` }),
      ),
    ),
    e(
      '.tr',
      e('.bc', e(GfcCloudMark, { tone: 'dark', compact: true }), e('.bt', e('strong', 'Year in Forecasting'), e('span', '2026 · SHIFT'))),
      e(
        '.cc',
        ...([['voice', 'Voice', voice, VOICE_OPTS], ['data', 'Dataset', datasetKey, DATA_OPTS]] as const).map(([key, lbl, act, opts]) =>
          e('.seg', { key, role: 'group', 'aria-label': lbl }, ...opts.map(([ov, ol]) => btn(`sb.${act === ov ? 'is-a' : ''}`, ol, () => onSetParam(key, ov), { key: ov }))),
        ),
        cur !== 'card' ? e('.ap', btn('pb', play ? 'Pause' : 'Play', onTogglePlay), btn('pb.pba', 'Skip to my card', onSkip, { 'data-testid': 'yif-skip-to-card' })) : null,
      ),
    ),
  );

/** Renders the complete Year in Forecasting 2026 Wrapped-style experience. */
export const YearInForecastingExperience: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const outlet = useOutletContext<ToastContext | null>();
  const voice = readParam(params, 'voice', 'discussion', 'playful');
  const datasetKey = readParam(params, 'data', 'sparse', 'dense');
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
  const auto = shouldAutoAdvance(play, reduced, cur, guess);

  const move = (d: number) => setStep((p) => Math.max(0, Math.min(last, p + d)));
  const skip = () => { const c = scenes.indexOf('card'); if (c >= 0) { setPlay(false); setStep(c); } };

  useEffect(
    () => subscribeEnvironment({ setBounds: setBoundsState, setReduced, moveBy: (d) => setStep((p) => Math.max(0, Math.min(last, p + d))) }),
    [last],
  );
  useEffect(() => { lockRef.current = false; setStep(0); setGuess(null); setCentre(0); }, [datasetKey]);
  useRecapTimers({ idx, datasetKey, reduced, auto, last, setRev, setStep });
  useFocusCentreLoop({ isFocus: cur === 'focus-shift', reduced, cnt: data.monthlyCentres?.length ?? 0, lockRef, setCentre });

  const setParam = (key: string, val: string) => { const n = new URLSearchParams(params); n.set(key, val); setParams(n, { replace: true }); };

  return e(
    '.stage',
    {
      ref: stageRef,
      'data-testid': 'yif-stage',
      'data-voice': voice,
      'data-dataset': datasetKey,
      onWheel: (ev: React.WheelEvent) => {
        const d = getWheelDirection(ev, stageRef.current, wheelRef.current);
        if (d) { wheelRef.current = Date.now(); move(d); }
      },
      onTouchStart: (ev: React.TouchEvent<HTMLDivElement>) => {
        const pt = ev.touches[0];
        touchRef.current = pt ? [pt.clientX, pt.clientY] : null;
      },
      onTouchEnd: (ev: React.TouchEvent<HTMLDivElement>) => {
        const d = getSwipeDirection(touchRef.current, ev.changedTouches[0]);
        touchRef.current = null;
        if (d) move(d);
      },
    },
    e(StageHeader, {
      scenes, idx, auto, cur, voice, datasetKey, play,
      onSelectStep: setStep, onSetParam: setParam, onTogglePlay: () => setPlay((p) => !p), onSkip: skip,
    }),
    e(
      'main.vp',
      { key: cur },
      renderActiveScene(
        [cur, data, met, copy, titleRes, voice],
        [rev, guess, centre, fmt, boundsState[0], boundsState[1], busy],
        [() => setRev(true), () => move(1), skip, setGuess, (mIdx) => { lockRef.current = true; setCentre(mIdx); }, setFmt, () => runShareExport({ format: fmt, data, metrics: met, titleResult: titleRes, voice }, outlet, setBusy)],
      ),
    ),
    e('footer.cb', e('.bi', btn('nb', 'Previous', () => move(-1), { disabled: idx === 0 }), e('.cnt', e('span', `Scene ${idx + 1} / ${scenes.length}`), e('span.sch', ' · Keys, swipe')), btn('nb.nbp', 'Next', () => move(1), { disabled: idx >= last }))),
  );
};
