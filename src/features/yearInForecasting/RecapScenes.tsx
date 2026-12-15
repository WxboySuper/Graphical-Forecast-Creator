/**
 * Scene upper/lower panel builder and leaf canvas components for Year in Forecasting 2026 ("SHIFT").
 */
import React, { useEffect, useRef } from 'react';
import { GfcCloudMark } from './GfcCloudMark';
import { drawTrajectoryMap, MAP_VIEWBOX_HEIGHT, MAP_VIEWBOX_WIDTH, type ProjectedBoundaries } from './geoMap';
import { MONTHS } from './fixtures';
import { ShareCardPreview } from './ShareCardView';
import type { RecapVoiceCopy } from './voiceCopy';
import type { ForecasterTitleResult, HazardKind, MonthlyFocusPoint, RecapDerivedMetrics, SceneId, ShareCardFormat, YearInForecastingData, YearRecapVoice } from './types';

const SC = 'yif-surface-card', ED = 'yif-eyebrow yif-eyebrow--dark yif-no-margin', MR = 'yif-mono-readout', RB = 'yif-row-between', NB = 'yif-nav-btn', PR = 'yif-nav-btn--primary';

const FocusCanvas: React.FC<{ boundaries: ProjectedBoundaries | null; centres: readonly MonthlyFocusPoint[]; activeIdx: number }> = ({
  boundaries, centres, activeIdx,
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current, ctx = c?.getContext('2d');
    if (!c || !ctx || !centres.length) return;
    c.width = MAP_VIEWBOX_WIDTH; c.height = MAP_VIEWBOX_HEIGHT;
    ctx.fillStyle = '#0a1420'; ctx.fillRect(0, 0, MAP_VIEWBOX_WIDTH, MAP_VIEWBOX_HEIGHT);
    drawTrajectoryMap(ctx, { x: 0, y: 0, width: MAP_VIEWBOX_WIDTH, height: MAP_VIEWBOX_HEIGHT }, boundaries, centres, activeIdx);
  }, [boundaries, centres, activeIdx]);
  return <canvas ref={ref} className="yif-map-svg" />;
};

const HAZARDS: ReadonlyArray<[HazardKind, string, string]> = [['hail', 'Hail', 'Hail contours'], ['wind', 'Wind', 'Wind corridors'], ['tornado', 'Tornado', 'Tornado contours']];
const tease = (eb: string, t: string, r: boolean, d: string, btn: string, go: () => void) => (
  <><p className="yif-eyebrow">{eb}</p><h2 className="yif-scene-title">{t}</h2>{r ? <p className="yif-lead">{d}</p> : <button type="button" onClick={go} className="yif-pill-btn yif-pill-btn--accent yif-mt-pill">{btn}</button>}</>
);
const stats = (items: Array<[React.ReactNode, React.ReactNode, string?]>, r: boolean, extra?: React.ReactNode) => (
  <div className={`yif-reveal-block yif-stack-md ${r ? 'is-revealed' : 'is-teasing'}`}>
    <div className="yif-stat-grid">{items.map(([v, l, m], i) => <div key={i} className={`${SC} ${m ? `yif-stat--${m}` : ''}`}><div className="yif-stat-value">{v}</div><div className="yif-stat-label">{l}</div></div>)}</div>
    {extra}
  </div>
);

