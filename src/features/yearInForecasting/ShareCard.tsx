/**
 * The share card, drawn at its real export size (1080 px wide). The preview scales it down with
 * a transform; the export copy is rendered unscaled off-screen. Everything here is static: no
 * animation, no waiting, and no forecast names or locations in text. The focus path is drawn
 * as unlabelled points.
 */
import { forwardRef } from 'react';
import { HAZARD_LABEL, MONTH_SHORT, convectiveForecastCount, isSmallSample, shareOf, topHazard } from './yearStats';
import type { ForecasterTitle } from './yearStats';
import type { Coordinate, HazardKey, YearData } from './yearData';

export type CardFormat = 'story' | 'post';

export const CARD_SIZE: Record<CardFormat, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  post: { width: 1080, height: 1350 },
};

const HAZARD_COLOR: Record<HazardKey, string> = {
  hail: '#38bdf8',
  wind: '#a78bfa',
  tornado: '#c7d2fe',
};

const CARD_FOCUS_BOX = { width: 860, height: 340 };

/** Projects the focus points into a fixed box, keeping their shape, with no labels or frame. */
export const trailPoints = (points: Coordinate[]): Array<{ x: number; y: number }> => {
  if (points.length === 0) return [];
  const lats = points.map((p) => p.lat);
  const lons = points.map((p) => p.lon);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLon = Math.min(...lons);
  const maxLon = Math.max(...lons);
  const spanLon = Math.max(maxLon - minLon, 0.5) * Math.cos((37 * Math.PI) / 180);
  const spanLat = Math.max(maxLat - minLat, 0.5);
  const scale = Math.min(CARD_FOCUS_BOX.width / spanLon, CARD_FOCUS_BOX.height / spanLat);
  return points.map((p) => ({
    x: (p.lon - minLon) * Math.cos((37 * Math.PI) / 180) * scale + 20,
    y: (maxLat - p.lat) * scale + 20,
  }));
};

type Props = {
  format: CardFormat;
  data: YearData;
  title: ForecasterTitle;
};

const ShareCard = forwardRef<HTMLDivElement, Props>(({ format, data, title }, ref) => {
  const { width, height } = CARD_SIZE[format];
  const small = isSmallSample(data);
  const convectiveCount = convectiveForecastCount(data);
  const convectivePercent = shareOf(convectiveCount, data.forecasts, data);
  const top = topHazard(data);
  const months = data.forecastsByMonth;
  const maxMonth = Math.max(1, ...months);
  const centres = data.focusByMonth.filter((p): p is Coordinate => p !== null);
  const path = trailPoints(centres);
  const isStory = format === 'story';
  const best = data.bestGradedDay;

  return (
    <div
      ref={ref}
      className={`yiy-card yiy-card-${format}`}
      style={{ width, height }}
      data-format={format}
      aria-hidden="true"
    >
      <div className="yiy-card-glow" />

      <header className="yiy-card-brand">
        <img src="/logo512.png" alt="" width={isStory ? 120 : 96} height={isStory ? 120 : 96} />
        <span className="yiy-card-divider" />
        <svg className="yiy-card-cloud" viewBox="0 0 120 80" width={isStory ? 150 : 120} height={isStory ? 100 : 80}>
          <path
            d="M28 66 h58 a18 18 0 0 0 2 -36 a24 24 0 0 0 -44 -6 a18 18 0 0 0 -16 42 z"
            fill="none"
            stroke="#e2e8f0"
            strokeWidth="6"
            strokeLinejoin="round"
          />
        </svg>
        <span className="yiy-card-wordmark">Graphical Forecast Creator</span>
      </header>

      <p className="yiy-card-kicker">Year in Forecasting {data.year}</p>
      <h2 className="yiy-card-shift">SHIFT</h2>

      <div className="yiy-card-title">
        <span className="yiy-card-title-name">{title.name}</span>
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
              <span className="yiy-card-hazard-bar" style={{ background: HAZARD_COLOR[key] }} />
              <span className="yiy-card-hazard-label">
                {HAZARD_LABEL[key]} {data.hazardMix?.[key]}%
              </span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="yiy-card-months" aria-label="Forecasts by month">
        {months.map((count, index) => (
          <div key={index} className="yiy-card-month">
            <span className="yiy-card-month-bar" style={{ height: `${(count / maxMonth) * 100}%` }} />
            <span className="yiy-card-month-label">{MONTH_SHORT[index].charAt(0)}</span>
          </div>
        ))}
      </div>

      {path.length > 1 ? (
        <svg className="yiy-card-trail" viewBox="0 0 900 380" width={900} height={380} aria-hidden="true">
          <polyline points={path.map((p) => `${p.x + 20},${p.y + 20}`).join(' ')} />
          {path.map((p, index) => (
            <circle key={index} cx={p.x + 20} cy={p.y + 20} r={index === path.length - 1 ? 12 : 7} />
          ))}
        </svg>
      ) : null}

      {best ? (
        <p className="yiy-card-best">
          Best graded day · {formatShortDate(best.date)} · {best.grade} · {HAZARD_LABEL[best.hazard]}
        </p>
      ) : null}

      {small ? <p className="yiy-card-note">A small first year. Every forecast counts.</p> : null}

      <footer className="yiy-card-footer">gfcweather.com</footer>
    </div>
  );
});

ShareCard.displayName = 'ShareCard';

const Stat = ({ value, label }: { value: number | string; label: string }) => (
  <div className="yiy-card-stat">
    <span className="yiy-card-stat-value">{value}</span>
    <span className="yiy-card-stat-label">{label}</span>
  </div>
);

/** Formats an ISO date as "May 19" without relying on the viewer's time zone. */
export const formatShortDate = (iso: string): string => {
  const [, month, day] = iso.split('-').map(Number);
  const name = MONTH_SHORT[(month ?? 1) - 1] ?? '';
  return `${name} ${day ?? ''}`.trim();
};

export default ShareCard;
