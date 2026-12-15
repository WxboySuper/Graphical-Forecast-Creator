/**
 * The share card, drawn at its real export size (1080 px wide). The preview scales it down with
 * a transform; the export copy is rendered unscaled off-screen. Everything here is static: no
 * animation, no waiting, and no forecast names or locations in text. The focus path is drawn as
 * unlabelled points on the real state outlines.
 *
 * Composition, top to bottom: GFC cloud mark, the SHIFT wordmark on two plates, the real map with
 * the focus trail, the forecaster title, four numbers, the hazard split, the months, and the footer.
 */
import { forwardRef } from 'react';
import BrandMark from './BrandMark';
import ShiftWord from './ShiftWord';
import { projectPoint, MAP_HEIGHT, MAP_WIDTH } from './UsStatesMap';
import { HAZARD_LABEL, MONTH_SHORT, convectiveForecastCount, isSmallSample, shareOf, topHazard } from './yearStats';
import type { ForecasterTitle } from './yearStats';
import type { Coordinate, HazardKey, YearData } from './yearData';

export type CardFormat = 'story' | 'post';

export const CARD_SIZE: Record<CardFormat, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  post: { width: 1080, height: 1350 },
};

/** Paper, ink and the two plates. Hazard colours are plates too, never risk colours. */
export const CARD_COLOR = {
  paper: '#eee9dc',
  ink: '#16140f',
  inkSoft: '#4a463c',
  cobalt: '#2b3fd6',
  mint: '#7fd1ae',
  mintDeep: '#2f8f68',
  stateFill: '#e0d9c6',
  stateLine: '#9d9584',
} as const;

const HAZARD_FILL: Record<HazardKey, string> = {
  hail: CARD_COLOR.cobalt,
  wind: CARD_COLOR.mint,
  tornado: CARD_COLOR.ink,
};

/** Formats an ISO date as "May 19" without relying on the viewer's time zone. */
export const formatShortDate = (iso: string): string => {
  const [, month, day] = iso.split('-').map(Number);
  const name = MONTH_SHORT[(month ?? 1) - 1] ?? '';
  return `${name} ${day ?? ''}`.trim();
};

/** One headline number on the card. */
const Stat = ({ value, label }: { value: number | string; label: string }) => (
  <div className="yiy-card-stat">
    <span className="yiy-card-stat-value">{value}</span>
    <span className="yiy-card-stat-label">{label}</span>
  </div>
);

/** The real state outlines with the focus trail, in the map's own projection. */
const CardMap = ({ paths, centres }: { paths: string[] | null; centres: Coordinate[] }) => {
  const points = centres.map(projectPoint);
  return (
    <svg
      className="yiy-card-map"
      viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      {paths
        ? paths.map((d) => <path key={d} d={d} className="yiy-card-state" />)
        : null}
      {points.length > 1 ? (
        <polyline className="yiy-card-trail" points={points.map((p) => `${p.x},${p.y}`).join(' ')} />
      ) : null}
      {points.map((p, index) => {
        if (index === 0) {
          return <circle key="jan" className="yiy-card-start" cx={p.x} cy={p.y} r={9} />;
        }
        if (index === points.length - 1) {
          return <circle key="now" className="yiy-card-end" cx={p.x} cy={p.y} r={12} />;
        }
        return <circle key={`${p.x}-${p.y}`} className="yiy-card-dot" cx={p.x} cy={p.y} r={5} />;
      })}
    </svg>
  );
};

type Props = {
  format: CardFormat;
  data: YearData;
  title: ForecasterTitle;
  /** Projected state outlines, or null while they load or when they cannot load. */
  statePaths?: string[] | null;
};

const ShareCard = forwardRef<HTMLDivElement, Props>(({ format, data, title, statePaths = null }, ref) => {
  const { width, height } = CARD_SIZE[format];
  const small = isSmallSample(data);
  const convectiveCount = convectiveForecastCount(data);
  const convectivePercent = shareOf(convectiveCount, data.forecasts, data);
  const top = topHazard(data);
  const months = data.forecastsByMonth;
  const maxMonth = Math.max(1, ...months);
  const centres = data.focusByMonth.filter((p): p is Coordinate => p !== null);
  const isStory = format === 'story';
  const best = data.bestGradedDay;
  const paths = statePaths;
  const lastFocusIndex = data.focusByMonth.reduce((last, point, index) => (point ? index : last), 0);

  return (
    <div
      ref={ref}
      className={`yiy-card yiy-card-${format}`}
      style={{ width, height }}
      data-format={format}
      aria-hidden="true"
    >
      <header className="yiy-card-brand">
        <BrandMark size={isStory ? '96px' : '84px'} tone="dark" />
        <span className="yiy-card-wordmark">Graphical Forecast Creator</span>
      </header>

      <p className="yiy-card-kicker">Year in Forecasting {data.year}</p>

      <div className="yiy-card-shift">
        <ShiftWord width="100%" split={1} plateA={CARD_COLOR.cobalt} plateB={CARD_COLOR.mint} />
      </div>

      <div className="yiy-card-mapwrap">
        <CardMap paths={paths} centres={centres} />
        <p className="yiy-card-maplabel">Focus, January to {MONTH_SHORT[lastFocusIndex]}</p>
      </div>

      <div className="yiy-card-title">
        <span className="yiy-card-title-name" data-text={title.name}>
          {title.name}
        </span>
        <span className="yiy-card-title-tag">{title.tag}</span>
      </div>

      <div className="yiy-card-stats">
        <Stat value={data.forecasts} label="forecasts" />
        <Stat value={data.forecastDays} label="forecast days" />
        <Stat value={data.longestStreakDays} label="day streak" />
        <Stat
          value={convectivePercent === null ? `${convectiveCount}` : `${convectivePercent}%`}
          label="in the placeholder season"
        />
      </div>

      {top && data.hazardMix ? (
        <div className="yiy-card-hazards" aria-label="Hazard mix">
          {(['hail', 'wind', 'tornado'] as HazardKey[]).map((key) => (
            <div key={key} className="yiy-card-hazard" style={{ flexGrow: data.hazardMix?.[key] ?? 0 }}>
              <span className="yiy-card-hazard-bar" style={{ background: HAZARD_FILL[key] }} />
              <span className="yiy-card-hazard-label">
                {HAZARD_LABEL[key]} {data.hazardMix?.[key]}%
              </span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="yiy-card-months" aria-label="Forecasts by month">
        {months.map((count, index) => (
          <div
            key={MONTH_SHORT[index]}
            className={`yiy-card-month${index >= 2 && index <= 5 ? ' is-placeholder' : ''}`}
          >
            <span className="yiy-card-month-count">{count}</span>
            <span className="yiy-card-month-bar" style={{ height: Math.max(8, (count / maxMonth) * (isStory ? 150 : 96)) }} />
            <span className="yiy-card-month-label">{MONTH_SHORT[index].charAt(0)}</span>
          </div>
        ))}
      </div>

      {best ? (
        <p className="yiy-card-best">
          Best graded day · {formatShortDate(best.date)} · {best.grade} · {HAZARD_LABEL[best.hazard]}
        </p>
      ) : null}

      {small ? <p className="yiy-card-note">A small first year. Every forecast counts.</p> : null}

      <footer className="yiy-card-footer">
        <span>gfcweather.com</span>
      </footer>
    </div>
  );
});

ShareCard.displayName = 'ShareCard';

export default ShareCard;
