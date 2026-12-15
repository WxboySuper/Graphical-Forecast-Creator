/**
 * Editorial scene views for Year in Forecasting 2026 ("SHIFT").
 */
import React, { useEffect, useRef } from 'react';
import { MONTHS } from './fixtures';
import { drawTrajectoryMap, MAP_VIEWBOX_HEIGHT, MAP_VIEWBOX_WIDTH, type ProjectedBoundaries } from './geoMap';
import { GfcCloudMark } from './GfcCloudMark';
import { ShareCardPreview } from './ShareCardView';
import { ShiftWordmark } from './ShiftWordmark';
import { formatDegreesPlain } from './titleRules';
import type {
  ForecasterTitleResult,
  HazardKind,
  MonthlyFocusPoint,
  RecapDerivedMetrics,
  SceneId,
  ShareCardFormat,
  YearInForecastingData,
  YearRecapVoice,
} from './types';
import type { RecapVoiceCopy } from './voiceCopy';

export type SceneModelTuple = [
  SceneId,
  YearInForecastingData,
  RecapDerivedMetrics,
  RecapVoiceCopy,
  ForecasterTitleResult,
  YearRecapVoice,
];

export type SceneStateTuple = [
  boolean,
  HazardKind | 'skip' | null,
  number,
  ShareCardFormat,
  ProjectedBoundaries | null,
  string | null,
  boolean,
];

export type SceneActionsTuple = [
  () => void,
  () => void,
  () => void,
  (choice: HazardKind | 'skip') => void,
  (monthIndex: number) => void,
  (format: ShareCardFormat) => void,
  () => void,
];

const HAZARD_ITEMS: ReadonlyArray<[HazardKind, string, string]> = [
  ['hail', 'Hail', 'Hail contours'],
  ['wind', 'Wind', 'Wind corridors'],
  ['tornado', 'Tornado', 'Tornado contours'],
];

/** Renders the bright high-contrast Albers trajectory map canvas. */
const FocusAtlasCanvas: React.FC<{
  boundaries: ProjectedBoundaries | null;
  centres: readonly MonthlyFocusPoint[];
  activeIdx: number;
}> = ({ boundaries, centres, activeIdx }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context || centres.length === 0) return;
    canvas.width = MAP_VIEWBOX_WIDTH;
    canvas.height = MAP_VIEWBOX_HEIGHT;
    drawTrajectoryMap(context, { x: 0, y: 0, width: MAP_VIEWBOX_WIDTH, height: MAP_VIEWBOX_HEIGHT }, boundaries, centres, activeIdx);
  }, [boundaries, centres, activeIdx]);

  return <canvas ref={canvasRef} className="yif-ac" aria-label="CONUS focus map" />;
};

/** Formats a coordinate pair into plain readable hemisphere text. */
function formatPlainCoords(point: MonthlyFocusPoint): string {
  return `${Math.abs(point.lat).toFixed(1)}°${point.lat >= 0 ? 'N' : 'S'}, ${Math.abs(point.lon).toFixed(1)}°${point.lon <= 0 ? 'W' : 'E'}`;
}

/** Describes how a selected month shifted relative to January in plain words. */
function describeShiftFromJan(current: MonthlyFocusPoint, january: MonthlyFocusPoint): string {
  if (current.monthIndex === january.monthIndex) return 'Starting anchor';
  const latD = Number((current.lat - january.lat).toFixed(1));
  const lonD = Number((current.lon - january.lon).toFixed(1));
  const latS = Math.abs(latD) < 0.2 ? 'same lat' : `${formatDegreesPlain(Math.abs(latD))} ${latD > 0 ? 'north' : 'south'} of Jan`;
  const lonS = Math.abs(lonD) < 0.2 ? 'same lon' : `${formatDegreesPlain(Math.abs(lonD))} ${lonD < 0 ? 'west' : 'east'}`;
  return `${latS} · ${lonS}`;
}

type HeadingSpec = [string, string, string, string?, boolean?];

/** Renders a styled container div for concise chapter markup. */
const box = (className: string, children?: React.ReactNode): React.ReactElement => (
  <div className={className}>{children}</div>
);

