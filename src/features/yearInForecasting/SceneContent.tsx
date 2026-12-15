import { forwardRef } from 'react';
import type { ReactNode } from 'react';
import type { Feature, Geometry, Position } from 'geojson';
import { Cloud } from 'lucide-react';
import { MONTHS, type Hazard, type YearFixture } from './fixtures';
import { ShiftWordmark } from './ShiftWordmark';

export type SceneId = 'opening' | 'activity' | 'hazard' | 'rhythm' | 'season' | 'shift' | 'grading' | 'title' | 'card';
export type Scene = { id: SceneId; eyebrow: string; title: string; description: string };
export type SceneCopy = { title: string; body: string };
type StateGeometry = Feature<Geometry | null, { name?: string }>;

const HAZARDS: Hazard[] = ['Hail', 'Wind', 'Tornado'];

export type SceneProps = {
  fixture: YearFixture;
  copy: SceneCopy;
  title: { title: string; reason: string };
  guess: Hazard | null;
  setGuess: (value: Hazard | null) => void;
  leadingHazard: Hazard | null;
  monthMaximum: number;
  pull: number;
  setPull: (value: number) => void;
  separation: number;
  states: StateGeometry[];
  earlyCenter: { lat: number; lon: number } | null;
  lateCenter: { lat: number; lon: number } | null;
  voice: 'discussion' | 'playful';
  review: boolean;
  cardFormat: 'story' | 'post';
  setCardFormat: (value: 'story' | 'post') => void;
  exportState: 'idle' | 'story' | 'post' | 'error';
  exportError: string;
  downloadCard: (format: 'story' | 'post') => void;
};

/** Projects a longitude and latitude into the recap map viewBox.
 * @param lon Longitude in degrees.
 * @param lat Latitude in degrees.
 * @returns Coordinates in the 1000 by 560 SVG viewBox.
 */
const project = (lon: number, lat: number) => ({ x: ((lon + 126) / 61) * 1000, y: ((51 - lat) / 29) * 560 });

/** Uses the Cloud icon and square treatment from GFC's navbar brand. */
export const GfcBrandMark = ({ exportMark = false }: { exportMark?: boolean }) => (
  <span className={exportMark ? 'app-navbar__brandMark yif-gfc-mark yif-gfc-mark--export' : 'app-navbar__brandMark yif-gfc-mark'} aria-label="GFC">
    <Cloud aria-hidden="true" />
  </span>
);

/** Converts one GeoJSON ring into an SVG path. */
const ringToPath = (ring: Position[]) => ring.map((position, index) => {
  const point = project(position[0], position[1]);
  return `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)},${point.y.toFixed(1)}`;
}).join(' ') + ' Z';

/** Converts supported GeoJSON geometries into paths for the state maps. */
const pathsForGeometry = (geometry: Geometry | null): string[] => {
  if (!geometry) return [];
  if (geometry.type === 'GeometryCollection') return geometry.geometries.flatMap(pathsForGeometry);
  if (geometry.type === 'Polygon') return geometry.coordinates.map(ringToPath);
  if (geometry.type === 'MultiPolygon') return geometry.coordinates.flatMap((polygon) => polygon.map(ringToPath));
  if (geometry.type === 'LineString') return [ringToPath(geometry.coordinates)];
  if (geometry.type === 'MultiLineString') return geometry.coordinates.map(ringToPath);
  return [];
};

/** Renders the title card and the opening copy for the active voice. */
const OpeningScene = ({ scene, copy }: SceneProps & { scene: Scene }) => (
  <div className="yif-opening-card">
    <div className="yif-opening-fault" aria-hidden="true"><i /><i /><b /></div>
    <div className="yif-opening-brand"><GfcBrandMark /> <span>GFC <i>×</i> YEAR IN FORECASTING</span></div>
    <p className="yif-eyebrow">{scene.eyebrow}</p><h1 id="yif-opening-title"><ShiftWordmark /></h1>
    <p className="yif-opening-subtitle">2026, in forecasts</p><p className="yif-opening-body">{copy.body}</p>
    <div className="yif-opening-foot"><span>GFC</span><span>12 MONTHS · YOUR RECORD</span><span>SCROLL TO BEGIN ↓</span></div>
  </div>
);

