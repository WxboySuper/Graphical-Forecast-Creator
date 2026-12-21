import { useState } from 'react';
import { GENERIC_REPORT_SOURCE, GENERIC_SCENE_TITLES, GENERIC_SCENES, GENERIC_YEAR_DATA, type GenericSceneId } from './genericData';
import './genericYearView.css';

export const GenericYearView: React.FC = () => {
  const [index, setIndex] = useState(0);
  const scene = GENERIC_SCENES[index];
  const next = () => setIndex((value) => Math.min(GENERIC_SCENES.length - 1, value + 1));
  const prev = () => setIndex((value) => Math.max(0, value - 1));
  return (
    <main className="yif yif-generic" data-scene={scene} data-testid="yif-generic">
      <div className="yif__scrim" aria-hidden="true" />
      <div className="yif__progress-row" aria-label={`Scene ${index + 1} of ${GENERIC_SCENES.length}`}>
        <div className="yif__progress" aria-hidden="true"><span style={{ width: `${((index + 1) / GENERIC_SCENES.length) * 100}%` }} /></div>
        <span className="yif__count">{String(index + 1).padStart(2, '0')} / {String(GENERIC_SCENES.length).padStart(2, '0')}</span>
      </div>
      <section className={`yif-scene yif-scene--${scene}`} aria-labelledby="yif-generic-heading" key={scene}>
        {scene === 'cover' ? <Cover /> : null}
        {scene === 'tornadoes' ? <Tornadoes /> : null}
        {scene === 'biggest-days' ? <BiggestDays /> : null}
        {scene === 'other-reports' ? <OtherReports /> : null}
        {scene === 'community' ? <Community /> : null}
        {scene === 'nudge' ? <Nudge /> : null}
      </section>
      <footer className="yif__footer">
        <button className="yif-navbtn yif-navbtn--ghost" type="button" onClick={prev} disabled={index === 0} aria-label="Previous scene">←</button>
        <div className="yif__dots" role="group" aria-label="Scenes">
          {GENERIC_SCENES.map((id, dotIndex) => <button key={id} className={`yif-dot${dotIndex === index ? ' is-active' : ''}`} type="button" aria-label={`Go to scene ${dotIndex + 1}: ${GENERIC_SCENE_TITLES[id]}`} aria-current={dotIndex === index ? 'step' : undefined} onClick={() => setIndex(dotIndex)}><span /></button>)}
        </div>
        <button className="yif-navbtn yif-navbtn--primary" type="button" onClick={next} disabled={index === GENERIC_SCENES.length - 1} aria-label={index === GENERIC_SCENES.length - 1 ? 'End of recap' : 'Next scene'}>→</button>
      </footer>
    </main>
  );
};

function SourceLine() { return <p className="yif-generic__source">{GENERIC_REPORT_SOURCE}</p>; }
function Cover() { return <div className="yif-generic__cover"><p className="yif-eyebrow">A year of storms, tallied</p><h1 id="yif-generic-heading" className="yif-title yif-title--hero">2026 <span>in weather</span></h1><div className="yif-generic__rule" /><p className="yif-lede">The year is still unfolding.</p></div>; }
function Tornadoes() {
  const max = Math.max(...GENERIC_YEAR_DATA.monthlyTornadoReports);
  return <div className="yif-generic__content"><p className="yif-eyebrow">January 1 – December 19</p><h1 id="yif-generic-heading" className="yif-title yif-title--display">Tornado reports so far</h1><p className="yif-generic__hero-number">{GENERIC_YEAR_DATA.tornadoReports.toLocaleString()} <span>preliminary reports</span></p><div className="yif-generic__chart" role="img" aria-label={`Monthly tornado reports, January through December: ${GENERIC_YEAR_DATA.monthlyTornadoReports.join(', ')}`}>
    {GENERIC_YEAR_DATA.monthlyTornadoReports.map((count, i) => <div className="yif-generic__bar-col" key={i}><span className="yif-generic__bar-count">{count}</span><div className="yif-generic__bar-track"><div className={`yif-generic__bar${count === max ? ' is-peak' : ''}`} style={{ height: `${Math.max(5, count / max * 100)}%` }} /></div><span>{['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][i]}</span></div>)}
  </div><SourceLine /></div>;
}
function BiggestDays() { return <div className="yif-generic__content"><p className="yif-eyebrow">The five busiest days</p><h1 id="yif-generic-heading" className="yif-title yif-title--display">Biggest days by tornado reports</h1><ol className="yif-generic__days">{GENERIC_YEAR_DATA.biggestDays.map(({ date, count }, i) => <li key={date}><span className="yif-generic__rank">0{i + 1}</span><strong>{date}</strong><span className="yif-generic__day-count">{count}<small> reports</small></span></li>)}</ol><SourceLine /></div>; }
function OtherReports() { return <div className="yif-generic__content"><p className="yif-eyebrow">Across the same reporting period</p><h1 id="yif-generic-heading" className="yif-title yif-title--display">Also reported</h1><div className="yif-generic__report-grid"><article><strong>21,512</strong><span>wind reports</span></article><article><strong>5,206</strong><span>hail reports</span></article></div><SourceLine /></div>; }
const communityTotals: ReadonlyArray<[string, number]> = [
  ['Forecasters', GENERIC_YEAR_DATA.community.forecasters],
  ['Forecasts', GENERIC_YEAR_DATA.community.forecasts],
  ['Discussions', GENERIC_YEAR_DATA.community.discussions],
  ['Verification sessions', GENERIC_YEAR_DATA.community.verificationSessions],
];
function Community() { return <div className="yif-generic__content"><p className="yif-eyebrow">Lifetime totals · as of {GENERIC_YEAR_DATA.communityAsOf}</p><h1 id="yif-generic-heading" className="yif-title yif-title--display">The GFC community so far</h1><dl className="yif-generic__community">{communityTotals.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value.toLocaleString()}</dd></div>)}</dl><p className="yif-footnote">Forecasters are accounts with at least one saved forecast. Counts cover signed-in accounts.</p></div>; }
function Nudge() { return <div className="yif-generic__nudge"><p className="yif-eyebrow">Your forecast year</p><h1 id="yif-generic-heading" className="yif-title yif-title--display">Make the next one yours.</h1><p className="yif-lede">Sign in, or start making forecasts, to get your own year in forecasting.</p><div><a className="yif-btn" href="/account">Sign in</a><a className="yif-btn yif-btn--ghost" href="/forecast">Make a forecast</a></div></div>; }

export const genericSceneOrder = (): readonly GenericSceneId[] => GENERIC_SCENES;
