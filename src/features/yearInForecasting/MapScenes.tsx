/**
 * The two map-led scenes.
 *
 * `JourneyScene` is the caption and month rail that sits over the travelling camera.
 * `SplitScene` is the SHIFT payoff: the custom sliced SHIFT wordmark heads the scene, and
 * two copies of the same real map, framed on the January and July focus centres, start
 * pushed together as one block and slip apart into their own columns. At rest both maps
 * sit side by side with their own tags and a measured fault gap between them.
 */
import { RotateCcw } from 'lucide-react';
import type { FocusStop } from './derive';
import type { LonLat } from './fixtures';
import { MONTH_SHORT } from './format';
import MapTile from './MapTile';
import type { BaseMapPaths } from './mapProjection';
import { useSceneReveal } from './sceneHooks';
import type { SceneProps } from './sceneTypes';
import ShiftWordmark from './ShiftWordmark';

export interface JourneySceneProps extends SceneProps {
  /** Map boundary paths, forwarded for parity with the other map-led scenes. */
  map?: BaseMapPaths | null;
  /** Stop index the camera is currently on or travelling toward. */
  stepIndex: number;
  /** True once the camera has finished the loop (or immediately under reduced motion). */
  done: boolean;
  onReplay: () => void;
}

const JourneyCopy: React.FC<{ copy: SceneProps['copy'] }> = ({ copy }) => (
  <div className="yif-copy yif-journey__copy">
    <p className="yif-eyebrow">{copy.journey.eyebrow}</p>
    <h1 id="yif-heading-journey" className="yif-title">
      {copy.journey.heading}
    </h1>
    <p className="yif-lede">{copy.journey.caption}</p>
    <p className="yif-footnote">{copy.journey.footnote}</p>
  </div>
);

interface JourneyStopProps {
  stop: FocusStop;
  index: number;
  activeIndex: number;
  allDone: boolean;
}

const JourneyStop: React.FC<JourneyStopProps> = ({ stop, index, activeIndex, allDone }) => {
  const isDone = allDone || index < activeIndex;
  const isActive = !allDone && index === activeIndex;
  return (
    <li
      className={`yif-timeline__tick${isDone ? ' is-done' : ''}${isActive ? ' is-active' : ''}`}
      aria-current={isActive ? 'step' : undefined}
    >
      <span className="yif-timeline__dot" aria-hidden="true" />
      <span className="yif-timeline__month">{MONTH_SHORT[stop.month]}</span>
      <span className="yif-timeline__count">{stop.count}</span>
    </li>
  );
};

interface JourneyRailProps {
  copy: SceneProps['copy'];
  stops: FocusStop[];
  reducedMotion: boolean;
  allDone: boolean;
  activeIndex: number;
  onReplay: () => void;
}

const JourneyRail: React.FC<JourneyRailProps> = ({
  copy,
  stops,
  reducedMotion,
  allDone,
  activeIndex,
  onReplay,
}) => (
  <div className="yif-journey__rail">
    <div className="yif-journey__rail-head">
      <span className="yif-journey__legend">
        <span className="yif-journey__legend-dot" aria-hidden="true" />
        {copy.journey.legend}
      </span>
      {reducedMotion ? null : (
        <button type="button" className="yif-btn yif-btn--tiny" onClick={onReplay}>
          <RotateCcw size={14} aria-hidden="true" />
          {copy.journey.replay}
        </button>
      )}
    </div>
    <ol className="yif-timeline" aria-label={copy.journey.timelineLabel}>
      {stops.map((stop, index) => (
        <JourneyStop key={stop.month} stop={stop} index={index} activeIndex={activeIndex} allDone={allDone} />
      ))}
    </ol>
    <p className="yif-journey__status" role="status">
      {allDone
        ? copy.journey.done
        : `${MONTH_SHORT[stops[activeIndex]?.month ?? 0]} · ${copy.journey.legend}`}
    </p>
  </div>
);

/** Caption, month timeline, and replay control over the travelling camera. */
export const JourneyScene: React.FC<JourneySceneProps> = ({
  derived,
  copy,
  reducedMotion,
  stepIndex,
  done,
  onReplay,
}) => {
  const allDone = reducedMotion || done;
  const activeIndex = Math.min(stepIndex, Math.max(0, derived.stops.length - 1));

  return (
    <div className="yif-journey">
      <JourneyCopy copy={copy} />
      <JourneyRail
        copy={copy}
        stops={derived.stops}
        reducedMotion={reducedMotion}
        allDone={allDone}
        activeIndex={activeIndex}
        onReplay={onReplay}
      />
    </div>
  );
};

