import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction, type TouchEvent } from 'react';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { DENSE_FIXTURE, SPARSE_FIXTURE, getForecasterTitle, type Hazard, type YearFixture } from './fixtures';
import { ExportCard, GfcBrandMark, SceneContent, type Scene, type SceneCopy, type SceneId, type SceneProps } from './SceneContent';
import './yearInForecasting.css';

type Voice = 'discussion' | 'playful';
type StateFeatureCollection = FeatureCollection<Geometry | null, { name?: string }>;
type StateFeature = Feature<Geometry | null, { name?: string }>;

const COPY: Record<Voice, Record<SceneId, SceneCopy>> = {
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
    opening: { title: 'A year in motion.', body: 'Let’s rewind your 2026 forecast trail. No leaderboard, no made-up superpowers, just the year you actually had.' },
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

/** Averages the available monthly forecast-area centers for one half-year. */
const averageCenter = (fixture: YearFixture, indexes: number[]) => {
  const points = indexes.map((index) => fixture.focus?.[index]).filter((point): point is NonNullable<typeof point> => Boolean(point));
  if (!points.length) return null;
  return points.reduce((center, point) => ({ lat: center.lat + point.lat / points.length, lon: center.lon + point.lon / points.length }), { lat: 0, lon: 0 });
};

/** Selects the local sample requested by the URL. */
const getFixture = () => new URLSearchParams(window.location.search).get('data') === 'sparse' ? SPARSE_FIXTURE : DENSE_FIXTURE;

/** Reads the narration choice from the current URL. */
const getInitialVoice = (): Voice => new URLSearchParams(window.location.search).get('voice') === 'discussion' ? 'discussion' : 'playful';

/** Builds the scenes supported by the selected fixture. */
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

/** Updates one query parameter without triggering a full page navigation. */
const updateQuery = (name: string, value: string | null) => {
  const params = new URLSearchParams(window.location.search);
  if (value) params.set(name, value);
  else params.delete(name);
  const query = params.toString();
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
};

/** Returns a scene index when an observed section becomes the active one. */
const observeActiveScene = (
  sceneRefs: MutableRefObject<Array<HTMLElement | null>>,
  setSceneIndex: Dispatch<SetStateAction<number>>
) => (entries: IntersectionObserverEntry[]) => {
  entries.filter((entry) => entry.isIntersecting).forEach((entry) => {
    const index = sceneRefs.current.indexOf(entry.target as HTMLElement);
    if (index >= 0) setSceneIndex(index);
  });
};

/** Installs the intersection observer that tracks the active scene. */
const useSceneObserver = (sceneRefs: MutableRefObject<Array<HTMLElement | null>>, sceneCount: number, setSceneIndex: Dispatch<SetStateAction<number>>) => {
  useEffect(() => {
    const observer = new IntersectionObserver(observeActiveScene(sceneRefs, setSceneIndex), { threshold: 0.55 });
    sceneRefs.current.forEach((element) => { if (element) observer.observe(element); });
    return () => observer.disconnect();
  }, [sceneCount, sceneRefs, setSceneIndex]);
};

/** Maps supported arrow keys to a navigation step. */
const navigationStep = (key: string): -1 | 0 | 1 => {
  if (key === 'ArrowRight' || key === 'ArrowDown') return 1;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return -1;
  return 0;
};

/** Leaves keyboard navigation to controls that already own their arrow keys. */
const isInteractiveTarget = (target: EventTarget | null) =>
  target instanceof HTMLInputElement || target instanceof HTMLButtonElement || target instanceof HTMLSelectElement;

/** Handles one key event for the scene pager. */
const handleSceneKey = (event: KeyboardEvent, sceneIndex: number, goToScene: (index: number) => void) => {
  if (isInteractiveTarget(event.target)) return;
  const step = navigationStep(event.key);
  if (step === 0) return;
  event.preventDefault();
  goToScene(sceneIndex + step);
};

/** Installs keyboard navigation while preserving native control behavior. */
const useSceneKeyboard = (sceneIndex: number, goToScene: (index: number) => void) => {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => handleSceneKey(event, sceneIndex, goToScene);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goToScene, sceneIndex]);
};

