/**
 * The recap scenes. Each one teases its numbers, then lands them. `final` skips the motion
 * (reduced motion and the review view) and shows the resting value at once.
 */
import { useRef, useState, type ReactNode } from 'react';
import type { Copy } from './copy';
import type { HazardKey, YearData } from './yearData';
import UsStatesMap from './UsStatesMap';
import ShareCard from './ShareCard';
import { exportShareCardPng } from './exportShareCard';
import { useCountUp, useLanded, useSweep } from './useMotion';
import {
  HAZARD_LABEL,
  MONTH_NAMES,
  MONTH_SHORT,
  CONVECTIVE_MONTH_INDEXES,
  convectiveForecastCount,
  deriveForecasterTitle,
  focusMovement,
  furthestFocus,
  roundKm,
  shareOf,
  topHazard,
} from './yearStats';

export type SceneProps = { data: YearData; copy: Copy; final: boolean };

const SWEEP_LAST = 11;
const HAZARDS: HazardKey[] = ['hail', 'wind', 'tornado'];

/** Shows a teased placeholder until the value lands, so no text is cut or half-shown. */
const Tease = ({ landed, children }: { landed: boolean; children: ReactNode }) => (
  <span className={landed ? 'yiy-landed' : 'yiy-tease'} aria-hidden={!landed}>
    {landed ? children : '· · ·'}
  </span>
);

const SceneFrame = ({ id, kicker, children }: { id: string; kicker: string; children: ReactNode }) => (
  <section className={`yiy-scene yiy-scene-${id}`} aria-labelledby={`yiy-${id}-kicker`}>
    <p className="yiy-kicker" id={`yiy-${id}-kicker`}>
      {kicker}
    </p>
    {children}
  </section>
);

export const CoverScene = ({ copy, final }: Pick<SceneProps, 'copy' | 'final'>) => {
  const landed = useLanded(true, final, 1200);
  return (
    <section className="yiy-scene yiy-scene-cover" aria-labelledby="yiy-cover-title">
      <p className="yiy-kicker">{copy.coverEyebrow}</p>
      <h1 className={`yiy-cover-word${landed ? ' is-split' : ''}`} aria-label="SHIFT">
        <span className="yiy-cover-half" aria-hidden="true">
          SHI
        </span>
        <span className="yiy-cover-half" aria-hidden="true">
          FT
        </span>
      </h1>
      <p className="yiy-lede" id="yiy-cover-title">
        {copy.coverTitle}
      </p>
      <p className="yiy-lede-soft">{landed ? copy.coverLede : copy.coverTease}</p>
    </section>
  );
};

export const VolumeScene = ({ data, copy, final }: SceneProps) => {
  const landed = useLanded(true, final);
  const forecasts = useCountUp(data.forecasts, landed, final);
  const days = useCountUp(data.forecastDays, landed, final);
  return (
    <SceneFrame id="volume" kicker={copy.volumeKicker}>
      <div className="yiy-big-pair">
        <div className="yiy-big">
          <span className="yiy-big-value">
            <Tease landed={landed}>{forecasts}</Tease>
          </span>
          <span className="yiy-big-label">forecasts</span>
        </div>
        <div className="yiy-big">
          <span className="yiy-big-value">
            <Tease landed={landed}>{days}</Tease>
          </span>
          <span className="yiy-big-label">forecast days</span>
        </div>
      </div>
      <p className="yiy-body">{landed ? copy.volumeLine(data.forecasts, data.forecastDays) : ''}</p>
      <p className="yiy-body-soft">{landed ? copy.streakLine(data.longestStreakDays) : ''}</p>
    </SceneFrame>
  );
};

export const MonthsScene = ({ data, copy, final }: SceneProps) => {
  const landed = useLanded(true, final);
  const counts = data.forecastsByMonth;
  const max = Math.max(1, ...counts);
  const peakIndex = counts.indexOf(Math.max(...counts));
  return (
    <SceneFrame id="months" kicker={copy.monthsKicker}>
      <div className="yiy-bars" role="img" aria-label={copy.monthsLine(MONTH_NAMES[peakIndex], counts[peakIndex] ?? 0)}>
        <div
          className="yiy-band"
          aria-label={copy.seasonPlaceholder}
          style={{
            left: `${(CONVECTIVE_MONTH_INDEXES[0] / 12) * 100}%`,
            width: `${(CONVECTIVE_MONTH_INDEXES.length / 12) * 100}%`,
          }}
        >
          <span className="yiy-band-label" title={copy.seasonPlaceholder}>Mar–Jun</span>
        </div>
        {counts.map((count, index) => (
          <div key={index} className="yiy-bar-col">
            <span className="yiy-bar-count">{landed ? count : ''}</span>
            <span className="yiy-bar-track">
              <span
                className="yiy-bar"
                style={{ height: landed ? `${(count / max) * 100}%` : '0%', transitionDelay: `${index * 45}ms` }}
              />
            </span>
            <span className="yiy-bar-month">{MONTH_SHORT[index].charAt(0)}</span>
          </div>
        ))}
      </div>
      <p className="yiy-body">{landed ? copy.monthsLine(MONTH_NAMES[peakIndex], counts[peakIndex] ?? 0) : ''}</p>
    </SceneFrame>
  );
};

