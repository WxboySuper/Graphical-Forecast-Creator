import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Feature, FeatureCollection, Geometry, Position } from 'geojson';
import brandLockup from '../../../marketing/src/assets/brand-lockup.png';
import { DENSE_FIXTURE, MONTHS, SPARSE_FIXTURE, getForecasterTitle, type Hazard, type YearFixture } from './fixtures';
import './yearInForecasting.css';

type Voice = 'discussion' | 'playful';
type SceneId = 'opening' | 'activity' | 'hazard' | 'rhythm' | 'season' | 'shift' | 'grading' | 'title' | 'card';
type Scene = { id: SceneId; eyebrow: string; title: string; description: string };
type StateFeatureCollection = FeatureCollection<Geometry | null, { name?: string }>;

const HAZARDS: Hazard[] = ['Hail', 'Wind', 'Tornado'];
const EARLY_MONTHS = [0, 1, 2, 3, 4, 5];
const LATE_MONTHS = [6, 7, 8, 9, 10, 11];

const COPY: Record<Voice, Record<SceneId, { title: string; body: string }>> = {
  discussion: {
    opening: { title: 'A year in motion.', body: 'Your 2026 forecast record is ready. The signal is in how your attention moved as the season changed.' },
    activity: { title: 'The year, at a glance.', body: 'A steady cadence took shape as spring approached, with another period of activity during the convective season.' },
    hazard: { title: 'First, a forecast question.', body: 'Which hazard appeared most often in your outlooks? Make a call before the distribution is revealed.' },
    rhythm: { title: 'Spring carried the peak.', body: 'Forecast activity reached its maximum in May, with a secondary increase in June.' },
    season: { title: 'March through June.', body: 'This is the convective-season window used for this recap. It is a labelled placeholder, not a formal season definition.' },
    shift: { title: 'Your focus shifted north, then returned.', body: 'The monthly centers summarize where your forecast areas were centered. They are coarse points, not polygon boundaries.' },
    grading: { title: 'A strong day in the archive.', body: 'The best recorded grade was A- on May 19 for hail. This highlights one graded forecast, not overall skill.' },
    title: { title: 'Your year in one phrase.', body: 'This title follows the pattern in your own record. It describes what you forecast, not how accurately you forecast it.' },
    card: { title: 'Keep a card from the year.', body: 'A shareable snapshot of your record. Choose a story or post size and save the PNG.' },
  },
  playful: {
    opening: { title: 'The year moved. So did your map.', body: 'Let’s rewind your 2026 forecast trail. No leaderboard, no made-up superpowers, just the year you actually had.' },
    activity: { title: 'You kept showing up.', body: 'The calendar got busy when spring rolled in. May took the top spot and June was right behind it.' },
    hazard: { title: 'Quick guess: what did you watch most?', body: 'Pick the hazard you think appeared most in your forecasts. Your forecast history has the answer.' },
    rhythm: { title: 'May was your forecast month.', body: 'Spring took the mic. The rest of the calendar still got a few lines in.' },
    season: { title: 'March to June: the busy stretch.', body: 'That is our convective-season placeholder for this recap. The atmosphere did not sign off on the calendar label.' },
    shift: { title: 'Your focus took a northern detour.', body: 'Each dot is a coarse center from your forecast areas. Think pin on a map, not a reconstructed polygon.' },
    grading: { title: 'One day gets the frame.', body: 'May 19 earned your top grade. A good day to keep, without pretending one grade tells the whole story.' },
    title: { title: 'Your 2026 forecaster type.', body: 'A small label for the pattern in your own data. It cannot tell us your skill, and it does not try.' },
    card: { title: 'Take your year with you.', body: 'Your own GFC year, ready to share. Choose a story or post card and save the PNG.' },
  },
};

const averageCenter = (fixture: YearFixture, monthIndexes: number[]) => {
  const points = monthIndexes.map((index) => fixture.focus?.[index]).filter((point): point is NonNullable<typeof point> => Boolean(point));
  if (!points.length) return null;
  return points.reduce((center, point) => ({ lat: center.lat + point.lat / points.length, lon: center.lon + point.lon / points.length }), { lat: 0, lon: 0 });
};