/** Provides scene refs, active index, and bounded scroll navigation. */
const useSceneNavigation = (scenes: Scene[]) => {
  const [sceneIndex, setSceneIndex] = useState(0);
  const sceneRefs = useRef<Array<HTMLElement | null>>([]);
  const goToScene = useCallback((index: number) => {
    const nextIndex = Math.max(0, Math.min(scenes.length - 1, index));
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
    sceneRefs.current[nextIndex]?.scrollIntoView({ behavior, block: 'start' });
  }, [scenes.length]);
  useSceneObserver(sceneRefs, scenes.length, setSceneIndex);
  useSceneKeyboard(sceneIndex, goToScene);
  return { sceneIndex, sceneRefs, goToScene };
};

type YearChromeProps = {
  voice: Voice;
  setVoice: Dispatch<SetStateAction<Voice>>;
  review: boolean;
  setReview: Dispatch<SetStateAction<boolean>>;
};

/** Renders the recap identity, voice controls, review switch, and skip link. */
const YearChrome = ({ voice, setVoice, review, setReview }: YearChromeProps) => (
  <header className="yif-chrome">
    <a className="yif-wordmark" href="/" aria-label="GFC home"><GfcBrandMark /> <span>YEAR IN FORECASTING <b>2026</b></span></a>
    <div className="yif-chrome-actions">
      <div className="yif-voice" role="group" aria-label="Narration voice">
        <button type="button" aria-pressed={voice === 'discussion'} onClick={() => { setVoice('discussion'); updateQuery('voice', 'discussion'); }}>Discussion</button>
        <button type="button" aria-pressed={voice === 'playful'} onClick={() => { setVoice('playful'); updateQuery('voice', 'playful'); }}>Playful</button>
      </div>
      <a className="yif-skip" href="#yif-card">Skip to my card <span aria-hidden="true">↘</span></a>
      <button className="yif-review-toggle" type="button" aria-pressed={review} onClick={() => { setReview((value) => !value); updateQuery('review', review ? null : '1'); }}>Review {review ? 'on' : 'off'}</button>
    </div>
  </header>
);

/** Shows the current scene number and its progress bar. */
const SceneProgress = ({ sceneIndex, sceneCount }: { sceneIndex: number; sceneCount: number }) => (
  <div className="yif-progress" aria-label={`Scene ${sceneIndex + 1} of ${sceneCount}`}>
    <div className="yif-progress-track"><span style={{ width: `${((sceneIndex + 1) / sceneCount) * 100}%` }} /></div>
    <span>{String(sceneIndex + 1).padStart(2, '0')} <i>/</i> {String(sceneCount).padStart(2, '0')}</span>
  </div>
);

type SceneDeckProps = {
  scenes: Scene[];
  sceneRefs: MutableRefObject<Array<HTMLElement | null>>;
  touchStart: MutableRefObject<number | null>;
  sceneIndex: number;
  goToScene: (index: number) => void;
  contentProps: Omit<SceneProps, 'scene'>;
};

/** Converts a swipe distance into a neighboring scene step. */
const swipeStep = (delta: number): -1 | 0 | 1 => delta < -48 ? 1 : delta > 48 ? -1 : 0;

/** Renders the scrollable scenes and tracks touch swipes between them. */
const SceneDeck = ({ scenes, sceneRefs, touchStart, sceneIndex, goToScene, contentProps }: SceneDeckProps) => {
  /** Stores the horizontal touch position at the start of a swipe. */
  const onTouchStart = (event: TouchEvent<HTMLDivElement>) => { touchStart.current = event.touches[0]?.clientX ?? null; };
  /** Advances one scene when the touch finishes with a horizontal swipe. */
  const onTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = touchStart.current;
    if (start === null) return;
    const direction = swipeStep((event.changedTouches[0]?.clientX ?? start) - start);
    if (direction !== 0) goToScene(sceneIndex + direction);
    touchStart.current = null;
  };
  return (
    <div className="yif-scenes" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      {scenes.map((scene, index) => (
        <section id={scene.id === 'card' ? 'yif-card' : undefined} key={scene.id} className={`yif-scene yif-scene--${scene.id}`} ref={(element) => { sceneRefs.current[index] = element; }} aria-labelledby={`yif-${scene.id}-title`}>
          <SceneContent {...contentProps} copy={COPY[contentProps.voice][scene.id]} scene={scene} />
        </section>
      ))}
    </div>
  );
};

