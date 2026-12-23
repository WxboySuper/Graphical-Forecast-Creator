/**
 * Generic Year in Forecasting recap. The page shows it to signed-out visitors and to signed-in
 * users with fewer than three forecasts this year. `?view=generic` (development builds) opens it
 * directly before the auth gate.
 *
 * Six scenes read fixed public weather and community totals from `genericData.ts`. Each scene
 * is its own small view so composition stays readable and the root only handles navigation.
 * `signedIn` only changes the last scene's calls to action; it never reads account data.
 */
import { useEffect, useState, type CSSProperties, type ElementType } from 'react';
import { ArrowLeft, ArrowRight, CloudHail, Wind } from 'lucide-react';
import { Link } from 'react-router';
import { loadExperienceFonts } from './fonts';
import { PERSONAL_RECAP_MIN_FORECASTS } from './genericData';
import { MONTH_SHORT } from './format';
import {
  GENERIC_REPORT_SOURCE,
  GENERIC_SCENE_TITLES,
  GENERIC_SCENES,
  GENERIC_YEAR_DATA,
  type GenericSceneId,
} from './genericData';
import { useCountUp, useMediaQuery, useSceneReveal } from './sceneHooks';
import ShiftWordmark from './ShiftWordmark';
import { useSceneKeyboard } from './useSceneKeyboard';
import './genericYearView.css';

const TOTAL_SCENES = GENERIC_SCENES.length;

const COMMUNITY_TOTALS = [
  { label: 'Forecasters', value: GENERIC_YEAR_DATA.community.forecasters },
  { label: 'Forecasts', value: GENERIC_YEAR_DATA.community.forecasts },
  { label: 'Discussions', value: GENERIC_YEAR_DATA.community.discussions },
  { label: 'Verification sessions', value: GENERIC_YEAR_DATA.community.verificationSessions },
] as const;

interface GenericSceneProps {
  reducedMotion: boolean;
  /** Only the last scene reads this: signed-in users are not asked to sign in. */
  signedIn?: boolean;
}

interface TornadoBarProps {
  count: number;
  index: number;
  max: number;
  revealed: boolean;
}

/** One month column in the tornado report chart. */
const TornadoBar: React.FC<TornadoBarProps> = ({ count, index, max, revealed }) => {
  const isPeak = count === max;
  const style = {
    '--bar-height': `${Math.max(5, (count / max) * 100)}%`,
    '--bar-delay': `${index * 28}ms`,
  } as CSSProperties;
  return (
    <div className={`yif-generic__bar-col${isPeak ? ' is-peak' : ''}`} aria-hidden="true">
      <span className="yif-generic__bar-count">{count}</span>
      <div className="yif-generic__bar-track">
        <div className={`yif-generic__bar${revealed ? ' is-grown' : ''}`} style={style} />
      </div>
      <span className="yif-generic__bar-month">{MONTH_SHORT[index]}</span>
    </div>
  );
};

interface DayRowProps {
  date: string;
  count: number;
  index: number;
  max: number;
  revealed: boolean;
}

/** One ranked row in the biggest-days ledger. */
const DayRow: React.FC<DayRowProps> = ({ date, count, index, max, revealed }) => {
  const style = {
    '--day-fill': `${(count / max) * 100}%`,
    '--day-delay': `${index * 60}ms`,
  } as CSSProperties;
  const fillClass = `yif-generic__day-fill${revealed ? ' is-grown' : ''}${index === 0 ? ' is-top' : ''}`;
  return (
    <li className="yif-generic__day">
      <span className="yif-generic__rank">{String(index + 1).padStart(2, '0')}</span>
      <strong className="yif-generic__day-date">{date}</strong>
      <span className="yif-generic__day-track" aria-hidden="true">
        <span className={fillClass} style={style} />
      </span>
      <span className="yif-generic__day-count">
        {count.toLocaleString()}
        <small> reports</small>
      </span>
    </li>
  );
};

interface ReportCardProps {
  hazard: 'wind' | 'hail';
  label: string;
  value: number;
  Icon: ElementType;
  share: number;
  index: number;
  revealed: boolean;
}