const project = (position: Position) => ({ x: ((position[0] + 126) / 61) * 1000, y: ((51 - position[1]) / 29) * 560 });

const ringToPath = (ring: Position[]) => ring.map((position, index) => {
    const point = project(position);
    return `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)},${point.y.toFixed(1)}`;
  }).join(' ') + ' Z';

const pathsForGeometry = (geometry: Geometry | null): string[] => {
  if (!geometry) return [];
  if (geometry.type === 'GeometryCollection') return geometry.geometries.flatMap(pathsForGeometry);
  if (geometry.type === 'Polygon') return geometry.coordinates.map(ringToPath);
  if (geometry.type === 'MultiPolygon') return geometry.coordinates.flatMap((polygon) => polygon.map(ringToPath));
  if (geometry.type === 'LineString') return [ringToPath(geometry.coordinates)];
  if (geometry.type === 'MultiLineString') return geometry.coordinates.map(ringToPath);
  return [];
};

const focusLine = (fixture: YearFixture) => fixture.focus?.map((point, index) => {
  const projected = project([point.lon, point.lat]);
  return `${index ? 'L' : 'M'}${projected.x.toFixed(1)},${projected.y.toFixed(1)}`;
}).join(' ') ?? '';

const getFixture = () => new URLSearchParams(window.location.search).get('data') === 'sparse' ? SPARSE_FIXTURE : DENSE_FIXTURE;

const getInitialVoice = (): Voice => new URLSearchParams(window.location.search).get('voice') === 'discussion' ? 'discussion' : 'playful';

const buildScenes = (fixture: YearFixture): Scene[] => {
  const scenes: Scene[] = [
    { id: 'opening', eyebrow: 'GFC · YEAR IN FORECASTING', title: 'SHIFT', description: 'The year did not stand still. Neither did your attention.' },
    { id: 'activity', eyebrow: 'THE YEAR', title: 'Your year in motion', description: 'A few numbers set the pace before we look at where the forecast went.' },
  ];
  if (fixture.hazardMix) scenes.push({ id: 'hazard', eyebrow: 'MAKE A CALL', title: 'Which hazard led?', description: 'Tap your guess. We will reveal the mix after you commit.' });
  scenes.push(
    { id: 'rhythm', eyebrow: 'MONTH BY MONTH', title: 'A rhythm takes shape', description: 'The bars show forecasts created in each month of 2026.' },
    { id: 'season', eyebrow: 'CONVECTIVE SEASON · PLACEHOLDER', title: 'March to June', description: 'A simple seasonal window, shown as a labelled placeholder.' },
  );
  if (fixture.focus?.length) scenes.push({ id: 'shift', eyebrow: 'FOCUS SHIFT', title: 'Pull the layers apart', description: 'Early and late-year centers sit on the same real state map. Drag to compare them.' });
  if (fixture.gradedForecasts > 0 && fixture.bestGradedDay) scenes.push({ id: 'grading', eyebrow: 'VERIFICATION', title: 'One day stands out', description: 'A single best day from your graded forecasts.' });
  scenes.push(
    { id: 'title', eyebrow: 'YOUR TITLE', title: 'A pattern, in a phrase', description: 'Built from your activity and hazard mix. It makes no claim about forecast skill.' },
    { id: 'card', eyebrow: 'YOUR SHARE CARD', title: 'A piece of your year to keep', description: 'Choose a card size and save the PNG.' },
  );
  return scenes;
};

const formatDate = (date: string) => date;