/** Summarizes forecast counts and the longest recorded streak. */
const ActivityScene = ({ fixture }: SceneProps) => (
  <div className="yif-activity-grid" aria-label="Year summary">
    <div className="yif-activity-large"><span className="yif-stat-number">{fixture.forecasts}</span><span className="yif-stat-label">forecasts made</span><span className="yif-stat-note">{fixture.forecastDays} forecast days</span></div>
    <div className="yif-activity-small"><span className="yif-stat-number">{fixture.longestStreak}</span><span className="yif-stat-label">day streak</span><span className="yif-stat-note">longest run</span></div>
    {fixture.gradedForecasts > 0 && <div className="yif-activity-small yif-activity-graded"><span className="yif-stat-number">{fixture.gradedForecasts}</span><span className="yif-stat-label">graded forecasts</span><span className="yif-stat-note">separate from total</span></div>}
  </div>
);

/** Lets users guess the leading hazard before revealing the distribution. */
const HazardScene = ({ guess, setGuess, leadingHazard, fixture }: SceneProps) => (
  <div className="yif-hazard-quiz">
    {!guess ? <div className="yif-hazard-options">{HAZARDS.map((hazard) => <button key={hazard} type="button" onClick={() => setGuess(hazard)}>{hazard}<span>→</span></button>)}</div> : (
      <div className="yif-hazard-reveal" aria-live="polite">
        <div className="yif-hazard-reveal-title"><span className="yif-reveal-badge">REVEAL</span><strong>{guess === leadingHazard ? 'You called it.' : `It was ${leadingHazard?.toLowerCase() ?? 'not available'}.`}</strong><button type="button" onClick={() => setGuess(null)}>Try again</button></div>
        {HAZARDS.map((hazard) => <div className="yif-hazard-row" key={hazard}><span>{hazard}</span><div className="yif-hazard-bar"><i style={{ width: `${fixture.hazardMix?.[hazard] ?? 0}%` }} /></div><b>{fixture.hazardMix?.[hazard] ?? 0}%</b></div>)}
      </div>
    )}
  </div>
);

/** Draws the fixture's forecast counts across the calendar year. */
const RhythmScene = ({ fixture, monthMaximum }: SceneProps) => (
  <div className="yif-month-chart" role="img" aria-label={`Forecasts per month: ${fixture.byMonth.map((count, month) => `${MONTHS[month]} ${count}`).join(', ')}`}>
    <div className="yif-chart-bars">{fixture.byMonth.map((count, month) => <div className={`yif-month ${count === monthMaximum ? 'is-peak' : ''} ${count === 0 ? 'is-empty' : ''}`} key={MONTHS[month]} title={`${MONTHS[month]}: ${count} forecasts`}><span className="yif-month-value">{count || '·'}</span><i style={{ height: `${count ? Math.max(10, (count / monthMaximum) * 100) : 2}%` }} /><span className="yif-month-label">{MONTHS[month]}</span></div>)}</div>
    <div className="yif-chart-caption"><span>JAN</span><span className="yif-chart-caption-line" /><span>DEC</span><b>{fixture.forecasts} total</b></div>
    {fixture.kind === 'dense' && <p className="yif-chart-callout"><span>PEAK</span> May <b>·</b> {fixture.byMonth[4]} forecasts</p>}
  </div>
);

/** Shows the labelled March-through-June sample window. */
const SeasonScene = ({ fixture }: SceneProps) => (
  <div className="yif-season-band">
    <div className="yif-season-label"><span>CONVECTIVE SEASON</span><strong>Mar <i>→</i> Jun</strong></div>
    <div className="yif-season-months">{[2, 3, 4, 5].map((month) => <div key={MONTHS[month]} className={fixture.byMonth[month] ? 'has-forecast' : ''}><span>{MONTHS[month]}</span><b>{fixture.byMonth[month]}</b><small>{fixture.byMonth[month] === 1 ? 'forecast' : 'forecasts'}</small></div>)}</div>
    <p><span aria-hidden="true">✳</span> {fixture.byMonth.slice(2, 6).reduce((sum, count) => sum + count, 0)} forecasts in this four-month window</p>
  </div>
);

/** Plots the fixture's monthly coarse forecast-area centers. */
const FocusDots = ({ fixture }: SceneProps) => fixture.focus?.map((point, index) => {
  const projectedPoint = project(point.lon, point.lat);
  const isAnchor = index === 0 || index === 6;
  return <g key={point.month} className={`yif-focus-dot ${index < 6 ? 'is-early' : 'is-late'}`}><circle cx={projectedPoint.x} cy={projectedPoint.y} r={isAnchor ? 9 : 4} /><circle cx={projectedPoint.x} cy={projectedPoint.y} r={isAnchor ? 2.8 : 1.5} className="yif-focus-dot-core" /></g>;
}) ?? null;

