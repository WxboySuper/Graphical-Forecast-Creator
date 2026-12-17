/** Loads the GFC fonts and vendored map boundaries once per mount. */
import { useEffect, useState } from 'react';
import { loadExperienceFonts } from './fonts';
import { loadBaseMapPaths, type BaseMapPaths } from './mapProjection';

export interface ExperienceAssets {
  fontsReady: boolean;
  mapPaths: BaseMapPaths | null;
  mapFailed: boolean;
}

/** Loads fonts and vendored boundaries once and reports their state. */
export const useExperienceAssets = (): ExperienceAssets => {
  const [fontsReady, setFontsReady] = useState(false);
  const [mapPaths, setMapPaths] = useState<BaseMapPaths | null>(null);
  const [mapFailed, setMapFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    loadExperienceFonts().then(() => {
      if (alive) setFontsReady(true);
    });
    loadBaseMapPaths()
      .then((paths) => {
        if (alive) setMapPaths(paths);
      })
      .catch(() => {
        if (alive) setMapFailed(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  return { fontsReady, mapPaths, mapFailed };
};