/** Renders previous, direct, and next scene navigation controls. */
const ScenePager = ({ scenes, sceneIndex, goToScene }: { scenes: Scene[]; sceneIndex: number; goToScene: (index: number) => void }) => (
  <nav className="yif-bottom-nav" aria-label="Story navigation">
    <button type="button" onClick={() => goToScene(sceneIndex - 1)} disabled={sceneIndex === 0} aria-label="Previous scene">←</button>
    <div className="yif-dots">{scenes.map((scene, index) => <button key={scene.id} type="button" aria-label={`Go to scene ${index + 1}: ${scene.eyebrow}`} aria-current={sceneIndex === index ? 'step' : undefined} onClick={() => goToScene(index)} />)}</div>
    <button type="button" onClick={() => goToScene(sceneIndex + 1)} disabled={sceneIndex === scenes.length - 1} aria-label="Next scene">→</button>
  </nav>
);

/** Manages export state and creates the selected PNG card. */
const useCardExport = (cardFormat: 'story' | 'post', setCardFormat: (format: 'story' | 'post') => void) => {
  const [exportState, setExportState] = useState<'idle' | 'story' | 'post' | 'error'>('idle');
  const [exportError, setExportError] = useState('');
  const cardRef = useRef<HTMLDivElement>(null);
  /** Rasterizes the card at its fixed share dimensions and starts a download. */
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
  return { cardRef, exportState, exportError, downloadCard };
};

/** Renders the fixture-backed Year in Forecasting recap. */
export const YearInForecastingPage = () => {
  const fixture = useMemo(getFixture, []);
  const [voice, setVoice] = useState<Voice>(getInitialVoice);
  const [review, setReview] = useState(() => new URLSearchParams(window.location.search).get('review') === '1');
  const [guess, setGuess] = useState<Hazard | null>(null);
  const [pull, setPull] = useState(35);
  const [states, setStates] = useState<StateFeature[]>([]);
  const [cardFormat, setCardFormat] = useState<'story' | 'post'>('story');
  const touchStart = useRef<number | null>(null);
  const scenes = useMemo(() => buildScenes(fixture), [fixture]);
  const title = useMemo(() => getForecasterTitle(fixture), [fixture]);
  const { sceneIndex, sceneRefs, goToScene } = useSceneNavigation(scenes);
  const { cardRef, exportState, exportError, downloadCard } = useCardExport(cardFormat, setCardFormat);
  const leadingHazard = fixture.hazardMix ? (Object.entries(fixture.hazardMix).sort((a, b) => b[1] - a[1])[0] as [Hazard, number])[0] : null;
  const monthMaximum = Math.max(...fixture.byMonth, 1);
  const earlyCenter = averageCenter(fixture, [0, 1, 2, 3, 4, 5]);
  const lateCenter = averageCenter(fixture, [6, 7, 8, 9, 10, 11]);
  const separation = (pull - 35) * 0.46;

  useEffect(() => {
    const controller = new AbortController();
    fetch('/geodata/us-states.json', { signal: controller.signal })
      .then((response) => response.ok ? response.json() as Promise<StateFeatureCollection> : Promise.reject(new Error('State boundary data could not be loaded.')))
      .then((collection) => setStates(collection.features))
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === 'AbortError')) setStates([]);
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

  const sceneContentProps: Omit<SceneProps, 'scene'> = {
    fixture, copy: COPY[voice].opening, title, guess, setGuess, leadingHazard,
    monthMaximum, pull, setPull, separation, states, earlyCenter, lateCenter,
    voice, review, cardFormat, setCardFormat, exportState, exportError, downloadCard,
  };

  return (
    <div className="yif-shell" style={{ '--yif-pull': `${separation}px` } as React.CSSProperties}>
      <YearChrome voice={voice} setVoice={setVoice} review={review} setReview={setReview} />
      <SceneProgress sceneIndex={sceneIndex} sceneCount={scenes.length} />

      <SceneDeck scenes={scenes} sceneRefs={sceneRefs} touchStart={touchStart} sceneIndex={sceneIndex} goToScene={goToScene} contentProps={sceneContentProps} />
      <ScenePager scenes={scenes} sceneIndex={sceneIndex} goToScene={goToScene} />

      <ExportCard ref={cardRef} fixture={fixture} title={title} cardFormat={cardFormat} states={states} />
    </div>
  );
};

export default YearInForecastingPage;