/** Connects monthly centers in date order. */
const FocusTrack = ({ fixture }: SceneProps) => {
  const path = fixture.focus?.map((point, index) => {
    const projected = project(point.lon, point.lat);
    return `${index ? 'L' : 'M'}${projected.x.toFixed(1)},${projected.y.toFixed(1)}`;
  }).join(' ');
  return path ? <path className="yif-focus-track" d={path} /> : null;
};

/** Draws half-year averages and the lines that preserve their real positions. */
const HalfYearRings = ({ earlyCenter, lateCenter, separation }: SceneProps) => {
  if (!earlyCenter || !lateCenter) return null;
  const early = project(earlyCenter.lon, earlyCenter.lat);
  const late = project(lateCenter.lon, lateCenter.lat);
  const offset = separation * 1.25;
  const earlyX = early.x - offset;
  const lateX = late.x + offset;
  return <g className="yif-separated-means">
    {separation > 1 && <><line x1={early.x} y1={early.y} x2={earlyX} y2={early.y} className="yif-mean-connector yif-mean-connector--early"/><line x1={late.x} y1={late.y} x2={lateX} y2={late.y} className="yif-mean-connector yif-mean-connector--late"/></>}
    <circle cx={earlyX} cy={early.y} r="18" className="yif-mean-ring yif-mean-early"/><circle cx={lateX} cy={late.y} r="18" className="yif-mean-ring yif-mean-late"/>
    <circle cx={earlyX} cy={early.y} r="3" className="yif-mean-core yif-mean-core--early"/><circle cx={lateX} cy={late.y} r="3" className="yif-mean-core yif-mean-core--late"/>
  </g>;
};

/** Draws state outlines, monthly centers, and separated half-year averages. */
const MapSvg = (props: SceneProps) => (
  <svg viewBox="0 0 1000 560" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs><pattern id="yifMapGrid" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M48 0H0V48" fill="none" stroke="#4b3159" strokeOpacity=".08" strokeWidth="1"/></pattern></defs>
    <rect width="1000" height="560" className="yif-map-ground"/><rect width="1000" height="560" fill="url(#yifMapGrid)"/>
    {props.states.flatMap((feature) => pathsForGeometry(feature.geometry).map((path) => <path key={`${feature.properties?.name ?? 'state'}-${path}`} d={path} className="yif-state-boundary" />))}
    <FocusDots {...props} />{props.fixture.focus && props.fixture.focus.length > 1 && <FocusTrack {...props} />}<HalfYearRings {...props} />
  </svg>
);

/** Positions early and late labels around the center markers. */
const MapLabels = ({ separation }: SceneProps) => (
  <><div className="yif-map-label yif-map-label--early" style={{ transform: `translateX(calc(-50% - ${separation}px))` }}><span>JAN–JUN</span><b>Early-year center</b></div>
  <div className="yif-map-label yif-map-label--late" style={{ transform: `translateX(calc(-50% + ${separation}px))` }}><span>JUL–DEC</span><b>Late-year center</b></div>
  <div className="yif-map-legend"><span><i className="yif-legend-dot" />Monthly focus center</span><span><i className="yif-legend-ring" />Half-year average</span></div></>
);

/** Wraps the map drawing and labels in an accessible map region. */
const FocusMap = (props: SceneProps) => (
  <div className="yif-map" role="img" aria-label="Real map of United States state boundaries with monthly coarse forecast focus centers">
    <MapSvg {...props} /><MapLabels {...props} />
    {props.states.length === 0 && <p className="yif-map-fallback">State boundaries could not be loaded. The centers are still listed below.</p>}
  </div>
);

/** Renders the pull-apart control and its half-year coordinate readout. */
const ShiftScene = (props: SceneProps) => (
  <div className="yif-shift-workspace">
    <FocusMap {...props} />
    <label className="yif-pull-control"><span>OVERLAID</span><input type="range" min="0" max="100" value={props.pull} onChange={(event) => props.setPull(Number(event.target.value))} aria-label="Pull early and late year map labels apart"/><span>PULLED APART</span><b>{props.pull}%</b></label>
    <div className="yif-center-caption"><span>Early year <b>{props.earlyCenter?.lat.toFixed(1)}°N, {Math.abs(props.earlyCenter?.lon ?? 0).toFixed(1)}°W</b></span><span>Late year <b>{props.lateCenter?.lat.toFixed(1)}°N, {Math.abs(props.lateCenter?.lon ?? 0).toFixed(1)}°W</b></span></div>
    <p className="yif-map-note">Points are rough centers from your forecast areas, not boundaries or event locations.</p>
  </div>
);

