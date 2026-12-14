/**
 * The SHIFT map. Real state outlines from the vendored Census-derived `us-states.json`, drawn as
 * SVG so the prototype adds no map dependency. A tilted front sweeps left to right across the
 * year: behind it the states are lit and the focus trail is drawn; ahead of it they are muted.
 * A dashed line joins the January centre to the current centre, so the separation is visible.
 */
import { useEffect, useState } from 'react';
import { MONTH_SHORT, distanceKm } from './yearStats';
import type { Coordinate, YearData } from './yearData';

export const STATES_URL = '/geodata/us-states.json';

/** Contiguous US frame. Alaska and Hawaii are left out of the drawing. */
const LON_MIN = -125;
const LON_MAX = -66;
const LAT_MIN = 24.5;
const LAT_MAX = 49.5;
const SCALE = 18;
const COS_MID = Math.cos((37 * Math.PI) / 180);
export const MAP_WIDTH = Math.round((LON_MAX - LON_MIN) * COS_MID * SCALE);
export const MAP_HEIGHT = Math.round((LAT_MAX - LAT_MIN) * SCALE);
const FRONT_TILT = MAP_HEIGHT * 0.2;
const EXCLUDED_IDS = new Set(['02', '15']);

/** Projects a coarse centre onto the map frame (equirectangular, scaled for the US mid-latitude). */
export const projectPoint = ({ lat, lon }: Coordinate): { x: number; y: number } => ({
  x: (lon - LON_MIN) * COS_MID * SCALE,
  y: (LAT_MAX - lat) * SCALE,
});

type Ring = number[][];
type StateFeature = { id: string; geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: unknown } };

/** Converts one GeoJSON ring to an SVG subpath. */
const ringToPath = (ring: Ring): string => {
  const segments = ring.map(([lon, lat], index) => {
    const { x, y } = projectPoint({ lat, lon });
    return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
  });
  return `${segments.join(' ')} Z`;
};

/** Converts one GeoJSON state feature to an SVG path string. */
export const featureToPath = (feature: StateFeature): string => {
  const polygons =
    feature.geometry.type === 'Polygon'
      ? [feature.geometry.coordinates as Ring[]]
      : (feature.geometry.coordinates as Ring[][]);
  return polygons.map((polygon) => polygon.map(ringToPath).join(' ')).join(' ');
};

let statesPromise: Promise<string[]> | null = null;

/** Loads and projects the contiguous-US state outlines once per page load. */
export const loadStatePaths = (): Promise<string[]> => {
  if (!statesPromise) {
    statesPromise = fetch(STATES_URL)
      .then((response) => {
        if (!response.ok) throw new Error(`states ${response.status}`);
        return response.json() as Promise<{ features: StateFeature[] }>;
      })
      .then((collection) =>
        collection.features.filter((feature) => !EXCLUDED_IDS.has(feature.id)).map(featureToPath)
      )
      .catch((error: unknown) => {
        statesPromise = null;
        throw error;
      });
  }
  return statesPromise;
};

/** Front position across the map for a sweep value from 0 to lastIndex. */
export const frontX = (position: number, lastIndex: number): number => {
  const progress = Math.min(1, Math.max(0, position / lastIndex));
  return -FRONT_TILT + (MAP_WIDTH + 2 * FRONT_TILT) * progress;
};

export type MapStatus = 'loading' | 'ready' | 'error';

type Props = {
  data: YearData;
  position: number;
  lastIndex: number;
};

/** Formats points as an SVG polygon points list. */
const polygonPoints = (points: Array<[number, number]>): string => points.map(([x, y]) => `${x},${y}`).join(' ');

