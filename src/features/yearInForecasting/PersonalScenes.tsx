import type { ReactNode } from 'react';
import type { SceneProps } from './sceneTypes';
import { useCountUp } from './sceneHooks';
import { MONTH_NAMES } from './format';
import ShiftWordmark from './ShiftWordmark';

export const PersonalFrame = ({ id, title, note, children }: { id: string; title: string; note: string; children: ReactNode }) => (
  <div className="yif-personal">
    <p className="yif-eyebrow">Your GFC record</p>
    <h1 id={`yif-heading-${id}`} className="yif-title">{title}</h1>
    {children}
    <p className="yif-personal__note">{note}</p>
  </div>
);

const BigNumber = ({ value, label, active, reducedMotion }: { value: number; label: string } & Pick<SceneProps, 'active' | 'reducedMotion'>) => {
  const shown = useCountUp({ target: value, active, reducedMotion });
  return <div className="yif-personal__number" aria-label={`${value} ${label}`}><strong aria-hidden="true">{shown}</strong><span aria-hidden="true">{label}</span></div>;
};

export const TeaseScene = ({ voice }: SceneProps) => (
  <PersonalFrame id="tease" title={voice === 'playful' ? 'You put forecasts on the map.' : 'Your saved forecasts, counted.'} note="Each workspace and forecast date counts once. Saving again updates that forecast.">
    <div className="yif-paper-stack" aria-hidden="true"><span>GFC</span><span>2026</span><span>YOUR<br />FORECASTS</span></div>
  </PersonalFrame>
);

export const ForecastCountScene = (props: SceneProps) => (
  <PersonalFrame id="volume" title="Here is your saved year." note="Forecasts found in your retained local history and readable cloud copies.">
    <BigNumber {...props} value={props.data.forecastCount} label="saved forecasts in 2026" />
  </PersonalFrame>
);

export const DaysScene = (props: SceneProps) => (
  <PersonalFrame id="days" title="One forecast can look ahead." note="Outlook days across saved forecasts. These are not distinct calendar dates. Lit boxes show which days you covered.">
    <BigNumber {...props} value={props.data.forecastDays} label="outlook days covered in 2026" />
    <div className="yif-day-fan" role="img" aria-label={`Outlook days covered: ${props.data.coveredOutlookDays?.map((day) => `D${day}`).join(', ') || 'none'}`}>{Array.from({ length: 8 }, (_, i) => (
      <span key={i} className={props.data.coveredOutlookDays?.includes(i + 1) ? 'is-covered' : undefined}>D{i + 1}</span>
    ))}</div>
  </PersonalFrame>
);

const peakCountText = (leaders: readonly { count: number }[] = []) => {
  const count = leaders[0]?.count;
  return `${count} forecast${count === 1 ? '' : 's'}${leaders.length > 1 ? ' each' : ''}`;
};

export const PeakScene = ({ derived, data }: SceneProps) => (
  <PersonalFrame id="peak" title={derived.peak?.leaders.length === 1 ? 'Your busiest month.' : 'Your busiest months tied.'} note="Compared only with the other months in your own 2026 history.">
    <div className="yif-peak-names">{derived.peak?.leaders.map(({ month }) => <strong key={month}>{MONTH_NAMES[month]}</strong>)}</div>
    <p className="yif-personal__context">{peakCountText(derived.peak?.leaders)}, out of {data.forecastCount} for the year.</p>
  </PersonalFrame>
);

export const StreakScene = (props: SceneProps) => (
  <PersonalFrame id="streak" title="Day after day." note="Your longest run of consecutive forecast dates, across all workspaces. This measures forecast dates, not sign-ins.">
    <BigNumber {...props} value={props.data.longestStreakDays} label="consecutive days in 2026" />
    <svg className="yif-streak-chain" viewBox={`0 0 ${props.data.longestStreakDays * 20 + 10} 30`} role="img" aria-label={`${props.data.longestStreakDays} connected forecast days`}>
      {Array.from({ length: props.data.longestStreakDays }, (_, i) => <g key={i}><path d={`M${i * 20 + 10} 15h20`} /><circle cx={i * 20 + 10} cy="15" r="8" /></g>)}
    </svg>
  </PersonalFrame>
);

export const AccountScene = ({ data }: SceneProps) => (
  <PersonalFrame id="account" title="Your GFC history goes further." note="All-time recorded account activity, including years before 2026. Save counters count events, including repeat saves.">
    <p className="yif-account-label">All time, not just 2026</p>
    <dl className="yif-account-totals">{data.accountTotals?.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value.toLocaleString()}</dd></div>)}</dl>
  </PersonalFrame>
);

export const PersonalCoverScene = ({ data }: SceneProps) => (
  <PersonalFrame id="cover" title="Your year in forecasting." note={data.forecastCount > 0 ? 'The dates you forecast. The places you drew. The work you saved.' : 'Your available GFC records. Only the chapters with data appear.'}>
    <ShiftWordmark className="yif-personal__wordmark" />
    <p className="yif-personal__year">{data.year}</p>
    {data.sourceNotes?.map((note) => <p className="yif-personal__warning" role="status" key={note}>{note}</p>)}
  </PersonalFrame>
);