/** Shows one best-graded forecast when the fixture has one. */
const GradingScene = ({ fixture }: SceneProps) => fixture.bestGradedDay ? (
  <div className="yif-grade-feature"><div><span>BEST GRADED DAY</span><strong>{fixture.bestGradedDay.date}</strong><small>2026 · {fixture.bestGradedDay.hazard}</small></div><div className="yif-grade-stamp"><small>GRADE</small><strong>{fixture.bestGradedDay.grade}</strong><span>IN YOUR RECORD</span></div></div>
) : null;

/** Presents the activity-based forecaster title and its explanation. */
const TitleScene = ({ title }: SceneProps) => (
  <div className="yif-type-stage"><div className="yif-type-lockup"><span>YOUR 2026 TYPE</span><strong>{title.title}</strong><i>By the data, not by a score.</i><p>{title.reason}</p></div></div>
);

/** Draws the real state map and adds monthly points only when supplied. */
const CardMap = ({ fixture, states }: Pick<SceneProps, 'fixture' | 'states'>) => (
  <div className="yif-card-map">
    <svg viewBox="0 0 1000 560" role="img" aria-label="United States state boundaries and monthly focus points">
      <rect width="1000" height="560" className="yif-card-map-land" />
      {states.flatMap((feature) => pathsForGeometry(feature.geometry).map((path) => <path key={`${feature.properties?.name ?? 'state'}-${path}`} d={path} className="yif-card-map-state" />))}
      {fixture.focus?.map((point, index) => {
        const { x, y } = project(point.lon, point.lat);
        return <circle key={point.month} cx={x} cy={y} r="8" className={index < 6 ? 'yif-card-map-point is-early' : 'yif-card-map-point is-late'} />;
      })}
    </svg>
    <div className="yif-card-map-key"><span><i />JAN–JUN</span><span><i />JUL–DEC</span></div>
  </div>
);

/** Shows the selected share card format beside its download controls. */
const CardPreview = ({ fixture, title, cardFormat, states }: SceneProps) => (
  <div className={`yif-card-preview yif-card-preview--${cardFormat}`} aria-label={`Share card preview, ${cardFormat} format`}>
    <div className="yif-card-preview-grid" /><div className="yif-card-preview-brand"><GfcBrandMark /> GFC <i>·</i> gfcweather.com</div>
    <div className="yif-card-preview-heading"><small>YOUR YEAR IN FORECASTING</small><ShiftWordmark className="yif-shift-wordmark--card" /><span>2026</span></div>
    <div className="yif-card-preview-rule"><i /> ✳ <i /></div>
    <CardMap fixture={fixture} states={states} />
    <div className="yif-card-preview-type"><small>YOUR FORECASTER TYPE</small><b>{title.title}</b><span>{title.reason}</span></div>
    <div className="yif-card-preview-stats"><div><b>{fixture.forecasts}</b><small>forecasts</small></div><div><b>{fixture.forecastDays}</b><small>forecast days</small></div><div><b>{fixture.longestStreak}</b><small>day streak</small></div></div>
    {fixture.bestGradedDay && <div className="yif-card-preview-best"><small>BEST GRADED DAY</small><b>{fixture.bestGradedDay.date} · {fixture.bestGradedDay.grade}</b></div>}
    <div className="yif-card-preview-footer">FORECASTS ARE A PRACTICE <b>gfcweather.com</b></div>
  </div>
);

/** Provides format selection and PNG download buttons. */
const ShareActions = ({ cardFormat, setCardFormat, exportState, exportError, downloadCard }: SceneProps) => (
  <div className="yif-share-actions">
    <p>Take a small piece of your year with you.</p>
    <div className="yif-format-toggle" role="group" aria-label="Share card format"><button type="button" aria-pressed={cardFormat === 'story'} onClick={() => setCardFormat('story')}>Story 9:16</button><button type="button" aria-pressed={cardFormat === 'post'} onClick={() => setCardFormat('post')}>Post 4:5</button></div>
    <button type="button" onClick={() => downloadCard('story')} disabled={exportState === 'story' || exportState === 'post'}>{exportState === 'story' ? 'Making story…' : 'Download story PNG · 1080 × 1920'}</button>
    <button type="button" className="yif-share-secondary" onClick={() => downloadCard('post')} disabled={exportState === 'story' || exportState === 'post'}>{exportState === 'post' ? 'Making post…' : 'Download post PNG · 1080 × 1350'}</button>
    {exportError && <p className="yif-export-error" role="alert">{exportError}</p>}
  </div>
);