export const YearInForecastingPage = () => {
  const fixture = useMemo(getFixture, []);
  const [voice, setVoice] = useState<Voice>(getInitialVoice);
  const [review, setReview] = useState(() => new URLSearchParams(window.location.search).get('review') === '1');
  const [sceneIndex, setSceneIndex] = useState(0);
  const [guess, setGuess] = useState<Hazard | null>(null);
  const [pull, setPull] = useState(35);
  const [states, setStates] = useState<Feature<Geometry | null, { name?: string }>[]>([]);
  const [exportState, setExportState] = useState<'idle' | 'story' | 'post' | 'error'>('idle');
  const [exportError, setExportError] = useState('');
  const [cardFormat, setCardFormat] = useState<'story' | 'post'>('story');
  const cardRef = useRef<HTMLDivElement>(null);
  const sceneRefs = useRef<Array<HTMLElement | null>>([]);
  const scenes = useMemo(() => buildScenes(fixture), [fixture]);
  const title = useMemo(() => getForecasterTitle(fixture), [fixture]);
  const leadingHazard = fixture.hazardMix
    ? (Object.entries(fixture.hazardMix).sort((a, b) => b[1] - a[1])[0] as [Hazard, number])[0]
    : null;
  const monthMaximum = Math.max(...fixture.byMonth, 1);
  const earlyCenter = averageCenter(fixture, EARLY_MONTHS);
  const lateCenter = averageCenter(fixture, LATE_MONTHS);
  const separation = (pull - 35) * 0.46;

  useEffect(() => {
    const controller = new AbortController();
    fetch('/geodata/us-states.json', { signal: controller.signal })
      .then((response) => response.ok ? response.json() as Promise<StateFeatureCollection> : Promise.reject(new Error('State boundary data could not be loaded.')))
      .then((collection) => setStates(collection.features))
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setStates([]);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.set('voice', voice);
    if (fixture.kind === 'sparse') params.set('data', 'sparse');
    else params.delete('data');
    if (review) params.set('review', '1');
    else params.delete('review');
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?${params.toString()}`);
  }, [fixture.kind, review, voice]);

  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          const index = sceneRefs.current.indexOf(entry.target as HTMLElement);
          if (index >= 0) setSceneIndex(index);
        }
      });
    }, { threshold: 0.55 });
    sceneRefs.current.forEach((element) => element && observer.observe(element));
    return () => observer.disconnect();
  }, [scenes.length]);

  const goToScene = useCallback((index: number) => {
    const next = Math.max(0, Math.min(scenes.length - 1, index));
    sceneRefs.current[next]?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
  }, [scenes.length]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLButtonElement || event.target instanceof HTMLSelectElement) return;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        event.preventDefault();
        goToScene(sceneIndex + 1);
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        event.preventDefault();
        goToScene(sceneIndex - 1);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [goToScene, sceneIndex]);

  const setQuery = (name: string, value: string | null) => {
    const params = new URLSearchParams(window.location.search);
    if (value) params.set(name, value);
    else params.delete(name);
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${params.size ? `?${params}` : ''}`);
  };

  const downloadCard = async (format: 'story' | 'post') => {
    setCardFormat(format);
    setExportState(format);
    setExportError('');
    try {
      const { default: html2canvas } = await import('html2canvas');
      const node = cardRef.current;
      if (!node) throw new Error('The share card is not ready.');
      const canvas = await html2canvas(node, { backgroundColor: null, scale: 1, useCORS: true, width: 1080, height: format === 'story' ? 1920 : 1350, logging: false });
      const anchor = document.createElement('a');
      anchor.download = `gfc-year-in-forecasting-2026-${format}.png`;
      anchor.href = canvas.toDataURL('image/png');
      anchor.click();
      setExportState('idle');
    } catch (error) {
      setExportState('error');
      setExportError(error instanceof Error ? error.message : 'Could not export the share card.');
    }
  };

  const touchStart = useRef<number | null>(null);
  const displayCopy = COPY[voice];

  return (
    <div className="yif-shell" style={{ '--yif-pull': `${separation}px` } as React.CSSProperties}>
      <header className="yif-chrome">
        <a className="yif-wordmark" href="/" aria-label="GFC home"><span className="yif-cloud-mark" style={{ backgroundImage: `url(${brandLockup})` }} /> <span>YEAR IN FORECASTING <b>2026</b></span></a>
        <div className="yif-chrome-actions">
          <div className="yif-voice" role="group" aria-label="Narration voice">
            <button type="button" aria-pressed={voice === 'discussion'} onClick={() => { setVoice('discussion'); setQuery('voice', 'discussion'); }}>Discussion</button>
            <button type="button" aria-pressed={voice === 'playful'} onClick={() => { setVoice('playful'); setQuery('voice', 'playful'); }}>Playful</button>
          </div>
          <a className="yif-skip" href="#yif-card">Skip to my card <span aria-hidden="true">↘</span></a>
          <button className="yif-review-toggle" type="button" aria-pressed={review} onClick={() => { setReview((value) => !value); setQuery('review', review ? null : '1'); }}>Review {review ? 'on' : 'off'}</button>
        </div>
      </header>

      <div className="yif-progress" aria-label={`Scene ${sceneIndex + 1} of ${scenes.length}`}>
        <div className="yif-progress-track"><span style={{ width: `${((sceneIndex + 1) / scenes.length) * 100}%` }} /></div>
        <span>{String(sceneIndex + 1).padStart(2, '0')} <i>/</i> {String(scenes.length).padStart(2, '0')}</span>
      </div>

      <div className="yif-scenes" onTouchStart={(event) => { touchStart.current = event.touches[0]?.clientX ?? null; }} onTouchEnd={(event) => {
        if (touchStart.current === null) return;
        const delta = event.changedTouches[0]?.clientX - touchStart.current;
        if (Math.abs(delta) > 48) goToScene(sceneIndex + (delta < 0 ? 1 : -1));
        touchStart.current = null;
      }}>
        {scenes.map((scene, index) => {
          const copy = displayCopy[scene.id];
          return (
            <section id={scene.id === 'card' ? 'yif-card' : undefined} key={scene.id} className={`yif-scene yif-scene--${scene.id}`} ref={(element) => { sceneRefs.current[index] = element; }} aria-labelledby={`yif-${scene.id}-title`}>
              {scene.id === 'opening' ? (
                <div className="yif-opening-card">
                  <div className="yif-opening-orbit yif-orbit-one" /><div className="yif-opening-orbit yif-orbit-two" />
                  <p className="yif-eyebrow">{scene.eyebrow}</p>
                  <h1 id="yif-opening-title">SHIFT<span className="yif-shift-asterisk">✳</span></h1>
                  <p className="yif-opening-subtitle">2026, in forecasts</p>
                  <p className="yif-opening-body">{displayCopy.opening.body}</p>
                  <div className="yif-opening-foot"><span>GFC</span><span>12 MONTHS · YOUR RECORD</span><span>SCROLL TO BEGIN ↓</span></div>
                </div>
              ) : (
                <div className="yif-scene-inner">
                  <div className="yif-scene-copy">
                    <p className="yif-eyebrow">{scene.eyebrow}</p>
                    <h2 id={`yif-${scene.id}-title`}>{scene.id === 'hazard' && !guess ? scene.title : copy.title}</h2>
                    <p>{scene.id === 'hazard' && !guess ? scene.description : copy.body}</p>
                  </div>

                  {scene.id === 'activity' && <div className="yif-activity-grid" aria-label="Year summary">
                    <div className="yif-activity-large"><span className="yif-stat-number">{fixture.forecasts}</span><span className="yif-stat-label">forecasts made</span><span className="yif-stat-note">{fixture.forecastDays} forecast days</span></div>
                    <div className="yif-activity-small"><span className="yif-stat-number">{fixture.longestStreak}</span><span className="yif-stat-label">day streak</span><span className="yif-stat-note">longest run</span></div>
                    {fixture.gradedForecasts > 0 && <div className="yif-activity-small yif-activity-graded"><span className="yif-stat-number">{fixture.gradedForecasts}</span><span className="yif-stat-label">graded forecasts</span><span className="yif-stat-note">separate from total</span></div>}
                  </div>}

                  {scene.id === 'hazard' && fixture.hazardMix && <div className="yif-hazard-quiz">
                    {!guess ? <div className="yif-hazard-options">{HAZARDS.map((hazard) => <button key={hazard} type="button" onClick={() => setGuess(hazard)}>{hazard}<span>→</span></button>)}</div> : <div className="yif-hazard-reveal" aria-live="polite">
                      <div className="yif-hazard-reveal-title"><span className="yif-reveal-badge">REVEAL</span><strong>{guess === leadingHazard ? 'You called it.' : `It was ${leadingHazard?.toLowerCase() ?? 'not available'}.`}</strong><button type="button" onClick={() => setGuess(null)}>Try again</button></div>
                      {HAZARDS.map((hazard) => <div className="yif-hazard-row" key={hazard}><span>{hazard}</span><div className="yif-hazard-bar"><i style={{ width: `${fixture.hazardMix?.[hazard] ?? 0}%` }} /></div><b>{fixture.hazardMix?.[hazard] ?? 0}%</b></div>)}
                    </div>}
                  </div>}

                  {scene.id === 'rhythm' && <div className="yif-month-chart" role="img" aria-label={`Forecasts per month: ${fixture.byMonth.map((count, month) => `${MONTHS[month]} ${count}`).join(', ')}`}>
                    <div className="yif-chart-bars">{fixture.byMonth.map((count, month) => <div className={`yif-month ${count === monthMaximum ? 'is-peak' : ''} ${count === 0 ? 'is-empty' : ''}`} key={MONTHS[month]} title={`${MONTHS[month]}: ${count} forecasts`}><span className="yif-month-value">{count || '·'}</span><i style={{ height: `${count ? Math.max(10, (count / monthMaximum) * 100) : 2}%` }} /><span className="yif-month-label">{MONTHS[month]}</span></div>)}</div>
                    <div className="yif-chart-caption"><span>JAN</span><span className="yif-chart-caption-line" /><span>DEC</span><b>{fixture.forecasts} total</b></div>
                    {fixture.kind === 'dense' && <p className="yif-chart-callout"><span>PEAK</span> May <b>·</b> {fixture.byMonth[4]} forecasts</p>}
                  </div>}

                  {scene.id === 'season' && <div className="yif-season-band">
                    <div className="yif-season-label"><span>CONVECTIVE SEASON</span><strong>Mar <i>→</i> Jun</strong></div>
                    <div className="yif-season-months">{[2, 3, 4, 5].map((month) => <div key={MONTHS[month]} className={fixture.byMonth[month] ? 'has-forecast' : ''}><span>{MONTHS[month]}</span><b>{fixture.byMonth[month]}</b><small>{fixture.byMonth[month] === 1 ? 'forecast' : 'forecasts'}</small></div>)}</div>
                    <p><span aria-hidden="true">✳</span> {fixture.byMonth.slice(2, 6).reduce((sum, count) => sum + count, 0)} forecasts in this four-month window</p>
                  </div>}

                  {scene.id === 'shift' && fixture.focus && <div className="yif-shift-workspace">
                    <div className="yif-map" role="img" aria-label="Real map of United States state boundaries with monthly coarse forecast focus centers">
                      <svg viewBox="0 0 1000 560" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
                        <defs><linearGradient id="yifMapFill" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="#dceaf0"/><stop offset="1" stopColor="#f1f5f4"/></linearGradient><pattern id="yifMapGrid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#9ab5bd" strokeOpacity=".16" strokeWidth="1"/></pattern></defs>
                        <rect width="1000" height="560" fill="url(#yifMapFill)"/><rect width="1000" height="560" fill="url(#yifMapGrid)"/>
                        {states.map((feature, featureIndex) => pathsForGeometry(feature.geometry).map((path, pathIndex) => <path key={`${featureIndex}-${pathIndex}`} d={path} className="yif-state-boundary" />))}
                        {fixture.focus.map((point, monthIndex) => { const p = project([point.lon, point.lat]); return <g key={point.month} className={`yif-focus-dot ${monthIndex === 0 ? 'is-early' : monthIndex === 6 ? 'is-late' : ''}`}><circle cx={p.x} cy={p.y} r={monthIndex === 0 || monthIndex === 6 ? 10 : 4} /><circle cx={p.x} cy={p.y} r={monthIndex === 0 || monthIndex === 6 ? 3 : 1.5} className="yif-focus-dot-core" /></g>; })}
                        {fixture.focus.length > 1 && <path className="yif-focus-track" d={focusLine(fixture)} />}
                        {earlyCenter && lateCenter && <><circle cx={project([earlyCenter.lon, earlyCenter.lat]).x} cy={project([earlyCenter.lon, earlyCenter.lat]).y} r="20" className="yif-mean-ring yif-mean-early"/><circle cx={project([lateCenter.lon, lateCenter.lat]).x} cy={project([lateCenter.lon, lateCenter.lat]).y} r="20" className="yif-mean-ring yif-mean-late"/></>}
                      </svg>
                      <div className="yif-map-label yif-map-label--early" style={{ transform: `translateX(calc(-50% - ${separation}px))` }}><span>JAN–JUN</span><b>Early-year center</b></div>
                      <div className="yif-map-label yif-map-label--late" style={{ transform: `translateX(calc(-50% + ${separation}px))` }}><span>JUL–DEC</span><b>Late-year center</b></div>
                      <div className="yif-map-legend"><span><i className="yif-legend-dot" />Monthly focus center</span><span><i className="yif-legend-ring" />Half-year average</span></div>
                      {states.length === 0 && <p className="yif-map-fallback">State boundaries could not be loaded. The centers are still listed below.</p>}
                    </div>
                    <label className="yif-pull-control"><span>OVERLAID</span><input type="range" min="0" max="100" value={pull} onChange={(event) => setPull(Number(event.target.value))} aria-label="Pull early and late year map labels apart"/><span>PULLED APART</span><b>{pull}%</b></label>
                    <div className="yif-center-caption"><span>Early year <b>{earlyCenter?.lat.toFixed(1)}°N, {Math.abs(earlyCenter?.lon ?? 0).toFixed(1)}°W</b></span><span>Late year <b>{lateCenter?.lat.toFixed(1)}°N, {Math.abs(lateCenter?.lon ?? 0).toFixed(1)}°W</b></span></div>
                    <p className="yif-map-note">Points are rough centers from your forecast areas, not boundaries or event locations.</p>
                  </div>}

                  {scene.id === 'grading' && fixture.bestGradedDay && <div className="yif-grade-feature"><div><span>BEST GRADED DAY</span><strong>{formatDate(fixture.bestGradedDay.date)}</strong><small>2026 · {fixture.bestGradedDay.hazard}</small></div><div className="yif-grade-stamp"><small>GRADE</small><strong>{fixture.bestGradedDay.grade}</strong><span>IN YOUR RECORD</span></div></div>}

                  {scene.id === 'title' && <div className="yif-type-stage">
                    <div className="yif-type-lockup"><span>YOUR 2026 TYPE</span><strong>{title.title}</strong><i>By the data, not by a score.</i><p>{title.reason}</p></div>
                  </div>}

                  {scene.id === 'card' && <div className="yif-title-stage">
                    <div className={`yif-card-preview yif-card-preview--${cardFormat}`} aria-label={`Share card preview, ${cardFormat} format`}>
                      <div className="yif-card-preview-grid" />
                      <div className="yif-card-preview-brand"><span className="yif-preview-cloud" style={{ backgroundImage: `url(${brandLockup})` }} /> GFC <i>·</i> gfcweather.com</div>
                      <div className="yif-card-preview-heading"><small>YOUR YEAR IN FORECASTING</small><strong>SHIFT</strong><span>2026</span></div>
                      <div className="yif-card-preview-rule"><i /> ✳ <i /></div>
                      <div className="yif-card-preview-type"><small>YOUR FORECASTER TYPE</small><b>{title.title}</b><span>{title.reason}</span></div>
                      <div className="yif-card-preview-stats"><div><b>{fixture.forecasts}</b><small>forecasts</small></div><div><b>{fixture.forecastDays}</b><small>forecast days</small></div><div><b>{fixture.longestStreak}</b><small>day streak</small></div></div>
                      {fixture.bestGradedDay && <div className="yif-card-preview-best"><small>BEST GRADED DAY</small><b>{fixture.bestGradedDay.date} · {fixture.bestGradedDay.grade}</b></div>}
                      <div className="yif-card-preview-footer">FORECASTS ARE A PRACTICE <b>gfcweather.com</b></div>
                    </div>
                    <div className="yif-share-actions">
                      <p>Take a small piece of your year with you.</p>
                      <div className="yif-format-toggle" role="group" aria-label="Share card format"><button type="button" aria-pressed={cardFormat === 'story'} onClick={() => setCardFormat('story')}>Story 9:16</button><button type="button" aria-pressed={cardFormat === 'post'} onClick={() => setCardFormat('post')}>Post 4:5</button></div>
                      <button type="button" onClick={() => void downloadCard('story')} disabled={exportState === 'story' || exportState === 'post'}>{exportState === 'story' ? 'Making story…' : 'Download story PNG · 1080 × 1920'}</button>
                      <button type="button" className="yif-share-secondary" onClick={() => void downloadCard('post')} disabled={exportState === 'story' || exportState === 'post'}>{exportState === 'post' ? 'Making post…' : 'Download post PNG · 1080 × 1350'}</button>
                      {exportError && <p className="yif-export-error" role="alert">{exportError}</p>}
                    </div>
                  </div>}

                  {review && <aside className="yif-review-note"><b>REVIEW</b><span>{scene.id === 'shift' ? 'All plotted centers use the supplied monthly coordinates and state outlines come from the app’s existing public US-states GeoJSON.' : scene.id === 'title' ? title.reason : `${fixture.kind} fixture · ${scene.id} scene · ${voice} voice`}</span></aside>}
                </div>
              )}
            </section>
          );
        })}
      </div>

      <nav className="yif-bottom-nav" aria-label="Story navigation">
        <button type="button" onClick={() => goToScene(sceneIndex - 1)} disabled={sceneIndex === 0} aria-label="Previous scene">←</button>
        <div className="yif-dots">{scenes.map((scene, index) => <button key={scene.id} type="button" aria-label={`Go to scene ${index + 1}: ${scene.eyebrow}`} aria-current={sceneIndex === index ? 'step' : undefined} onClick={() => goToScene(index)} />)}</div>
        <button type="button" onClick={() => goToScene(sceneIndex + 1)} disabled={sceneIndex === scenes.length - 1} aria-label="Next scene">→</button>
      </nav>

      <div className={`yif-export-card yif-export-card--${cardFormat}`} ref={cardRef} aria-hidden="true">
        <div className="yif-export-grain" />
        <div className="yif-export-brand"><span className="yif-export-mark" style={{ backgroundImage: `url(${brandLockup})` }} /><span>GFC <i>·</i> gfcweather.com</span></div>
        <div className="yif-export-title"><span>YOUR YEAR IN FORECASTING</span><strong>SHIFT</strong><i>2026</i></div>
        <div className="yif-export-divider"><span /><b>✳</b><span /></div>
        <div className="yif-export-type"><small>YOUR FORECASTER TYPE</small><strong>{title.title}</strong><p>{title.reason}</p></div>
        <div className="yif-export-stats"><div><b>{fixture.forecasts}</b><span>forecasts</span></div><div><b>{fixture.forecastDays}</b><span>forecast days</span></div><div><b>{fixture.longestStreak}</b><span>day streak</span></div></div>
        {fixture.bestGradedDay && <div className="yif-export-best"><span>BEST GRADED DAY</span><b>{fixture.bestGradedDay.date} · {fixture.bestGradedDay.grade}</b><small>{fixture.bestGradedDay.hazard}</small></div>}
        <div className="yif-export-footer"><span>FORECASTS ARE A PRACTICE</span><b>gfcweather.com</b><span>2026 / {fixture.kind === 'dense' ? 'FULL YEAR' : 'EARLY RECORD'}</span></div>
      </div>
    </div>
  );
};

export default YearInForecastingPage;