export const ShiftScene = ({ data, copy, final }: SceneProps) => {
  const sweep = useSweep(true, final, SWEEP_LAST);
  const monthIndex = Math.round(sweep.position);
  const movement = focusMovement(data, monthIndex);
  const peak = furthestFocus(data);
  const km = movement ? roundKm(movement.km) : null;
  const direction = movement?.direction ?? null;
  return (
    <SceneFrame id="shift" kicker={copy.shiftKicker}>
      <UsStatesMap data={data} position={sweep.position} lastIndex={SWEEP_LAST} />
      <div className="yiy-sweep">
        <label htmlFor="yiy-sweep-range" className="yiy-sweep-label">
          {copy.shiftSweepLabel}: <strong>{MONTH_NAMES[monthIndex]}</strong>
        </label>
        <input
          id="yiy-sweep-range"
          type="range"
          min={0}
          max={SWEEP_LAST}
          step={1}
          value={monthIndex}
          onChange={(event) => sweep.setPosition(Number(event.target.value))}
          aria-valuetext={`${MONTH_NAMES[monthIndex]}${km !== null && direction ? `, about ${km} km ${direction} of January` : ''}`}
        />
      </div>
      <p className="yiy-body">{copy.shiftLine(km, direction, MONTH_NAMES[monthIndex])}</p>
      {peak ? (
        <p className="yiy-body-soft">{copy.shiftPeak(MONTH_NAMES[peak.monthIndex], peak.km, peak.direction)}</p>
      ) : null}
      <p className="yiy-note">{copy.shiftNote}</p>
    </SceneFrame>
  );
};

export const SeasonScene = ({ data, copy, final }: SceneProps) => {
  const landed = useLanded(true, final);
  const inSeason = convectiveForecastCount(data);
  const percent = shareOf(inSeason, data.forecasts, data);
  const shown = useCountUp(inSeason, landed, final);
  const fillPercent = data.forecasts > 0 ? (inSeason / data.forecasts) * 100 : 0;
  return (
    <SceneFrame id="season" kicker={copy.seasonPlaceholder}>
      <div className="yiy-season-value">
        <Tease landed={landed}>{shown}</Tease>
        <span className="yiy-season-of"> of {data.forecasts}</span>
      </div>
      <div className="yiy-meter" aria-hidden="true">
        <span className="yiy-meter-fill" style={{ width: landed ? `${fillPercent}%` : '0%' }} />
      </div>
      <p className="yiy-body">{landed ? copy.seasonLine(inSeason, data.forecasts, percent) : ''}</p>
      <p className="yiy-note">
        {CONVECTIVE_MONTH_INDEXES.map((index) => `${MONTH_SHORT[index]} ${data.forecastsByMonth[index] ?? 0}`).join(' · ')}
      </p>
    </SceneFrame>
  );
};

export const HazardScene = ({ data, copy, final }: SceneProps) => {
  const [guess, setGuess] = useState<HazardKey | null>(null);
  const top = topHazard(data);
  const mix = data.hazardMix;
  const revealed = guess !== null || final;
  const right = guess !== null && top !== null && guess === top.key;
  return (
    <SceneFrame id="hazard" kicker={copy.hazardKicker}>
      <p className="yiy-prompt">{copy.hazardPrompt}</p>
      <div className="yiy-guess" role="group" aria-label={copy.hazardPrompt}>
        {HAZARDS.map((key) => (
          <button
            key={key}
            type="button"
            className={`yiy-chip${guess === key ? ' is-picked' : ''}`}
            aria-pressed={guess === key}
            onClick={() => setGuess(key)}
          >
            {HAZARD_LABEL[key]}
          </button>
        ))}
      </div>
      {!revealed ? <p className="yiy-note">{copy.hazardHint}</p> : null}
      {revealed && mix ? (
        <div className="yiy-mix">
          {HAZARDS.map((key) => (
            <HazardRow key={key} label={HAZARD_LABEL[key]} share={mix[key]} kind={key} final={final} />
          ))}
        </div>
      ) : null}
      {guess !== null && top ? (
        <p className="yiy-body">{copy.hazardReveal(HAZARD_LABEL[guess], HAZARD_LABEL[top.key], right)}</p>
      ) : null}
    </SceneFrame>
  );
};