/** Builds upper & lower panels for the active scene. */
export function buildScenePanels(p: {
  scene: SceneId; data: YearInForecastingData; metrics: RecapDerivedMetrics; copy: RecapVoiceCopy;
  revealed: boolean; titleResult: ForecasterTitleResult; voice: YearRecapVoice;
  guess: HazardKind | 'skip' | null; centreIdx: number; cardFormat: ShareCardFormat;
  boundaries: ProjectedBoundaries | null; boundaryError: string | null; isExporting: boolean;
  onRevealNow: () => void; onBegin: () => void; onSkipToCard: () => void;
  onGuess: (h: HazardKind | 'skip') => void; onSelectCentre: (i: number) => void;
  onChangeFormat: (f: ShareCardFormat) => void; onExportPng: () => void;
}): { u: React.ReactNode; l: React.ReactNode } {
  const { scene, data: d, metrics: m, copy, revealed: r, titleResult, voice } = p;
  const revCls = `yif-reveal-block ${r ? 'is-revealed' : 'is-teasing'}`;

  if (scene === 'opening') {
    return {
      u: <div className="yif-stack-md">
        <div className={RB}><GfcCloudMark size={72} sheared strokeColor="#f8fafc" /><span className="yif-mono-chip">{d.year} · {d.forecastsMade} FORECASTS</span></div>
        <div><p className="yif-eyebrow">{copy.op[0]}</p><h1 className="yif-hero-title">SHIFT</h1></div>
      </div>,
      l: <div className={`${revCls} yif-stack-lg`}>
        <p className="yif-lead yif-lead--lower">{copy.op[1]}</p>
        <div className="yif-row-wrap">
          <button type="button" className={`${NB} ${PR}`} onClick={p.onBegin}>{copy.op[2]}</button>
          <button type="button" className={NB} onClick={p.onSkipToCard}>Skip to my card</button>
        </div>
      </div>,
    };
  }

  if (scene === 'cadence') {
    const fPct = d.forecastDays > 0 ? Math.max(12, Math.min(100, Math.round((d.forecastsMade / d.forecastDays) * 100))) : 0;
    const sPct = d.forecastDays > 0 ? Math.max(8, Math.min(100, Math.round((d.longestStreakDays / d.forecastDays) * 100))) : 0;
    return {
      u: tease(copy.cad[0], copy.cad[1], r, copy.cad[3], 'Reveal', p.onRevealNow),
      l: stats([[r ? d.forecastsMade : '--', copy.cad[2], 'blue'], [r ? d.forecastDays : '--', 'Forecast days'], [r ? `${d.longestStreakDays}d` : '--', copy.cad[4], 'cyan']], r,
        <><div className="yif-cadence-ruler">
          {([['FORECAST DAYS', 100, 8, 'ink', d.forecastDays], ['FORECASTS', fPct, 6, 'blue', d.forecastsMade], ['STREAK', sPct, 4, 'cyan', `${d.longestStreakDays}d`]] as const).map(([tag, pct, minW, cls, val]) => (
            <div key={tag} className="yif-ruler-row">
              <span className="yif-ruler-tag">{tag}</span>
              <div className="yif-ruler-track"><div className={`yif-ruler-bar yif-bg-${cls}`} style={{ width: `${r ? pct : minW}%` }} /></div>
              <span className={MR}>{val}</span>
            </div>
          ))}
        </div>{m.isSmallSample ? <p className="yif-note-sm">Averages withheld below 5 forecasts.</p> : null}</>),
    };
  }

  if (scene === 'season') {
    const maxM = Math.max(1, ...d.forecastsByMonth);
    return {
      u: tease(copy.sea[0], r ? copy.sea[2] : copy.sea[1], r, copy.sea[3], 'Split calendar', p.onRevealNow),
      l: <div className={revCls}>
        <div className={SC}>
          <div className={RB}>
            <span className={ED}>Convective season (Mar-Jun)</span>
            <span className={MR}>{m.isSmallSample ? `${m.convectiveCount}/${d.forecastsMade}` : `${m.convectiveCount} (${m.convectiveSharePct}%) vs ${m.offSeasonCount}`}</span>
          </div>
          <div className="yif-month-grid" role="img" aria-label="Monthly forecasts">
            {d.forecastsByMonth.map((n, i) => {
              const c = i >= 2 && i <= 5, h = n > 0 ? Math.max(12, Math.round((n / maxM) * 100)) : 4;
              return (
                <div key={i} className="yif-month-col">
                  <span className="yif-month-count">{r ? n : '-'}</span>
                  <div className="yif-month-bar-wrap"><div className={`yif-month-bar ${c ? 'is-convective' : 'is-offseason'}`} style={{ height: r ? `${h}%` : '6%' }} /></div>
                  <span className={`yif-month-label ${c ? 'is-convective' : ''}`}>{MONTHS[i].slice(0, 3)}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>,
    };
  }

  if (scene === 'hazard-guess' && d.hazardMix && m.topHazard && m.topHazardPct !== null) {
    const mix = d.hazardMix, top = m.topHazard, pct = m.topHazardPct, done = p.guess !== null, pick = p.guess && p.guess !== 'skip' ? p.guess : null;
    return {
      u: <><p className="yif-eyebrow">{copy.haz[0]}</p><h2 className="yif-scene-title">{done ? `${top[0].toUpperCase() + top.slice(1)} led at ${pct}%` : copy.haz[1]}</h2><p className="yif-lead">{done ? (pick ? copy.hazRes(pick, top, pct) : '2026 outlook mix.') : copy.haz[2]}</p></>,
      l: <div className="yif-stack-md">
        <div className="yif-guess-grid" role="group" aria-label="Guess hazard">
          {HAZARDS.map(([k, l, h]) => (
            <button key={k} type="button" data-h={k} data-testid={`yif-guess-${k}`} onClick={() => p.onGuess(k)} className={`yif-guess-btn ${pick === k ? 'is-selected' : ''}`}>
              <div className={`${RB} yif-w-full`}>
                <span className="yif-guess-name"><span className="yif-hazard-swatch yif-h-bg" />{l}</span>
                {done && k === top ? <span className={`${MR} yif-h-fg`}>TOP</span> : null}
              </div>
              <span className="yif-note-sm yif-no-margin">{done ? `${mix[k]}%` : h}</span>
            </button>
          ))}
        </div>
        {!done ? (
          <button type="button" className={`${NB} yif-start`} onClick={() => p.onGuess('skip')}>{copy.haz[3]}</button>
        ) : (
          <div className={SC} data-testid="yif-hazard-revealed">
            <div className={`${RB} yif-mb-sm`}>
              <span className={ED}>{pick ? `CALL: ${pick.toUpperCase()}` : 'ACTUAL MIX'}</span>
              <span className={MR}>Hail {mix.hail}% · Wind {mix.wind}% · Tornado {mix.tornado}%</span>
            </div>
            <div className="yif-hazard-bar-track">{HAZARDS.map(([k]) => <div key={k} data-h={k} className="yif-hazard-bar-seg yif-h-bg" style={{ width: `${mix[k]}%` }} />)}</div>
          </div>
        )}
      </div>,
    };
  }

  if (scene === 'focus-shift' && d.monthlyCentres?.length) {
    const cs = d.monthlyCentres, idx = Math.min(cs.length - 1, Math.max(0, p.centreIdx)), a = cs[idx];
    return {
      u: <><p className="yif-eyebrow">{copy.foc[0]}</p><h2 className="yif-scene-title">{r ? copy.foc[2] : copy.foc[1]}</h2><p className="yif-lead">{copy.foc[3]}</p></>,
      l: <div className="yif-map-layout">
        <div className="yif-map-box"><FocusCanvas boundaries={p.boundaries} centres={cs} activeIdx={idx} />{p.boundaryError ? <div className="yif-err">{p.boundaryError}</div> : null}</div>
        <div className="yif-stack-sm">
          <div className={SC}>
            <div className={ED}>{MONTHS[a.monthIndex]} CENTRE</div>
            <div className="yif-mono-xl" data-testid="yif-active-coords">{a.lat.toFixed(1)}N, {Math.abs(a.lon).toFixed(1)}W</div>
            <div className="yif-delta-grid">
              {([['VS JAN LAT', Number((a.lat - cs[0].lat).toFixed(1)), ''], ['VS JAN LON', Number((a.lon - cs[0].lon).toFixed(1)), ' yif-delta-box--cyan']] as const).map(([lbl, v, cls]) => (
                <div key={lbl} className={`yif-delta-box${cls}`}><div className="yif-delta-label">{lbl}</div><strong>{v >= 0 ? `+${v}` : v} deg</strong></div>
              ))}
            </div>
            <p className="yif-note-sm">Span: {m.latSpanDeg?.toFixed(1)} N-S, {m.lonSpanDeg?.toFixed(1)} E-W.</p>
          </div>
          <div className={SC}>
            <label htmlFor="yif-month-slider" className="yif-mono-lbl">{copy.foc[4]}</label>
            <input id="yif-month-slider" type="range" min={0} max={cs.length - 1} value={idx} onChange={(e) => p.onSelectCentre(+e.target.value)} className="yif-slider" />
            <div className="yif-month-scrubber">{cs.map((pt, i) => <button key={pt.monthIndex} type="button" onClick={() => p.onSelectCentre(i)} className={`yif-scrub-pill ${i === idx ? 'is-active' : ''}`}>{MONTHS[pt.monthIndex][0]}</button>)}</div>
            <p className="yif-note-xs">Coarse centres only; no place names.</p>
          </div>
        </div>
      </div>,
    };
  }

  if (scene === 'verification' && d.gradedCount > 0 && d.bestGradedDay) {
    const b = d.bestGradedDay;
    return {
      u: tease(copy.ver[0], r ? copy.ver[2] : copy.ver[1], r, 'Missing grades never count as zero.', 'Open log', p.onRevealNow),
      l: stats([[r ? d.gradedCount : '--', `${copy.ver[3]}${m.gradedSharePct !== null ? ` (${m.gradedSharePct}%)` : ''}`, 'blue'], [r ? m.ungradedCount : '--', copy.ver[4], 'muted'], [r ? b.letterGrade : '--', <>{copy.ver[5]}: <strong>{b.monthLabel} {b.day}</strong> ({b.hazard})</>, 'hail']], r),
    };
  }

  return {
    u: <><p className="yif-eyebrow">{copy.crd[0]}</p><h2 className="yif-scene-title">{titleResult.title}</h2><p className="yif-lead">{voice === 'discussion' ? titleResult.rationaleDiscussion : titleResult.rationalePlayful}</p></>,
    l: <div className="yif-card-studio">
      <div className="yif-stack-md">
        <div className={SC}>
          <div className={`${ED} yif-mb-sm`}>SHARE CARD</div>
          <div className="yif-row-wrap yif-mb-md">
            {([['story', 'Story 1080x1920'], ['post', 'Post 1080x1350']] as const).map(([fmt, lbl]) => (
              <button key={fmt} type="button" onClick={() => p.onChangeFormat(fmt)} className={`${NB} ${p.cardFormat === fmt ? PR : ''}`}>{lbl}</button>
            ))}
          </div>
          <button type="button" data-testid="yif-export-png-btn" onClick={p.onExportPng} disabled={p.isExporting} className={`${NB} ${PR} yif-btn-full`}>
            {p.isExporting ? 'Rendering...' : copy.crd[2]}
          </button>
        </div>
        <details className={SC}>
          <summary className="yif-rule-toggle"><span>{copy.crd[1]}</span><span className={MR}>Rule</span></summary>
          <p className="yif-note-sm">Basis: {titleResult.basisFact}</p>
          <p className="yif-note-sm yif-mono-code">Rule: {titleResult.ruleId}. Volume, cadence, shift, or hazard share only.</p>
        </details>
      </div>
      <div className={`yif-card-preview-frame ${p.cardFormat === 'post' ? 'yif-card-preview-frame--post' : ''}`}>
        <ShareCardPreview format={p.cardFormat} data={d} metrics={m} titleResult={titleResult} voice={voice} boundaries={p.boundaries} />
      </div>
    </div>,
  };
}