/** One hazard total card with its icon, count, and proportional bar. */
const ReportCard: React.FC<ReportCardProps> = ({ hazard, label, value, Icon, share, index, revealed }) => {
  const style = {
    '--report-fill': `${share}%`,
    '--report-delay': `${index * 90}ms`,
  } as CSSProperties;
  return (
    <article className={`yif-generic__report-card yif-generic__report-card--${hazard}`}>
      <div className="yif-generic__report-top">
        <span className="yif-generic__report-icon" aria-hidden="true">
          <Icon size={24} strokeWidth={1.9} />
        </span>
        <span className="yif-generic__report-label">{label}</span>
      </div>
      <strong className="yif-generic__report-value">{value.toLocaleString()}</strong>
      <div className="yif-generic__report-track" aria-hidden="true">
        <span className={`yif-generic__report-fill${revealed ? ' is-grown' : ''}`} style={style} />
      </div>
    </article>
  );
};

interface CommunityStatProps {
  label: string;
  value: number;
  index: number;
  reducedMotion: boolean;
}

/** One lifetime community total with a count-up on entry. */
const CommunityStat: React.FC<CommunityStatProps> = ({ label, value, index, reducedMotion }) => {
  const shown = useCountUp({ target: value, active: true, reducedMotion, delayMs: 120 + index * 140 });
  return (
    <div className="yif-stat yif-generic__stat">
      <dt className="yif-stat__label">{label}</dt>
      <dd className="yif-stat__value">
        <span aria-hidden="true">{shown.toLocaleString()}</span>
        <span className="sr-only">{value.toLocaleString()}</span>
      </dd>
    </div>
  );
};

const SourceLine: React.FC = () => <p className="yif-generic__source">{GENERIC_REPORT_SOURCE}</p>;

/** Cover: sliced SHIFT masthead and the year title. */
const CoverScene: React.FC<GenericSceneProps> = () => (
  <div className="yif-cover yif-generic__cover">
    <div className="yif-cover__masthead">
      <p className="yif-eyebrow">A year of storms, tallied</p>
      <p className="yif-cover__issue">GFC · {GENERIC_YEAR_DATA.year}</p>
    </div>
    <div className="yif-cover__hero">
      <ShiftWordmark className="yif-cover__mark" />
    </div>
    <div className="yif-cover__body">
      <h1 id="yif-generic-heading" className="yif-title yif-title--hero yif-generic__cover-title">
        2026 <span>in weather</span>
      </h1>
      <div className="yif-cover__column">
        <p className="yif-lede">The year is still unfolding.</p>
        <p className="yif-hint">Step through the year with the arrows, dots or keyboard.</p>
      </div>
    </div>
  </div>
);

/** Tornado reports: headline total plus a monthly bar chart. */
const TornadoesScene: React.FC<GenericSceneProps> = ({ reducedMotion }) => {
  const revealed = useSceneReveal({ active: true, reducedMotion, delayMs: 160 });
  const monthly = GENERIC_YEAR_DATA.monthlyTornadoReports;
  const max = Math.max(...monthly);
  const chartLabel = `Monthly tornado reports, January through December: ${monthly.join(', ')}`;
  return (
    <div className="yif-generic__content yif-generic__tornadoes">
      <div className="yif-generic__tornado-head">
        <div className="yif-generic__head-copy">
          <p className="yif-eyebrow">January 1 – {GENERIC_YEAR_DATA.throughDate.replace(/, \d{4}$/, '')}</p>
          <h1 id="yif-generic-heading" className="yif-title yif-title--display">
            Tornado reports so far
          </h1>
        </div>
        <p className="yif-generic__hero-number">
          {GENERIC_YEAR_DATA.tornadoReports.toLocaleString()}
          <span>preliminary reports</span>
        </p>
      </div>
      <div className="yif-generic__chart-panel">
        <div className="yif-generic__chart" role="img" aria-label={chartLabel}>
          {monthly.map((count, index) => (
            <TornadoBar key={index} count={count} index={index} max={max} revealed={revealed} />
          ))}
        </div>
      </div>
      <SourceLine />
    </div>
  );
};

/** Biggest days: ranked ledger with proportional count bars. */
const BiggestDaysScene: React.FC<GenericSceneProps> = ({ reducedMotion }) => {
  const revealed = useSceneReveal({ active: true, reducedMotion, delayMs: 160 });
  const days = GENERIC_YEAR_DATA.biggestDays;
  const max = Math.max(...days.map((day) => day.count));
  return (
    <div className="yif-generic__content yif-generic__biggest-days">
      <div className="yif-generic__head-copy">
        <p className="yif-eyebrow">The five busiest days</p>
        <h1 id="yif-generic-heading" className="yif-title yif-title--display">
          Biggest days by tornado reports
        </h1>
      </div>
      <ol className="yif-generic__days">
        {days.map(({ date, count }, index) => (
          <DayRow key={date} date={date} count={count} index={index} max={max} revealed={revealed} />
        ))}
      </ol>
      <SourceLine />
    </div>
  );
};

