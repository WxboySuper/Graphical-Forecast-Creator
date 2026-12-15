/**
 * A fixed-camera map tile used by the SHIFT separation scene. Both layers render the same
 * real boundaries and the same monthly trail; only the camera centre differs, so the January
 * and July layers line up perfectly until they slide apart.
 */
import type { FocusStop } from './derive';
import { MONTH_SHORT } from './format';
import type { LonLat } from './fixtures';
import { worldFromLonLat, type BaseMapPaths } from './mapProjection';

const TILE_WIDTH = 560;
const TILE_HEIGHT = 360;
const TILE_ZOOM = 4.2;

export interface MapTileProps {
  map: BaseMapPaths | null;
  stops: FocusStop[];
  centre: LonLat;
  /** Month index of the dot that belongs to this layer. */
  focusMonth: number;
  layer: 'top' | 'bottom';
}

/** Fixed-camera map tile used by the SHIFT layers. */
export const MapTile: React.FC<MapTileProps> = ({ map, stops, centre, focusMonth, layer }) => {
  const camera = worldFromLonLat(centre.lon, centre.lat);
  const scale = (TILE_WIDTH / 1000) * TILE_ZOOM;
  const offsetX = TILE_WIDTH / 2 - camera.x * scale;
  const offsetY = TILE_HEIGHT / 2 - camera.y * scale;
  const trailPath = stops
    .map((stop, index) => {
      const point = worldFromLonLat(stop.lon, stop.lat);
      return `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
    })
    .join('');

  return (
    <svg
      className="yif-tile__svg"
      viewBox={`0 0 ${TILE_WIDTH} ${TILE_HEIGHT}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      data-layer={layer}
    >
      <defs>
        <radialGradient id={`yif-tile-glow-${layer}`} cx="50%" cy="50%" r="65%">
          <stop offset="0%" stopColor="#1e4f7c" stopOpacity="0.5" />
          <stop offset="100%" stopColor="#0b1e33" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect x="0" y="0" width={TILE_WIDTH} height={TILE_HEIGHT} fill={`url(#yif-tile-glow-${layer})`} />
      <g transform={`translate(${offsetX.toFixed(2)} ${offsetY.toFixed(2)}) scale(${scale.toFixed(5)})`}>
        {map ? (
          <>
            <path className="yif-map__land" d={map.countries} />
            <path className="yif-map__lakes" d={map.lakes} />
            <path className="yif-map__countries" d={map.countries} />
            <path className="yif-map__states" d={map.states} />
          </>
        ) : null}
        {stops.length >= 2 ? <path className="yif-tile__trail" d={trailPath} /> : null}
        {stops.map((stop) => {
          const point = worldFromLonLat(stop.lon, stop.lat);
          const isFocus = stop.month === focusMonth;
          return (
            <g key={stop.month} transform={`translate(${point.x.toFixed(1)} ${point.y.toFixed(1)})`}>
              {isFocus ? (
                <>
                  <circle className="yif-tile__focus-halo" r="17" />
                  <circle className="yif-tile__focus-ring" r="9" />
                  <circle className="yif-tile__focus-dot" r="4" />
                </>
              ) : (
                <circle className="yif-tile__stop-dot" r="2.6" />
              )}
            </g>
          );
        })}
      </g>
      <g className="yif-tile__label" transform={`translate(${TILE_WIDTH / 2} ${TILE_HEIGHT / 2})`}>
        <text y="-26" textAnchor="middle" className="yif-tile__month">
          {MONTH_SHORT[focusMonth].toUpperCase()}
        </text>
      </g>
    </svg>
  );
};

export default MapTile;
