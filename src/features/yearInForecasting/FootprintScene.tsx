import type { CSSProperties } from 'react';
import type { SceneProps } from './sceneTypes';
import { PersonalFrame } from './PersonalScenes';
import { worldFromLonLat, WORLD_ASPECT, type BaseMapPaths } from './mapProjection';

/** Reuses the map projection and vendored boundaries; every point is a recorded hazard centre. */
export const FootprintScene = ({ data, map }: SceneProps & { map: BaseMapPaths | null }) => {
  const centres = data.hazardCentres ?? [];
  const points = centres.map((centre) => ({ ...centre, ...worldFromLonLat(centre.lon, centre.lat) }));
  const left = Math.min(0, ...points.map(({ x }) => x)) - 12;
  const top = Math.min(0, ...points.map(({ y }) => y)) - 12;
  const width = Math.max(1000, ...points.map(({ x }) => x)) - left + 12;
  const height = Math.max(1000 * WORLD_ASPECT, ...points.map(({ y }) => y)) - top + 12;
  return <PersonalFrame id="footprint" title="You left your mark." note={`${centres.length} recorded hazard centres, appearing in forecast-date order. Coarse centres, not polygons or storm reports. Overlapping dots may share a location.`}>
    <svg className="yif-footprint" viewBox={`${left} ${top} ${width} ${height}`} role="img" aria-label={`${centres.length} recorded hazard centres on a US map`}>
      {map && <g className="yif-footprint__land"><path d={map.countries} /><path d={map.states} /><path d={map.lakes} /></g>}
      {points.map((point, i) => {
        return <circle key={i} cx={point.x} cy={point.y} r="7" style={{ '--dot-delay': `${centres.length > 1 ? i / (centres.length - 1) * 4 : 0}s` } as CSSProperties}><title>{point.date}: {point.hazard}</title></circle>;
      })}
    </svg>
    {!map && <p>Map boundaries unavailable. Recorded positions are still shown.</p>}
  </PersonalFrame>;
};