/** Other reports: two designed hazard cards with proportional bars. */
const OtherReportsScene: React.FC<GenericSceneProps> = ({ reducedMotion }) => {
  const revealed = useSceneReveal({ active: true, reducedMotion, delayMs: 160 });
  const max = GENERIC_YEAR_DATA.windReports;
  const windShare = (GENERIC_YEAR_DATA.windReports / max) * 100;
  const hailShare = (GENERIC_YEAR_DATA.hailReports / max) * 100;
  return (
    <div className="yif-generic__content yif-generic__other-reports">
      <div className="yif-generic__head-copy">
        <p className="yif-eyebrow">Across the same reporting period</p>
        <h1 id="yif-generic-heading" className="yif-title yif-title--display">
          Also reported
        </h1>
        <p className="yif-lede">Preliminary filtered storm reports.</p>
      </div>
      <div className="yif-generic__report-grid">
        <ReportCard
          hazard="wind"
          label="Wind reports"
          value={GENERIC_YEAR_DATA.windReports}
          Icon={Wind}
          share={windShare}
          index={0}
          revealed={revealed}
        />
        <ReportCard
          hazard="hail"
          label="Hail reports"
          value={GENERIC_YEAR_DATA.hailReports}
          Icon={CloudHail}
          share={hailShare}
          index={1}
          revealed={revealed}
        />
      </div>
      <SourceLine />
    </div>
  );
};

/** Community: lifetime totals as a four-column stat ledger. */
const CommunityScene: React.FC<GenericSceneProps> = ({ reducedMotion }) => (
  <div className="yif-generic__content yif-generic__community-scene">
    <div className="yif-generic__head-copy">
      <p className="yif-eyebrow">Lifetime totals · as of {GENERIC_YEAR_DATA.communityAsOf}</p>
      <h1 id="yif-generic-heading" className="yif-title yif-title--display">
        The GFC community so far
      </h1>
    </div>
    <dl className="yif-stats yif-generic__community">
      {COMMUNITY_TOTALS.map((item, index) => (
        <CommunityStat
          key={item.label}
          label={item.label}
          value={item.value}
          index={index}
          reducedMotion={reducedMotion}
        />
      ))}
    </dl>
    <p className="yif-footnote">Forecasters are accounts with at least one saved forecast. Counts cover signed-in accounts.</p>
  </div>
);

/** Nudge: sign-in (signed-out) or forecast (signed-in) calls to action beside a ticket card. */
const NudgeScene: React.FC<GenericSceneProps> = ({ signedIn = false }) => (
  <div className="yif-generic__nudge">
    <div className="yif-generic__nudge-copy">
      <p className="yif-eyebrow">Your forecast year</p>
      <h1 id="yif-generic-heading" className="yif-title yif-title--display">
        Make the next one yours.
      </h1>
      {signedIn ? (
        <>
          <p className="yif-lede">Once you have saved {PERSONAL_RECAP_MIN_FORECASTS} forecasts this year, your own recap opens here.</p>
          <div className="yif-generic__actions">
            <Link className="yif-btn yif-btn--primary" to="/forecast">
              Make a forecast
            </Link>
          </div>
        </>
      ) : (
        <>
          <p className="yif-lede">Sign in, or start making forecasts, to get your own year in forecasting.</p>
          <div className="yif-generic__actions">
            <Link className="yif-btn yif-btn--primary" to="/account">
              Sign in
            </Link>
            <Link className="yif-btn yif-btn--ghost" to="/forecast">
              Make a forecast
            </Link>
          </div>
        </>
      )}
    </div>
    <aside className="yif-generic__ticket" aria-label="Year in forecasting ticket">
      <ShiftWordmark className="yif-generic__ticket-mark" />
      <div className="yif-generic__ticket-year" aria-hidden="true">
        2026
      </div>
      <p className="yif-generic__ticket-note">Your year in forecasting</p>
    </aside>
  </div>
);

const SCENE_VIEWS: Record<GenericSceneId, React.FC<GenericSceneProps>> = {
  cover: CoverScene,
  tornadoes: TornadoesScene,
  'biggest-days': BiggestDaysScene,
  'other-reports': OtherReportsScene,
  community: CommunityScene,
  nudge: NudgeScene,
};

const twoDigit = (value: number): string => String(value).padStart(2, '0');