const HazardRow = ({ label, share, kind, final }: { label: string; share: number; kind: HazardKey; final: boolean }) => {
  const landed = useLanded(true, final, 200);
  const shown = useCountUp(share, landed, final);
  return (
    <div className="yiy-mix-row">
      <span className="yiy-mix-label">{label}</span>
      <span className="yiy-mix-track">
        <span className={`yiy-mix-fill yiy-mix-${kind}`} style={{ width: landed ? `${share}%` : '0%' }} />
      </span>
      <span className="yiy-mix-value">{landed ? `${shown}%` : ''}</span>
    </div>
  );
};

export const GradedScene = ({ data, copy, final }: SceneProps) => {
  const landed = useLanded(true, final);
  const graded = useCountUp(data.gradedCount, landed, final);
  const missing = data.forecasts - data.gradedCount;
  const best = data.bestGradedDay;
  return (
    <SceneFrame id="graded" kicker={copy.gradedKicker}>
      <div className="yiy-big-pair">
        <div className="yiy-big">
          <span className="yiy-big-value">
            <Tease landed={landed}>{graded}</Tease>
          </span>
          <span className="yiy-big-label">graded forecasts</span>
        </div>
        {best ? (
          <div className="yiy-grade-chip" aria-label={copy.gradedBest(best.date, best.grade, HAZARD_LABEL[best.hazard])}>
            <span className="yiy-grade-letter">{landed ? best.grade : ''}</span>
            <span className="yiy-grade-meta">
              {landed ? `${HAZARD_LABEL[best.hazard]} · ${formatDay(best.date)}` : ''}
            </span>
          </div>
        ) : null}
      </div>
      <p className="yiy-body">{landed ? copy.gradedLine(data.gradedCount, data.forecasts) : ''}</p>
      <p className="yiy-note">{landed && missing > 0 ? copy.gradedMissing(missing) : ''}</p>
    </SceneFrame>
  );
};

const formatDay = (iso: string): string => {
  const [, month, day] = iso.split('-').map(Number);
  return `${MONTH_SHORT[(month ?? 1) - 1]} ${day}`;
};

export const TitleScene = ({ data, copy, final }: SceneProps) => {
  const landed = useLanded(true, final, 1100);
  const title = deriveForecasterTitle(data);
  return (
    <SceneFrame id="title" kicker={copy.titleKicker}>
      <div className="yiy-title-card">
        <p className="yiy-title-name">
          <Tease landed={landed}>{title.name}</Tease>
        </p>
        <p className="yiy-title-tag">{landed ? copy.titleLine(title.tag) : ''}</p>
      </div>
      {landed ? (
        <div className="yiy-rules">
          <h3 className="yiy-rules-heading">{copy.titleRulesHeading}</h3>
          <ol>
            {title.rules.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ol>
          <p className="yiy-note">{copy.titleSmallNote}</p>
        </div>
      ) : null}
    </SceneFrame>
  );
};

export const ShareScene = ({ data, copy, final }: SceneProps) => {
  const title = deriveForecasterTitle(data);
  const storyRef = useRef<HTMLDivElement>(null);
  const postRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed'>('idle');
  const landed = useLanded(true, final, 300);

  const exportCard = async (format: 'story' | 'post') => {
    const node = format === 'story' ? storyRef.current : postRef.current;
    if (!node) return;
    setStatus('busy');
    try {
      await exportShareCardPng(node, `gfc-year-in-forecasting-${data.year}-${format}.png`);
      setStatus('idle');
    } catch {
      setStatus('failed');
    }
  };

  return (
    <SceneFrame id="share" kicker={copy.shareKicker}>
      <p className="yiy-lede-soft">{copy.shareLine}</p>
      <div className="yiy-previews">
        <div className="yiy-preview yiy-preview-story" style={{ ['--card-scale' as string]: 0.22 }}>
          <div className="yiy-preview-inner">{landed ? <ShareCard format="story" data={data} title={title} /> : null}</div>
        </div>
        <div className="yiy-preview yiy-preview-post" style={{ ['--card-scale' as string]: 0.22 }}>
          <div className="yiy-preview-inner">{landed ? <ShareCard format="post" data={data} title={title} /> : null}</div>
        </div>
      </div>
      <div className="yiy-export-row">
        <button type="button" className="yiy-button" onClick={() => exportCard('story')} disabled={status === 'busy'}>
          {copy.exportStory}
        </button>
        <button type="button" className="yiy-button" onClick={() => exportCard('post')} disabled={status === 'busy'}>
          {copy.exportPost}
        </button>
      </div>
      <p className="yiy-note" role="status">
        {status === 'busy' ? copy.exportBusy : status === 'failed' ? copy.exportFailed : copy.shareHelp}
      </p>
      {/* Off-screen, unscaled copies that export reads; they are never shown. */}
      <div className="yiy-export-stage" aria-hidden="true">
        <ShareCard ref={storyRef} format="story" data={data} title={title} />
        <ShareCard ref={postRef} format="post" data={data} title={title} />
      </div>
    </SceneFrame>
  );
};
