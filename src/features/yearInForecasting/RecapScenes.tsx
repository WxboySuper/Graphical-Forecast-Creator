/**
 * Editorial scene views for Year in Forecasting 2026 ("SHIFT").
 */
import React from 'react';
import { MONTHS } from './fixtures';
import { drawTrajectoryMap, MAP_VIEWBOX_HEIGHT, MAP_VIEWBOX_WIDTH, type ProjectedBoundaries } from './geoMap';
import { GfcCloudMark } from './GfcCloudMark';
import { renderShareCardToCanvas } from './ShareCardRenderer';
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
import { formatHazardOutcome, type RecapVoiceCopy } from './voiceCopy';

const HAZARD_ITEMS: ReadonlyArray<[HazardKind, string]> = [
  ['hail', 'Hail'],
  ['wind', 'Wind'],
  ['tornado', 'Tornado'],
];

/** Formats a coordinate pair into plain readable hemisphere text. */
const fmtCoords = (pt: MonthlyFocusPoint) =>
  `${Math.abs(pt.lat).toFixed(1)}°${pt.lat >= 0 ? 'N' : 'S'}, ${Math.abs(pt.lon).toFixed(1)}°${pt.lon <= 0 ? 'W' : 'E'}`;

/** Describes how a selected month shifted relative to January in plain words. */
function describeShift(cur: MonthlyFocusPoint, jan: MonthlyFocusPoint): string {
  if (cur.monthIndex === jan.monthIndex) return 'Starting anchor';
  const [latD, lonD] = [+(cur.lat - jan.lat).toFixed(1), +(cur.lon - jan.lon).toFixed(1)];
  return `${Math.abs(latD) < 0.2 ? 'same lat' : `${formatDegreesPlain(Math.abs(latD))} ${latD > 0 ? 'north' : 'south'} of Jan`} · ${Math.abs(lonD) < 0.2 ? 'same lon' : `${formatDegreesPlain(Math.abs(lonD))} ${lonD < 0 ? 'west' : 'east'}`}`;
}

const toCls = (cls: readonly string[]): string => cls.map((c) => (c.startsWith('is-') ? c : `yif-${c}`)).join(' ');

const isPropsRecord = (val: unknown): val is Record<string, unknown> =>
  Boolean(val) && typeof val === 'object' && !Array.isArray(val) && !('$$typeof' in (val as object));

function buildClassProps(cls: readonly string[], props: Record<string, unknown>): Record<string, unknown> {
  if (!cls.length) return props;
  const next = toCls(cls);
  return { ...props, className: props.className ? `${String(props.className)} ${next}` : next };
}

/** Creates a DOM element from `'tag.cls1.cls2'` or `'.cls'` shorthand, auto-prefixing YIF classes. */
export function e(
  spec: string | React.ElementType,
  pOrC?: Record<string, unknown> | React.ReactNode,
  ...ch: React.ReactNode[]
): React.ReactElement {
  if (typeof spec !== 'string') return React.createElement(spec, (pOrC as Record<string, unknown> | null) ?? null, ...ch);
  const [rawTag, ...cls] = spec.split('.');
  const hasProps = isPropsRecord(pOrC);
  const props = buildClassProps(cls, hasProps ? pOrC : {});
  return React.createElement(rawTag || 'div', props, ...(hasProps ? ch : [pOrC as React.ReactNode, ...ch]));
}

function drawFocusAtlas(
  el: HTMLCanvasElement | null,
  boundaries: ProjectedBoundaries | null,
  pts: readonly MonthlyFocusPoint[],
  activeIdx: number,
): void {
  const ctx = el?.getContext('2d');
  if (!el || !ctx) return;
  el.width = MAP_VIEWBOX_WIDTH;
  el.height = MAP_VIEWBOX_HEIGHT;
  drawTrajectoryMap(ctx, { bounds: { x: 0, y: 0, width: MAP_VIEWBOX_WIDTH, height: MAP_VIEWBOX_HEIGHT }, boundaries, centres: pts, activeIdx });
}