const GenericProgress: React.FC<{ index: number }> = ({ index }) => {
  const progress = `${((index + 1) / TOTAL_SCENES) * 100}%`;
  return (
    <div className="yif__progress-row" aria-label={`Scene ${index + 1} of ${TOTAL_SCENES}`}>
      <div className="yif__progress" aria-hidden="true">
        <span style={{ width: progress }} />
      </div>
      <span className="yif__count">
        {twoDigit(index + 1)} / {twoDigit(TOTAL_SCENES)}
      </span>
    </div>
  );
};

interface GenericDotProps {
  id: GenericSceneId;
  dotIndex: number;
  active: boolean;
  onGoTo: (index: number) => void;
}

const GenericDot: React.FC<GenericDotProps> = ({ id, dotIndex, active, onGoTo }) => {
  const label = `Go to scene ${dotIndex + 1}: ${GENERIC_SCENE_TITLES[id]}`;
  return (
    <button
      type="button"
      className={`yif-dot${active ? ' is-active' : ''}`}
      aria-label={label}
      title={label}
      aria-current={active ? 'step' : undefined}
      onClick={() => onGoTo(dotIndex)}
    >
      <span />
    </button>
  );
};

interface GenericFooterProps {
  index: number;
  onPrev: () => void;
  onNext: () => void;
  onGoTo: (index: number) => void;
}

const GenericFooter: React.FC<GenericFooterProps> = ({ index, onPrev, onNext, onGoTo }) => {
  const atStart = index === 0;
  const atEnd = index === TOTAL_SCENES - 1;
  const nextLabel = atEnd ? 'End of recap' : 'Next scene';
  return (
    <footer className="yif__footer">
      <button
        type="button"
        className="yif-navbtn yif-navbtn--ghost"
        onClick={onPrev}
        disabled={atStart}
        aria-label="Previous scene"
        title="Previous scene"
      >
        <ArrowLeft size={17} aria-hidden="true" />
      </button>
      <div className="yif__dots" role="group" aria-label="Scenes">
        {GENERIC_SCENES.map((id, dotIndex) => (
          <GenericDot
            key={id}
            id={id}
            dotIndex={dotIndex}
            active={dotIndex === index}
            onGoTo={onGoTo}
          />
        ))}
      </div>
      <button
        type="button"
        className="yif-navbtn yif-navbtn--primary"
        onClick={onNext}
        disabled={atEnd}
        aria-label={nextLabel}
        title={nextLabel}
      >
        <ArrowRight size={17} aria-hidden="true" />
      </button>
    </footer>
  );
};

export interface GenericYearViewProps {
  /** Signed-in users get forecast calls to action on the last scene instead of sign-in. */
  signedIn?: boolean;
  /** `?motion=reduce`, on top of the browser preference. */
  motionForced?: boolean;
}

export const GenericYearView: React.FC<GenericYearViewProps> = ({ signedIn = false, motionForced = false }) => {
  const [index, setIndex] = useState(0);
  const systemReducedMotion = useMediaQuery({ query: '(prefers-reduced-motion: reduce)' });
  const reducedMotion = systemReducedMotion || motionForced;
  useEffect(() => {
    // Fallback fonts are an acceptable result if a face fails to load.
    loadExperienceFonts().catch(() => undefined);
  }, []);
  const scene = GENERIC_SCENES[index];
  const Scene = SCENE_VIEWS[scene];
  const goPrev = () => setIndex((value) => Math.max(0, value - 1));
  const goNext = () => setIndex((value) => Math.min(TOTAL_SCENES - 1, value + 1));
  const goTo = (target: number) => setIndex(target);
  useSceneKeyboard({
    reviewOpen: false,
    onCloseReview: () => undefined,
    actions: { goNext, goPrev, goToScene: goTo, total: TOTAL_SCENES },
  });
  return (
    <div
      className="yif yif-generic"
      data-scene={scene}
      data-motion={reducedMotion ? 'reduce' : 'full'}
      data-testid="yif-generic"
    >
      <div className="yif__scrim" aria-hidden="true" />
      <GenericProgress index={index} />
      <div className="yif__stage">
        <section
          className={`yif-scene yif-scene--${scene}`}
          aria-labelledby="yif-generic-heading"
          key={scene}
        >
          <Scene reducedMotion={reducedMotion} signedIn={signedIn} />
        </section>
      </div>
      <GenericFooter index={index} onPrev={goPrev} onNext={goNext} onGoTo={goTo} />
    </div>
  );
};
