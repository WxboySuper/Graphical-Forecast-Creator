/** Loads the GFC fonts and vendored map boundaries once per mount. */
import { useEffect, useState } from 'react';
import { loadExperienceFonts } from './fonts';
import { loadBaseMapPaths, type BaseMapPaths } from './mapProjection';

/** Longest wait for the bundled fonts before the scene continues and export can proceed. */
export const FONT_LOAD_TIMEOUT_MS = 4000;

export interface ExperienceAssets {
  fontsReady: boolean;
  fontsFailed: boolean;
  mapPaths: BaseMapPaths | null;
  mapFailed: boolean;
}

/** Loads fonts and vendored boundaries once and reports their state. */
export const useExperienceAssets = (): ExperienceAssets => {
  const [fontsReady, setFontsReady] = useState(false);
  const [fontsFailed, setFontsFailed] = useState(false);
  const [mapPaths, setMapPaths] = useState<BaseMapPaths | null>(null);
  const [mapFailed, setMapFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    let fontsSettled = false;
    let fontTimer: number | undefined;

    /** Settles fonts once, either as loaded or as failed/timed out. */
    const finishFonts = ({ failed }: { failed: boolean }) => {
      if (!alive || fontsSettled) return;
      fontsSettled = true;
      if (fontTimer !== undefined) window.clearTimeout(fontTimer);
      if (failed) setFontsFailed(true);
      else setFontsReady(true);
    };

    fontTimer = window.setTimeout(() => finishFonts({ failed: true }), FONT_LOAD_TIMEOUT_MS);
    loadExperienceFonts()
      .then(() => finishFonts({ failed: false }))
      .catch(() => finishFonts({ failed: true }));
    loadBaseMapPaths()
      .then((paths) => {
        if (alive) setMapPaths(paths);
      })
      .catch(() => {
        if (alive) setMapFailed(true);
      });
    return () => {
      alive = false;
      if (fontTimer !== undefined) window.clearTimeout(fontTimer);
    };
  }, []);

  return { fontsReady, fontsFailed, mapPaths, mapFailed };
};