/** Renders a styled non-submitting button from `'cls1.cls2'` shorthand. */
export const btn = (cls: string, label: React.ReactNode, onClick: () => void, extra?: Record<string, unknown>): React.ReactElement =>
  e(`button.${cls}`, { type: 'button', onClick, ...extra }, label);

type HdrTuple = [string, string, string, string?, boolean?];

/** Renders a chapter eyebrow, title, optional subtitle, and optional trailing slot. */
function hdr([kicker, tone, title, sub, light]: HdrTuple, rowCls?: string, trailing?: React.ReactNode): React.ReactElement {
  const block = e('div', e(`p.k.k-${tone}`, kicker), e(light ? 'h2.h2.h2-l' : 'h2.h2', title), sub ? e(light ? 'p.sub.sub-l' : 'p.sub', sub) : null);
  return rowCls ? e(`.${rowCls}`, block, trailing) : block;
}

/** Renders a chapter frame with optional header config `[head, rowCls, trailing]` and extra leading node. */
const chap = (kind: string, cfg: [HdrTuple, string?, React.ReactNode?] | null, extra: React.ReactNode, ...body: React.ReactNode[]): React.ReactElement =>
  e(`.ch.c-${kind}`, extra, e(`.in.s-${kind}`, cfg ? hdr(cfg[0], cfg[1], cfg[2]) : null, ...body));

