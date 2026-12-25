/**
 * Scenes that present a reveal without requiring input: cover, the year in numbers,
 * graded forecasts, the convective season, and the forecaster type.
 */
import { useState, type CSSProperties } from 'react';
import { describeFocusSpan, type YearCopy } from './copy';
import type { BestGradedDay } from './fixtures';
import { FORECASTER_TYPE_RULES } from './forecasterType';
import { MONTH_NAMES, MONTH_SHORT, MAX_NAMED_MONTHS, nameMonths } from './format';
import { useCountUp, useSceneReveal } from './sceneHooks';
import type { SceneProps } from './sceneTypes';
import ShiftWordmark from './ShiftWordmark';

/** Opening cover: sliced SHIFT masthead, oversized year, and three hidden numbers. */
export const CoverScene: React.FC<SceneProps> = ({ copy }) => (
  <div className="yif-cover">
    <div className="yif-cover__masthead">
      <p className="yif-eyebrow">{copy.cover.eyebrow}</p>
      <p className="yif-cover__issue">
        {copy.chrome.brand} · {copy.cover.year}
      </p>
    </div>
    <div className="yif-cover__hero">
      <ShiftWordmark className="yif-cover__mark" />
      <div className="yif-cover__year" aria-hidden="true">
        {copy.cover.year}
      </div>
    </div>
    <div className="yif-cover__body">
      <h1 id="yif-heading-cover" className="yif-title yif-title--hero">
        {copy.cover.title}
      </h1>
      <div className="yif-cover__column">
        <p className="yif-lede">{copy.cover.lede}</p>
        <p className="yif-hint">{copy.cover.hint}</p>
      </div>
    </div>
    <div className="yif-tease" role="group" aria-label={copy.cover.teaseLabel}>
      {copy.cover.teases.map((tease) => (
        <div className="yif-tease__chip" key={tease.label}>
          <span className="yif-tease__value" aria-hidden="true">
            {tease.value}
          </span>
          <span className="yif-tease__label">{tease.label}</span>
          <span className="sr-only">hidden until the next scene</span>
        </div>
      ))}
    </div>
  </div>
);

interface StatCardProps {
  value: number;
  label: string;
  note: string;
  delay: number;
  active: boolean;
  reducedMotion: boolean;
  index: number;
}

/** One count-up stat column for the year in numbers. */
const StatCard: React.FC<StatCardProps> = ({ value, label, note, delay, active, reducedMotion, index }) => {
  const shown = useCountUp({ target: value, active, reducedMotion, delayMs: delay });
  return (
    <article className={`yif-stat yif-stat--${index}`}>
      <p className="yif-stat__value" aria-hidden="true">
        {shown}
      </p>
      <span className="sr-only">{value}</span>
      <h2 className="yif-stat__label">{label}</h2>
      <p className="yif-stat__note">{note}</p>
    </article>
  );
};

/** Totals scene: three full-width ledger columns for forecasts, days, and streak. */
export const VolumeScene: React.FC<SceneProps> = ({ copy, active, reducedMotion }) => (
  <div className="yif-volume">
    <div className="yif-volume__head">
      <p className="yif-eyebrow">{copy.volume.eyebrow}</p>
      <h1 id="yif-heading-volume" className="yif-title yif-title--display">
        {copy.volume.heading}
      </h1>
      <p className="yif-lede">{copy.volume.lede}</p>
    </div>
    <div className="yif-stats">
      {copy.volume.stats.map((stat, index) => (
        <StatCard
          key={stat.label}
          value={stat.value}
          label={stat.label}
          note={stat.note}
          delay={120 + index * 140}
          active={active}
          reducedMotion={reducedMotion}
          index={index}
        />
      ))}
    </div>
    <p className="yif-footnote">{copy.volume.footnote}</p>
  </div>
);

/** Grade letter and badge shown in the best graded day stamp. */
const GradeStamp: React.FC<{ day: BestGradedDay; badge: string }> = ({ day, badge }) => (
  <div className="yif-grade__stamp">
    <span className="yif-grade__badge">{badge}</span>
    <span className="yif-grade__letter">{day.grade}</span>
  </div>
);

/** Date, hazard, and grade facts for the best graded day. */
const GradeFacts: React.FC<{ day: BestGradedDay; labels: YearCopy['graded'] }> = ({ day, labels }) => (
  <dl className="yif-grade__facts">
    <div>
      <dt>{labels.dateLabel}</dt>
      <dd>
        {MONTH_NAMES[day.month]} {day.day}
      </dd>
    </div>
    <div>
      <dt>{labels.hazardLabel}</dt>
      <dd>
        <span className={`yif-hazard-dot yif-hazard-dot--${day.hazard}`} aria-hidden="true" />
        {day.hazard.charAt(0).toUpperCase() + day.hazard.slice(1)}
      </dd>
    </div>
    <div>
      <dt>{labels.gradeLabel}</dt>
      <dd>{day.grade}</dd>
    </div>
  </dl>
);

/** Best graded day scene with its tilted stamp reveal. */
export const GradedScene: React.FC<SceneProps> = ({ data, copy, active, reducedMotion }) => {
  const revealed = useSceneReveal({ active, reducedMotion, delayMs: 200 });
  const day = data.bestGradedDay;
  if (!day) return null;
  return (
    <div className="yif-graded">
      <div className="yif-graded__head">
        <p className="yif-eyebrow">{copy.graded.eyebrow}</p>
        <h1 id="yif-heading-graded" className="yif-title yif-title--display">
          {copy.graded.heading}
        </h1>
      </div>
      <div className={`yif-grade${revealed ? ' is-revealed' : ''}`}>
        <GradeStamp day={day} badge={copy.graded.bestBadge} />
        <GradeFacts day={day} labels={copy.graded} />
      </div>
      <div className="yif-graded__foot">
        <p className="yif-lede">{copy.graded.lede}</p>
        <p className="yif-footnote">{copy.graded.note}</p>
      </div>
    </div>
  );
};