/** Renders a chapter eyebrow, title, and optional subtitle from a tuple spec. */
function renderHeading([kicker, tone, title, subtitle, light]: HeadingSpec): React.ReactElement {
  return (
    <div>
      <p className={`yif-k yif-k-${tone}`}>{kicker}</p>
      <h2 className={light ? 'yif-h2 yif-h2-l' : 'yif-h2'}>{title}</h2>
      {subtitle ? <p className={light ? 'yif-sub yif-sub-l' : 'yif-sub'}>{subtitle}</p> : null}
    </div>
  );
}

/** Wraps one chapter palette, inner shell, and optional chapter heading. */
function renderChapter(
  kind: 'opening' | 'cadence' | 'season' | 'hazard' | 'focus' | 'verification' | 'card',
  heading: HeadingSpec | null,
  body: React.ReactNode,
  extra?: React.ReactNode,
): React.ReactElement {
  return box(
    `yif-ch yif-c-${kind}`,
    <>
      {extra}
      {box(`yif-in yif-s-${kind}`, <>{heading ? renderHeading(heading) : null}{body}</>)}
    </>,
  );
}

/** Renders the active editorial scene for Year in Forecasting 2026. */
export function renderActiveScene(
  model: SceneModelTuple,
  state: SceneStateTuple,
  actions: SceneActionsTuple,
): React.ReactElement | null {
  const [scene, data, metrics, copy, titleResult, voice] = model;
  const [revealed, guess, centreIdx, cardFormat, boundaries, boundaryError, isExporting] = state;
  const [onRevealNow, onBegin, onSkipToCard, onGuess, onSelectCentre, onChangeFormat, onExportPng] = actions;

  if (scene === 'opening') {
    return renderChapter(
      'opening',
      null,
      <>
        {box(
          'yif-ot',
          <>
            {box('yif-ob', <><GfcCloudMark tone="paper" /><span>Graphical Forecast Creator</span></>)}
            <span className="yif-rc">{data.year} · {data.forecastsMade} FORECASTS</span>
          </>,
        )}
        {box(
          'yif-oc',
          <>
            <p className="yif-k yif-k-teal">{copy.opening[0]}</p>
            <ShiftWordmark label="SHIFT 2026" />
            <p className="yif-ol">{copy.opening[1]}</p>
          </>,
        )}
        {box(
          'yif-oa',
          <>
            <button type="button" className="yif-b yif-b-ink" onClick={onBegin}>{copy.opening[2]}</button>
            <button type="button" className="yif-b yif-b-ghost-paper" onClick={onSkipToCard}>Skip to my card</button>
          </>,
        )}
      </>,
      <div className="yif-ow" aria-hidden="true" />,
    );
  }

  if (scene === 'cadence') {
    const revCls = revealed ? 'is-revealed' : 'is-teasing';
    return renderChapter(
      'cadence',
      null,
      <>
        {box(
          'yif-chd',
          <>
            {renderHeading([copy.cadence[0], 'mint', copy.cadence[1], revealed ? copy.cadence[3] : undefined, true])}
            {!revealed ? <button type="button" onClick={onRevealNow} className="yif-b yif-b-mint">Reveal</button> : null}
          </>,
        )}
        {box(
          `yif-mg ${revCls}`,
          <>
            {box('yif-mo yif-mo-l', <><span className="yif-mn">{revealed ? data.forecastsMade : '--'}</span><span className="yif-ml">{copy.cadence[2]}</span></>)}
            <div className="yif-fd" aria-hidden="true" />
            {box('yif-mo yif-mo-r', <><span className="yif-mn yif-mn-m">{revealed ? data.forecastDays : '--'}</span><span className="yif-ml">Forecast days</span></>)}
          </>,
        )}
        {box(
          `yif-st ${revCls}`,
          <>
            <span>{copy.cadence[4]}</span>
            <strong>{revealed ? `${data.longestStreakDays} days` : '--'}</strong>
            {metrics.isSmallSample ? <em>Averages withheld below 5</em> : null}
          </>,
        )}
      </>,
    );
  }

  if (scene === 'season') {
    const maxCount = Math.max(1, ...data.forecastsByMonth);
    const calloutVal = metrics.isSmallSample ? `${metrics.convectiveCount} of ${data.forecastsMade}` : `${metrics.convectiveCount} of ${data.forecastsMade} (${metrics.convectiveSharePct}%)`;
    return renderChapter(
      'season',
      null,
      <>
        {box(
          'yif-shd',
          <>
            {renderHeading([copy.season[0], 'teal', revealed ? copy.season[2] : copy.season[1], revealed ? copy.season[3] : 'Mar-Jun vs rest of year.'])}
            {box(
              'yif-sc',
              <>
                <span className="yif-sc-l">Mar-Jun window</span>
                <strong className="yif-sc-v">{calloutVal}</strong>
                {!revealed ? <button type="button" onClick={onRevealNow} className="yif-b yif-b-teal">Reveal</button> : null}
              </>,
            )}
          </>,
        )}
        <div className={`yif-hg ${revealed ? 'is-revealed' : 'is-teasing'}`} role="img" aria-label="Monthly forecasts">
          {data.forecastsByMonth.map((count, monthIdx) => {
            const isConv = monthIdx >= 2 && monthIdx <= 5;
            const barH = count > 0 ? Math.max(14, Math.round((count / maxCount) * 100)) : 4;
            return (
              <div key={MONTHS[monthIdx]} className="yif-hco">
                <span className={`yif-hc ${count > 0 && monthIdx === metrics.peakMonthIndex ? 'is-peak' : ''}`}>{revealed ? count : '-'}</span>
                <div className="yif-ht"><div className={`yif-hb ${isConv ? 'is-convective' : 'is-offseason'}`} style={{ height: revealed ? `${barH}%` : '6%' }} /></div>
                <span className={`yif-hl ${isConv ? 'is-convective' : ''}`}>{MONTHS[monthIdx].slice(0, 3)}</span>
              </div>
            );
          })}
        </div>
      </>,
    );
  }

  if (scene === 'hazard-guess' && data.hazardMix && metrics.topHazard && metrics.topHazardPct !== null) {
    const mix = data.hazardMix;
    const top = metrics.topHazard;
    const topPct = metrics.topHazardPct;
    const isDone = guess !== null;
    const picked = guess && guess !== 'skip' ? guess : null;
    const sub = isDone ? (picked ? copy.hazardResult(picked, top, topPct) : '2026 actual hazard share.') : copy.hazard[2];
    return renderChapter(
      'hazard',
      [copy.hazard[0], 'lavender', isDone ? `${top[0].toUpperCase() + top.slice(1)} led at ${topPct}%` : copy.hazard[1], sub, true],
      <>
        <div className="yif-hss" role="group" aria-label="Guess hazard">
          {HAZARD_ITEMS.map(([kind, label, hint]) => (
            <button key={kind} type="button" data-hazard={kind} data-testid={`yif-guess-${kind}`} onClick={() => onGuess(kind)} className={`yif-hs ${picked === kind ? 'is-selected' : ''} ${isDone && kind === top ? 'is-winner' : ''}`}>
              <span className="yif-hs-m"><span className="yif-hd" data-hazard={kind} /><strong>{label}</strong></span>
              <span className="yif-hs-t">{isDone ? `${mix[kind]}%` : hint}</span>
            </button>
          ))}
        </div>
        {!isDone ? (
          <button type="button" className="yif-b yif-b-ghost-dark" onClick={() => onGuess('skip')}>{copy.hazard[3]}</button>
        ) : (
          <div className="yif-hr" data-testid="yif-hazard-revealed">
            {box('yif-hr-m', <><span>{picked ? `CALL: ${picked.toUpperCase()}` : 'ACTUAL'}</span><span>Hail {mix.hail}% · Wind {mix.wind}% · Tornado {mix.tornado}%</span></>)}
            {box('yif-hrib', HAZARD_ITEMS.map(([kind]) => <div key={kind} data-hazard={kind} className="yif-hsg" style={{ width: `${mix[kind]}%` }} />))}
          </div>
        )}
      </>,
    );
  }

  if (scene === 'focus-shift' && data.monthlyCentres && data.monthlyCentres.length > 0) {
    const centres = data.monthlyCentres;
    const activeIdx = Math.min(centres.length - 1, Math.max(0, centreIdx));
    const activePt = centres[activeIdx];
    return renderChapter(
      'focus',
      [copy.focus[0], 'violet', revealed ? copy.focus[2] : copy.focus[1], copy.focus[3]],
      <>
        {box(
          'yif-fg',
          <>
            {box('yif-af', <><FocusAtlasCanvas boundaries={boundaries} centres={centres} activeIdx={activeIdx} />{boundaryError ? box('yif-ae', boundaryError) : null}</>)}
            {box(
              'yif-frl',
              <>
                {box(
                  'yif-fr',
                  <>
                    <span className="yif-k yif-k-teal">{MONTHS[activePt.monthIndex]} focus</span>
                    <div className="yif-fco" data-testid="yif-active-coords">{formatPlainCoords(activePt)}</div>
                    <p className="yif-fde">{describeShiftFromJan(activePt, centres[0])}</p>
                  </>,
                )}
                {box(
                  'yif-fc',
                  <>
                    <label htmlFor="yif-ms" className="yif-k">{copy.focus[4]}</label>
                    <input id="yif-ms" type="range" min={0} max={centres.length - 1} value={activeIdx} onChange={(event) => onSelectCentre(Number(event.target.value))} className="yif-rs" />
                    {box(
                      'yif-mps',
                      centres.map((point, ptIdx) => (
                        <button key={MONTHS[point.monthIndex]} type="button" onClick={() => onSelectCentre(ptIdx)} className={`yif-mp ${ptIdx === activeIdx ? 'is-active' : ''}`} aria-label={MONTHS[point.monthIndex]}>
                          {MONTHS[point.monthIndex][0]}
                        </button>
                      )),
                    )}
                    <p className="yif-mn2">Coarse centres only.</p>
                  </>,
                )}
              </>,
            )}
          </>,
        )}
      </>,
    );
  }

  if (scene === 'verification' && data.gradedCount > 0 && data.bestGradedDay) {
    const bestDay = data.bestGradedDay;
    const gradedTxt = revealed ? `${data.gradedCount}${metrics.gradedSharePct !== null ? ` (${metrics.gradedSharePct}%)` : ''}` : '--';
    return renderChapter(
      'verification',
      null,
      <>
        {box(
          'yif-vh',
          <>
            {renderHeading([copy.verification[0], 'teal', revealed ? copy.verification[2] : copy.verification[1], revealed ? 'Missing grades never count as zero.' : undefined])}
            {!revealed ? <button type="button" onClick={onRevealNow} className="yif-b yif-b-teal">Open log</button> : null}
          </>,
        )}
        {box(
          `yif-vs ${revealed ? 'is-revealed' : 'is-teasing'}`,
          <>
            {box(
              'yif-gs',
              <>
                <span className="yif-gs-k">{copy.verification[5]}</span>
                <strong className="yif-gs-v">{revealed ? bestDay.letterGrade : '--'}</strong>
                <span className="yif-gs-m">{bestDay.monthLabel} {bestDay.day} · {bestDay.hazard}</span>
              </>,
            )}
            {box(
              'yif-vl',
              ([[copy.verification[3], gradedTxt], [copy.verification[4], revealed ? metrics.ungradedCount : '--'], ['Total forecasts', data.forecastsMade]] as const).map(([label, value]) => (
                <div key={label} className="yif-lr"><span>{label}</span><strong>{value}</strong></div>
              )),
            )}
          </>,
        )}
      </>,
    );
  }

  return renderChapter('card', null, <>
    {box(
      'yif-cc2',
      <>
        {renderHeading([copy.card[0], 'mint', titleResult.title, voice === 'discussion' ? titleResult.rationaleDiscussion : titleResult.rationalePlayful, true])}
        {box(
          'yif-cp',
          <>
            <span className="yif-k yif-k-mint">Poster format</span>
            {box(
              'yif-frow',
              ([['story', 'Story 1080×1920'], ['post', 'Post 1080×1350']] as const).map(([fmt, label]) => (
                <button key={fmt} type="button" onClick={() => onChangeFormat(fmt)} className={`yif-b ${cardFormat === fmt ? 'yif-b-mint' : 'yif-b-ghost-dark'}`}>{label}</button>
              )),
            )}
            <button type="button" data-testid="yif-export-png-btn" onClick={onExportPng} disabled={isExporting} className="yif-b yif-b-violet yif-b-block">
              {isExporting ? 'Rendering...' : copy.card[2]}
            </button>
          </>,
        )}
        <details className="yif-rd">
          <summary><span>{copy.card[1]}</span><span>Rule: {titleResult.ruleId}</span></summary>
          <p>{titleResult.basisFact}</p>
        </details>
      </>,
    )}
    {box(`yif-pst ${cardFormat === 'post' ? 'is-post' : ''}`, <ShareCardPreview card={{ format: cardFormat, data, metrics, titleResult, voice, boundaries }} />)}
  </>);
}
