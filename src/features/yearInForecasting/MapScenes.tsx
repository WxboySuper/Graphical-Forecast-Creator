/**
 * The two map-led scenes.
 *
 * `JourneyScene` is the caption and month rail that sits over the travelling camera.
 * `SplitScene` is the SHIFT payoff: two copies of the same real map, framed on the January
 * and July focus centres, start stacked as one world and slide apart along a diagonal. The
 * gap that opens between them is the shift, measured with a dashed connector.
 */
import { RotateCcw } from 'lucide-react';
import type { FocusStop } from './derive';
import type { LonLat } from './fixtures';
import { MONTH_SHORT } from './format';
import MapTile from './MapTile';
import type { BaseMapPaths } from './mapProjection';
import { useSceneReveal } from './sceneHooks';
import type { SceneProps } from './sceneTypes';

export interface JourneySceneProps extends SceneProps {
  /** Stop index the camera is currently on or travelling toward. */
  stepIndex: number;
  /** True once the camera has finished the loop (or immediately under reduced motion). */
  done: boolean;
  onReplay: () => void;
}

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
      <div className="yif-copy yif-journey__copy">
        <p className="yif-eyebrow">{copy.journey.eyebrow}</p>
        <h1 id="yif-heading-journey" className="yif-title">
          {copy.journey.heading}
        </h1>
        <p className="yif-lede">{copy.journey.caption}</p>
        <p className="yif-footnote">{copy.journey.footnote}</p>
      </div>

      <div className="yif-journey__rail yif-glass">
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
          {derived.stops.map((stop, index) => {
            const isDone = allDone || index < activeIndex;
            const isActive = !allDone && index === activeIndex;
            return (
              <li
                key={stop.month}
                className={`yif-timeline__tick${isDone ? ' is-done' : ''}${isActive ? ' is-active' : ''}`}
                aria-current={isActive ? 'step' : undefined}
              >
                <span className="yif-timeline__dot" aria-hidden="true" />
                <span className="yif-timeline__month">{MONTH_SHORT[stop.month]}</span>
                <span className="yif-timeline__count">{stop.count}</span>
              </li>
            );
          })}
        </ol>
        <p className="yif-journey__status" role="status">
          {allDone
            ? copy.journey.done
            : `${MONTH_SHORT[derived.stops[activeIndex]?.month ?? 0]} · ${copy.journey.legend}`}
        </p>
      </div>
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

/** One framed shift layer with its map tile and corner tag. */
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

/** SHIFT payoff: two stacked map layers that slide apart. */
export const SplitScene: React.FC<SplitSceneProps> = ({ derived, copy, reducedMotion, active, map }) => {
  const separated = useSceneReveal({ active, reducedMotion, delayMs: 750 });
  const shift = derived.shift;
  if (!shift || derived.stops.length < 2) return null;

  const layerLabel = `${copy.split.layerBottomTag}: ${copy.split.layerBottom}, ${copy.split.layerBottomCoord}. ${copy.split.layerTopTag}: ${copy.split.layerTop}, ${copy.split.layerTopCoord}. ${copy.split.connector}.`;

  return (
    <div className="yif-split">
      <div className="yif-copy yif-split__copy">
        <p className="yif-eyebrow">{copy.split.eyebrow}</p>
        <h1 id="yif-heading-split" className="yif-title">
          {copy.split.heading}
        </h1>
        <p className="yif-lede">{copy.split.body}</p>
        <p className="yif-split__stat">
          <span className="yif-split__stat-mark" aria-hidden="true" />
          {copy.split.stat}
        </p>
        <p className="yif-footnote">{copy.split.footnote}</p>
      </div>

      <div
        className={`yif-split__layers${separated ? ' is-separated' : ''}`}
        role="img"
        aria-label={layerLabel}
      >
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
        <svg
          className="yif-split__connector"
          viewBox="0 0 100 64.2857"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <line x1="46" y1="34.07" x2="62" y2="26.36" />
        </svg>
        <span className="yif-split__connector-label" aria-hidden="true">
          {copy.split.connector}
        </span>
      </div>
    </div>
  );
};
