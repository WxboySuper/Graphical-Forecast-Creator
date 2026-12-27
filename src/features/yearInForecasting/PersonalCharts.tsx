import type { SceneProps } from './sceneTypes';
import { PersonalFrame } from './PersonalScenes';
import { MONTH_SHORT } from './format';

/** Calendar cells use recorded forecast dates, never reconstructed timestamps. */
export const CalendarScene = ({ data }: SceneProps) => {
  const counts = new Map(data.forecastDates?.map(({ date, count }) => [date, count]));
  const max = Math.max(1, ...counts.values());
  return <PersonalFrame id="calendar" title="Your year, day by day." note={`${counts.size} distinct forecast dates in 2026. Darker cells mean more workspaces on that date. Blank cells have no retained forecast.`}>
    <div className="yif-calendar" role="img" aria-label={`Forecast calendar: ${counts.size} dates recorded`}>
      {Array.from({ length: 12 }, (_, month) => <div className="yif-calendar__month" key={month}>
        <span>{MONTH_SHORT[month]}</span><div>{Array.from({ length: new Date(data.year, month + 1, 0).getDate() }, (_, day) => {
          const date = `${data.year}-${String(month + 1).padStart(2, '0')}-${String(day + 1).padStart(2, '0')}`;
          const count = counts.get(date) ?? 0;
          return <i key={date} title={`${date}: ${count} forecasts`} style={{ background: count ? `rgba(232,46,130,${0.35 + count / max * 0.65})` : undefined }} />;
        })}</div>
      </div>)}
    </div>
  </PersonalFrame>;
};

export const GradeSpreadScene = ({ data }: SceneProps) => {
  const grades = data.grades ?? [];
  const letters = [...new Set(grades.map(({ letter }) => letter))].sort();
  const counts = letters.map((letter) => ({ letter, count: grades.filter((grade) => grade.letter === letter).length }));
  const max = Math.max(1, ...counts.map(({ count }) => count));
  return <PersonalFrame id="gradeSpread" title="You checked your work." note={`${grades.length} recorded grade cards in 2026. Repeat runs remain separate cards. Missing grades are not zero.`}>
    <div className="yif-grade-bars">{counts.map(({ letter, count }) => <div key={letter}><span>{letter}</span><i style={{ width: `${count / max * 100}%` }} /><strong>{count}</strong></div>)}</div>
  </PersonalFrame>;
};

export const GradeTrendScene = ({ data }: SceneProps) => {
  const grades = data.grades ?? [];
  const first = Date.parse(grades[0].date);
  const span = Math.max(1, Date.parse(grades[grades.length - 1].date) - first);
  const points = grades.map((grade) => ({ ...grade, x: 40 + (Date.parse(grade.date) - first) / span * 520, y: 220 - grade.score * 2 }));
  return <PersonalFrame id="gradeTrend" title="Your grades through the year." note="Each dot is a recorded grade card, on its report date. Scores are shown as recorded, not an estimate of improvement.">
    <svg className="yif-grade-trend" viewBox="0 0 600 260" role="img" aria-label="Recorded grade scores over time">
      {[0, 50, 100].map((score) => <g key={score}><text x="0" y={225 - score * 2}>{score}</text><path d={`M35 ${220 - score * 2}H570`} /></g>)}
      {points.map((point, i) => <circle key={i} cx={point.x} cy={point.y} r="5"><title>{point.date}: {point.letter}, {point.score}</title></circle>)}
      <text x="40" y="250">{grades[0].date.slice(5)}</text><text x="560" y="250" textAnchor="end">{grades[grades.length - 1].date.slice(5)}</text>
    </svg>
  </PersonalFrame>;
};