export interface SplitSceneProps extends SceneProps {
  map: BaseMapPaths | null;
}

interface ShiftLayerProps {
  map: BaseMapPaths | null;
  stops: FocusStop[];
  centre: LonLat;
  focusMonth: number;
  layer: 'top' | 'bottom';
  kicker: string;
  title: string;
  coord: string;
}

/** One framed shift layer with its map tile and tag below the tile. */
const ShiftLayer: React.FC<ShiftLayerProps> = ({ map, stops, centre, focusMonth, layer, kicker, title, coord }) => (
  <div className={`yif-split__layer yif-split__layer--${layer}`}>
    <div className="yif-split__tile">
      <MapTile map={map} stops={stops} centre={centre} focusMonth={focusMonth} layer={layer} />
    </div>
    <div className={`yif-split__tag yif-split__tag--${layer}`}>
      <span className="yif-split__tag-kicker">{kicker}</span>
      <strong>{title}</strong>
      <span className="yif-split__tag-coord">{coord}</span>
    </div>
  </div>
);

/** Small horizontal fault gauge that sits in the gap between the two map plates. */
const FaultGauge: React.FC<{ label: string }> = ({ label }) => (
  <div className="yif-split__fault" aria-hidden="true">
    <svg className="yif-split__connector" viewBox="0 0 48 12" preserveAspectRatio="none">
      <line x1="0" y1="6" x2="48" y2="6" />
      <path d="M7 1 L1 6 L7 11 M41 1 L47 6 L41 11" />
      <line x1="24" y1="1" x2="24" y2="11" />
    </svg>
    <span className="yif-split__connector-label">{label}</span>
  </div>
);

/** SHIFT payoff: sliced wordmark, copy, and two map plates that slip apart. */
export const SplitScene: React.FC<SplitSceneProps> = ({ derived, copy, reducedMotion, active, map }) => {
  const separated = useSceneReveal({ active, reducedMotion, delayMs: 550 });
  const shift = derived.shift;
  if (!shift || derived.stops.length < 2) return null;

  const layerLabel = `${copy.split.layerBottomTag}: ${copy.split.layerBottom}, ${copy.split.layerBottomCoord}. ${copy.split.layerTopTag}: ${copy.split.layerTop}, ${copy.split.layerTopCoord}. ${copy.split.connector}.`;

  return (
    <div className="yif-split">
      <div className="yif-split__masthead">
        <ShiftWordmark className="yif-split__mark" />
        <div className="yif-split__masthead-copy">
          <p className="yif-eyebrow">{copy.split.eyebrow}</p>
          <p className="yif-split__masthead-note">{copy.split.stat}</p>
        </div>
      </div>

      <div className="yif-split__grid">
        <div className="yif-copy yif-split__copy">
          <h1 id="yif-heading-split" className="yif-title yif-title--display">
            {copy.split.heading}
          </h1>
          <p className="yif-lede">{copy.split.body}</p>
          <p className="yif-split__stat">
            <span className="yif-split__stat-mark" aria-hidden="true" />
            {copy.split.connector}
          </p>
          <p className="yif-footnote">{copy.split.footnote}</p>
        </div>

        <div
          className={`yif-split__layers${separated ? ' is-separated' : ''}`}
          role="img"
          aria-label={layerLabel}
        >
          <div className="yif-split__plates">
            <ShiftLayer
              map={map}
              stops={derived.stops}
              centre={{ lat: shift.from.lat, lon: shift.from.lon }}
              focusMonth={shift.from.month}
              layer="bottom"
              kicker={copy.split.layerBottomTag}
              title={copy.split.layerBottom}
              coord={copy.split.layerBottomCoord}
            />
            <FaultGauge label={copy.split.connector} />
            <ShiftLayer
              map={map}
              stops={derived.stops}
              centre={{ lat: shift.to.lat, lon: shift.to.lon }}
              focusMonth={shift.to.month}
              layer="top"
              kicker={copy.split.layerTopTag}
              title={copy.split.layerTop}
              coord={copy.split.layerTopCoord}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