/** The SHIFT map: state outlines, the sweeping front and the focus trail. */
const UsStatesMap = ({ data, position, lastIndex }: Props) => {
  const [paths, setPaths] = useState<string[] | null>(null);
  const [status, setStatus] = useState<MapStatus>('loading');

  useEffect(() => {
    let cancelled = false;
    loadStatePaths()
      .then((loaded) => {
        if (!cancelled) {
          setPaths(loaded);
          setStatus('ready');
        }
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const front = frontX(position, lastIndex);
  const leftClip: Array<[number, number]> = [
    [-20, -20],
    [front + FRONT_TILT, -20],
    [front - FRONT_TILT, MAP_HEIGHT + 20],
    [-20, MAP_HEIGHT + 20],
  ];
  const rightClip: Array<[number, number]> = [
    [front + FRONT_TILT, -20],
    [MAP_WIDTH + 20, -20],
    [MAP_WIDTH + 20, MAP_HEIGHT + 20],
    [front - FRONT_TILT, MAP_HEIGHT + 20],
  ];

  const visible = data.focusByMonth
    .map((point, index) => ({ point, index }))
    .filter((entry): entry is { point: Coordinate; index: number } => entry.point !== null && entry.index <= position + 1e-6);

  const anchor = data.focusByMonth.find((point): point is Coordinate => point !== null) ?? null;
  const current = visible.length > 0 ? visible[visible.length - 1] : null;
  const anchorPx = anchor ? projectPoint(anchor) : null;
  const currentPx = current ? projectPoint(current.point) : null;
  const km = anchor && current ? distanceKm(anchor, current.point) : 0;

  const trail = visible.map(({ point }) => projectPoint(point));

  const ariaLabel = current
    ? `Map of the contiguous United States. The front has reached ${MONTH_SHORT[current.index]}. Focus centres are shown as points, not areas.`
    : 'Map of the contiguous United States before any focus centre has been placed.';

  return (
    <div className="yiy-map" data-status={status}>
      {status === 'error' ? (
        <p className="yiy-map-fallback">Boundary outlines could not load. The focus path is still listed in the scene text.</p>
      ) : null}
      {status === 'loading' ? <p className="yiy-map-fallback">Drawing boundaries…</p> : null}
      <svg
        className="yiy-map-svg"
        viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
        role="img"
        aria-label={ariaLabel}
        preserveAspectRatio="xMidYMid meet"
        style={status === 'ready' ? undefined : { display: 'none' }}
      >
        <defs>
          <clipPath id="yiy-clip-behind">
            <polygon points={polygonPoints(leftClip)} />
          </clipPath>
          <clipPath id="yiy-clip-ahead">
            <polygon points={polygonPoints(rightClip)} />
          </clipPath>
        </defs>

        {paths ? (
          <>
            <g clipPath="url(#yiy-clip-ahead)" className="yiy-states-ahead">
              {paths.map((d) => (
                <path key={d} d={d} />
              ))}
            </g>
            <g clipPath="url(#yiy-clip-behind)" className="yiy-states-behind">
              {paths.map((d) => (
                <path key={d} d={d} />
              ))}
            </g>
          </>
        ) : null}

        <line
          className="yiy-front-shadow"
          x1={front + FRONT_TILT}
          y1={-20}
          x2={front - FRONT_TILT}
          y2={MAP_HEIGHT + 20}
        />
        <line
          className="yiy-front"
          x1={front + FRONT_TILT}
          y1={-20}
          x2={front - FRONT_TILT}
          y2={MAP_HEIGHT + 20}
        />

        {trail.length > 1 ? (
          <polyline className="yiy-trail" points={trail.map((p) => `${p.x},${p.y}`).join(' ')} />
        ) : null}

        {anchorPx && currentPx && current && anchor && current.index > 0 ? (
          <line className="yiy-elastic" x1={anchorPx.x} y1={anchorPx.y} x2={currentPx.x} y2={currentPx.y} />
        ) : null}

        {anchorPx ? (
          <g className="yiy-anchor">
            <circle cx={anchorPx.x} cy={anchorPx.y} r={9} />
            <text className="yiy-anchor-label" x={anchorPx.x - 16} y={anchorPx.y + 26} textAnchor="end">
              Jan
            </text>
          </g>
        ) : null}

        {visible.map(({ point, index }) => {
          const { x, y } = projectPoint(point);
          const isCurrent = current !== null && index === current.index;
          return (
            <circle
              key={`${x}-${y}`}
              className={isCurrent ? 'yiy-dot yiy-dot-current' : 'yiy-dot'}
              cx={x}
              cy={y}
              r={isCurrent ? 8 : 4.5}
            />
          );
        })}

        {currentPx && current && current.index > 0 ? (
          <text className="yiy-current-label" x={currentPx.x + 14} y={currentPx.y + 22}>
            {`${MONTH_SHORT[current.index]} · ${Math.round(km).toLocaleString('en-US')} km`}
          </text>
        ) : null}
      </svg>
    </div>
  );
};

export default UsStatesMap;