/** Places the card preview alongside its export controls. */
const CardScene = (props: SceneProps) => <div className="yif-title-stage"><CardPreview {...props} /><ShareActions {...props} /></div>;

const ContentByScene: Record<SceneId, (props: SceneProps & { scene: Scene }) => ReactNode> = {
  opening: OpeningScene,
  activity: ActivityScene,
  hazard: HazardScene,
  rhythm: RhythmScene,
  season: SeasonScene,
  shift: ShiftScene,
  grading: GradingScene,
  title: TitleScene,
  card: CardScene,
};

/** Adds fixture provenance notes when review mode is enabled. */
const ReviewNote = ({ scene, title, fixture, voice }: SceneProps & { scene: Scene }) => {
  const note = scene.id === 'shift'
    ? 'All plotted centers use the supplied monthly coordinates and state outlines come from the app’s existing public US-states GeoJSON.'
    : scene.id === 'title' ? title.reason : `${fixture.kind} fixture · ${scene.id} scene · ${voice} voice`;
  return <aside className="yif-review-note"><b>REVIEW</b><span>{note}</span></aside>;
};

/** Chooses the scene-specific content and applies its heading and review note. */
export const SceneContent = (props: SceneProps & { scene: Scene }) => {
  const Content = ContentByScene[props.scene.id];
  if (props.scene.id === 'opening') return <Content {...props} />;
  const heading = props.scene.id === 'hazard' && !props.guess ? props.scene.title : props.copy.title;
  const description = props.scene.id === 'hazard' && !props.guess ? props.scene.description : props.copy.body;
  return <div className="yif-scene-inner">
    <SceneHeading scene={props.scene} title={heading} description={description} />
    <Content {...props} />
    {props.review && <ReviewNote {...props} />}
  </div>;
};

/** Renders a scene label, headline, and short narration paragraph. */
const SceneHeading = ({ scene, title, description }: { scene: Scene; title: string; description: string }) => (
  <div className="yif-scene-copy"><p className="yif-eyebrow">{scene.eyebrow}</p><h2 id={`yif-${scene.id}-title`}>{title}</h2><p>{description}</p></div>
);

/** Renders the fixed-size, offscreen card used by the PNG exporter. */
export const ExportCard = forwardRef<HTMLDivElement, Pick<SceneProps, 'fixture' | 'title' | 'cardFormat' | 'states'>>(({ fixture, title, cardFormat, states }, ref) => (
  <div ref={ref} className={`yif-export-card yif-export-card--${cardFormat}`} aria-hidden="true">
    <div className="yif-export-grain" /><div className="yif-export-brand"><GfcBrandMark exportMark /><span>GFC <i>·</i> gfcweather.com</span></div>
    <div className="yif-export-title"><span>YOUR YEAR IN FORECASTING</span><ShiftWordmark className="yif-shift-wordmark--export" /><i>2026</i></div><div className="yif-export-divider"><span /><b>✳</b><span /></div>
    <CardMap fixture={fixture} states={states} />
    <div className="yif-export-type"><small>YOUR FORECASTER TYPE</small><strong>{title.title}</strong><p>{title.reason}</p></div>
    <div className="yif-export-stats"><div><b>{fixture.forecasts}</b><span>forecasts</span></div><div><b>{fixture.forecastDays}</b><span>forecast days</span></div><div><b>{fixture.longestStreak}</b><span>day streak</span></div></div>
    {fixture.bestGradedDay && <div className="yif-export-best"><span>BEST GRADED DAY</span><b>{fixture.bestGradedDay.date} · {fixture.bestGradedDay.grade}</b><small>{fixture.bestGradedDay.hazard}</small></div>}
    <div className="yif-export-footer"><span>FORECASTS ARE A PRACTICE</span><b>gfcweather.com</b><span>2026 / {fixture.kind === 'dense' ? 'FULL YEAR' : 'EARLY RECORD'}</span></div>
  </div>
));
ExportCard.displayName = 'ExportCard';