/** Month range badge. */
const ConvectiveBadges: React.FC<{ copy: YearCopy['convective'] }> = ({ copy }) => (
  <div className="yif-badge-row">
    <span className="yif-badge">{copy.windowLabel}</span>
  </div>
);

interface SeasonColumnProps {
  entry: { month: number; count: number };
  index: number;
  max: number;
  revealed: boolean;
}

/** One month column in the convective window chart. */
const SeasonColumn: React.FC<SeasonColumnProps> = ({ entry, index, max, revealed }) => {
  const style = {
    '--yif-bar-fraction': entry.count / max,
    '--yif-bar-delay': `${index * 70}ms`,
  } as CSSProperties;
  return (
    <div className="yif-season__col" aria-hidden="true">
      <span className="yif-season__count">{entry.count}</span>
      <div className="yif-season__track">
        <div className={`yif-season__bar${revealed ? ' is-grown' : ''}`} style={style} />
      </div>
      <span className="yif-season__month">{MONTH_SHORT[entry.month]}</span>
    </div>
  );
};

/** April to July breakdown. */
export const ConvectiveScene: React.FC<SceneProps> = ({ copy, derived, active, reducedMotion }) => {
  const revealed = useSceneReveal({ active, reducedMotion, delayMs: 160 });
  const { convective } = derived;
  const max = Math.max(1, ...convective.months.map((entry) => entry.count));
  const caption = `${copy.convective.monthsLabel}: ${convective.months
    .map((entry) => `${MONTH_NAMES[entry.month]} ${entry.count}`)
    .join(', ')}. ${copy.convective.totalLabel}: ${convective.total}.`;

  return (
    <div className="yif-convective">
      <div className="yif-convective__head">
        <div>
          <p className="yif-eyebrow">{copy.convective.eyebrow}</p>
          <ConvectiveBadges copy={copy.convective} />
        </div>
        <h1 id="yif-heading-convective" className="yif-title yif-title--display">
          {copy.convective.heading}
        </h1>
      </div>
      <p className="yif-lede">{copy.convective.body}</p>
      <div className="yif-season" role="img" aria-label={caption}>
        {convective.months.map((entry, index) => (
          <SeasonColumn key={entry.month} entry={entry} index={index} max={max} revealed={revealed} />
        ))}
      </div>
      <p className="yif-footnote">{copy.convective.footnote}</p>
    </div>
  );
};

/** Forecaster type reveal with basis, inputs, and rule list. */
export const TitleScene: React.FC<SceneProps> = ({ data, derived, copy, voice, active, reducedMotion }) => {
  const revealed = useSceneReveal({ active, reducedMotion, delayMs: 160 });
  const [rulesOpen, setRulesOpen] = useState(false);
  const { type } = derived;
  const leaders = derived.peak?.leaders ?? [];
  const tiedTag = leaders.length > MAX_NAMED_MONTHS ? ' tied' : '';
  const busiestName = `${nameMonths({ months: leaders })}${tiedTag}`;
  const busiest = derived.peak
    ? `${busiestName} · ${derived.peak.peak.count}`
    : 'None yet';
  const inputs = [
    { label: copy.title.inputLabels.forecasts, value: String(data.forecastCount) },
    { label: copy.title.inputLabels.activeMonths, value: `${derived.activeMonths} / 12` },
    { label: copy.title.inputLabels.focusSpan, value: describeFocusSpan({ span: derived.span }) },
    { label: copy.title.inputLabels.busiest, value: busiest },
  ];

  return (
    <div className="yif-type">
      <div className="yif-type__head">
        <p className="yif-eyebrow">{copy.title.eyebrow}</p>
        <p className="yif-type__kicker">{copy.title.kicker}</p>
      </div>
      <h1 id="yif-heading-title" className={`yif-type__name${revealed ? ' is-revealed' : ''}`}>
        {type.title}
      </h1>
      <p className="yif-type__basis">
        <span className="yif-type__basis-label">{copy.title.basisPrefix}</span>
        {type.basis}
      </p>
      <dl className="yif-inputs">
        {inputs.map((input) => (
          <div className="yif-inputs__item" key={input.label}>
            <dt>{input.label}</dt>
            <dd>{input.value}</dd>
          </div>
        ))}
      </dl>
      <p className="yif-footnote">{copy.title.note}</p>
      <div className="yif-rules">
        <button
          type="button"
          className="yif-btn yif-btn--ghost yif-rules__toggle"
          onClick={() => setRulesOpen((open) => !open)}
          aria-expanded={rulesOpen}
          aria-controls="yif-title-rules"
        >
          {copy.title.rulesHeading}
        </button>
        {rulesOpen ? (
          <div className="yif-rules__panel" id="yif-title-rules">
            <p className="yif-rules__intro">
              {copy.title.rulesIntro} {voice === 'discussion' ? 'Rules are evaluated top to bottom.' : ''}
            </p>
            <ol className="yif-rules__list">
              {FORECASTER_TYPE_RULES.map((rule, index) => {
                const matched = index === type.matchedIndex;
                return (
                  <li key={rule.id} className={matched ? 'is-matched' : ''}>
                    <strong>{rule.title}</strong>
                    <span>{rule.rule}</span>
                    {matched ? <em>{type.basis}</em> : null}
                  </li>
                );
              })}
            </ol>
          </div>
        ) : null}
      </div>
    </div>
  );
};
