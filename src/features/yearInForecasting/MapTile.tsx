/**
 * A fixed-camera map tile used by the SHIFT separation scene. Both layers render the same
 * real boundaries and the same monthly trail; only the camera centre differs, so the January
 * and July layers line up perfectly until they slip apart.
 */
import type { FocusStop } from './derive';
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

/** Builds the year trail path in world coordinates. */
const buildTrailPath = ({ stops }: { stops: FocusStop[] }): string =>
  stops
    .map((stop, index) => {
      const point = worldFromLonLat(stop.lon, stop.lat);
      return `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
    })
    .join('');

/** Flat paper-backed map tile with real boundaries, trail, and focus marker. */
export const MapTile: React.FC<MapTileProps> = ({ map, stops, centre, focusMonth, layer }) => {
  const camera = worldFromLonLat(centre.lon, centre.lat);
  const scale = (TILE_WIDTH / 1000) * TILE_ZOOM;
  const offsetX = TILE_WIDTH / 2 - camera.x * scale;
  const offsetY = TILE_HEIGHT / 2 - camera.y * scale;
  const trailPath = buildTrailPath({ stops });

  return (
    <svg
      className="yif-tile__svg"
      viewBox={`0 0 ${TILE_WIDTH} ${TILE_HEIGHT}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      data-layer={layer}
    >
      <rect className="yif-tile__paper" x="0" y="0" width={TILE_WIDTH} height={TILE_HEIGHT} />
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
                  <circle className="yif-tile__focus-halo" r="18" />
                  <circle className="yif-tile__focus-ring" r="10" />
                  <circle className="yif-tile__focus-dot" r="4.5" />
                </>
              ) : (
                <circle className="yif-tile__stop-dot" r="2.8" />
              )}
            </g>
          );
        })}
      </g>
    </svg>
  );
};

export default MapTile;