/** Renders the active editorial scene for Year in Forecasting 2026. */
export function renderActiveScene(
  [scene, data, metrics, copy, titleResult, voice]: [SceneId, YearInForecastingData, RecapDerivedMetrics, RecapVoiceCopy, ForecasterTitleResult, YearRecapVoice],
  [revealed, guess, centreIdx, cardFormat, boundaries, boundaryError, isExporting]: [boolean, HazardKind | 'skip' | null, number, ShareCardFormat, ProjectedBoundaries | null, string | null, boolean],
  [onRevealNow, onBegin, onSkipToCard, onGuess, onSelectCentre, onChangeFormat, onExportPng]: [() => void, () => void, () => void, (c: HazardKind | 'skip') => void, (i: number) => void, (f: ShareCardFormat) => void, () => void],
): React.ReactElement | null {
  const { year, forecastsMade: fm, forecastDays: fd, longestStreakDays: ls, forecastsByMonth: byM, hazardMix: hm, monthlyCentres: pts, gradedCount: gc, bestGradedDay: best } = data;
  const { convectiveCount: cc, convectiveSharePct: cs, peakMonthIndex: pmi, isSmallSample: iss, topHazard: th, topHazardPct: thp, gradedSharePct: gsp, ungradedCount: ug } = metrics;
  const { title, ruleId, basisFact, rationaleDiscussion, rationalePlayful } = titleResult;
  const c = copy;
  const revCls = revealed ? '' : '.is-t';

  if (scene === 'opening') {
    return chap(
      'opening',
      null,
      e('.ow', { 'aria-hidden': true }),
      e('.ot', e('.ob', e(GfcCloudMark, { tone: 'paper' }), e('span', 'Graphical Forecast Creator')), e('span.rc', `${year} · ${fm} FORECASTS`)),
      e('.oc', e('p.k.k-teal', c[0]), e(ShiftWordmark, { label: 'SHIFT 2026' }), e('p.ol', `${fm} forecasts, ${fd} days.`)),
      e('.oa', btn('b.b-ink', c[1], onBegin), btn('b.b-gp', 'Skip to my card', onSkipToCard)),
    );
  }

  if (scene === 'cadence') {
    return chap(
      'cadence',
      [[c[2], 'mint', `${fd} forecast days.`, revealed ? c[21] : undefined, true], 'chd', !revealed ? btn('b.b-mint', 'Reveal', onRevealNow) : null],
      null,
      e(
        `.mg${revCls}`,
        ...([['l', fm, c[3], ''], ['r', fd, 'Days', '.mn-m']] as const).map(([sd, val, lbl, nc]) =>
          e(`.mo.mo-${sd}`, { key: sd }, e(`span.mn${nc}`, revealed ? val : '--'), e('span.ml', lbl)),
        ),
        e('.fd', { 'aria-hidden': true }),
      ),
      e(`.st${revCls}`, e('span', c[4]), e('strong', revealed ? `${ls} days` : '--'), iss ? e('em', 'No averages <5') : null),
    );
  }

  if (scene === 'season') {
    const maxCnt = Math.max(1, ...byM);
    const sCnt = `${cc}/${fm}`;
    return chap(
      'season',
      [[c[5], 'teal', revealed ? `${sCnt} in Mar-Jun` : c[6], revealed ? c[22] : 'Spring split.'], 'shd', e('.sc', e('span.sc-l', 'Mar-Jun'), e('strong.sc-v', iss ? sCnt : `${sCnt} (${cs}%)`), !revealed ? btn('b.b-teal', 'Reveal', onRevealNow) : null)],
      null,
      e(
        `.hg${revCls}`,
        { role: 'img', 'aria-label': 'Monthly forecasts' },
        ...byM.map((cnt, mIdx) => {
          const conv = mIdx >= 2 && mIdx <= 5;
          const barH = cnt > 0 ? Math.max(14, Math.round((cnt / maxCnt) * 100)) : 4;
          return e(
            '.hco',
            { key: mIdx },
            e(`span.hc${cnt > 0 && mIdx === pmi ? '.is-k' : ''}`, revealed ? cnt : '-'),
            e('.ht', e(`.hb.${conv ? 'is-c' : 'is-o'}`, { style: { height: revealed ? `${barH}%` : '6%' } })),
            e(`span.hl${conv ? '.is-c' : ''}`, MONTHS[mIdx].slice(0, 3)),
          );
        }),
      ),
    );
  }

  if (scene === 'hazard-guess' && hm && th && thp !== null) {
    const done = guess !== null;
    const picked = guess && guess !== 'skip' ? guess : null;
    return chap(
      'hazard',
      [[c[7], 'lavender', done ? `${th[0].toUpperCase() + th.slice(1)} led at ${thp}%` : c[8], done ? (picked ? formatHazardOutcome(c, picked, th, thp) : '2026 share.') : c[9], true]],
      null,
      e(
        '.hss',
        { role: 'group', 'aria-label': 'Guess hazard' },
        ...HAZARD_ITEMS.map(([kind, label]) =>
          btn(
            `hs.${picked === kind ? 'is-s.' : ''}${done && kind === th ? 'is-w' : ''}`,
            [e('span.hs-m', { key: 0 }, e('span.hd'), e('strong', label)), e('span.hs-t', { key: 1 }, done ? `${hm[kind]}%` : kind === 'wind' ? 'Corridors' : 'Contours')],
            () => onGuess(kind),
            { key: kind, 'data-hazard': kind, 'data-testid': `yif-guess-${kind}` },
          ),
        ),
      ),
      !done
        ? btn('b.b-gd', c[10], () => onGuess('skip'))
        : e(
          '.hr',
          { 'data-testid': 'yif-hazard-revealed' },
          e('.hr-m', e('span', picked ? `CALL: ${picked.toUpperCase()}` : 'ACTUAL'), e('span', `Hail ${hm.hail}% · Wind ${hm.wind}% · Tornado ${hm.tornado}%`)),
          e('.hrib', ...HAZARD_ITEMS.map(([kind]) => e('.hsg', { key: kind, 'data-hazard': kind, style: { width: `${hm[kind]}%` } }))),
        ),
    );
  }

  if (scene === 'focus-shift' && pts?.length) {
    const activeIdx = Math.min(pts.length - 1, Math.max(0, centreIdx));
    const pt = pts[activeIdx];
    return chap(
      'focus',
      [[c[11], 'violet', revealed ? c[23] : c[12], c[24]]],
      null,
      e(
        '.fg',
        e('.af', e('canvas.ac', {
          'aria-label': 'CONUS focus map',
          ref: (el: HTMLCanvasElement | null) => drawFocusAtlas(el, boundaries, pts, activeIdx),
        }), boundaryError ? e('.ae', boundaryError) : null),
        e(
          '.frl',
          e('.fr', e('span.k.k-teal', `${MONTHS[pt.monthIndex]} focus`), e('.fco', { 'data-testid': 'yif-active-coords' }, fmtCoords(pt)), e('p.fde', describeShift(pt, pts[0]))),
          e(
            '.fc',
            e('label.k', { htmlFor: 'yif-ms' }, c[13]),
            e('input.rs', { id: 'yif-ms', type: 'range', min: 0, max: pts.length - 1, value: activeIdx, onChange: (ev: React.ChangeEvent<HTMLInputElement>) => onSelectCentre(Number(ev.target.value)) }),
            e('.mps', ...pts.map((it, pi) => btn(`mp${pi === activeIdx ? '.is-a' : ''}`, MONTHS[it.monthIndex][0], () => onSelectCentre(pi), { key: it.monthIndex, 'aria-label': MONTHS[it.monthIndex] }))),
            e('p.mn2', 'Coarse centres.'),
          ),
        ),
      ),
    );
  }

  if (scene === 'verification' && gc > 0 && best) {
    const gTxt = revealed ? `${gc}${gsp !== null ? ` (${gsp}%)` : ''}` : '--';
    return chap(
      'verification',
      [[c[14], 'teal', revealed ? `${gc} graded` : `${fm} logged.`, revealed ? 'Ungraded not zero.' : undefined], 'vh', !revealed ? btn('b.b-teal', 'Open log', onRevealNow) : null],
      null,
      e(
        `.vs${revCls}`,
        e('.gs', e('span.gs-k', c[15]), e('strong.gs-v', revealed ? best.letterGrade : '--'), e('span.gs-m', `${best.monthLabel} ${best.day} · ${best.hazard}`)),
        e('.vl', ...([['Graded', gTxt], ['Ungraded', revealed ? ug : '--'], ['Total', fm]] as const).map(([lbl, val]) => e('.lr', { key: lbl }, e('span', lbl), e('strong', val)))),
      ),
    );
  }

  return chap(
    'card',
    null,
    null,
    e(
      '.cc2',
      hdr([c[18], 'mint', title, voice === 'discussion' ? rationaleDiscussion : rationalePlayful, true]),
      e(
        '.cp',
        e('span.k.k-mint', 'Poster format'),
        e('.frow', ...([['story', 'Story 1080×1920'], ['post', 'Post 1080×1350']] as const).map(([fmt, lbl]) => btn(`b.${cardFormat === fmt ? 'b-mint' : 'b-gd'}`, lbl, () => onChangeFormat(fmt), { key: fmt }))),
        btn('b.b-v.b-bl', isExporting ? 'Rendering...' : c[17], onExportPng, { 'data-testid': 'yif-export-png-btn', disabled: isExporting }),
      ),
      e('details.rd', e('summary', e('span', c[16]), e('span', `Rule: ${ruleId}`)), e('p', basisFact)),
    ),
    e(
      `.pst${cardFormat === 'post' ? '.is-pt' : ''}`,
      e(
        'article.sca',
        { 'aria-label': `Share card preview (${cardFormat})`, 'data-testid': 'yif-share-card-preview', 'data-card-format': cardFormat },
        e('canvas.scc', { ref: (el: HTMLCanvasElement | null) => { if (el) renderShareCardToCanvas(el, { format: cardFormat, data, metrics, titleResult, voice, boundaries }); } }),
        e('span.sr-only', title),
        e('span.sr-only', 'gfcweather.com'),
      ),
    ),
  );
};
