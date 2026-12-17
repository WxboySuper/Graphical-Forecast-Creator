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

    /** Settles fonts once, either as loaded or as failed/timed out. */
    const finishFonts = ({ failed }: { failed: boolean }) => {
      if (!alive || fontsSettled) return;
      fontsSettled = true;
      if (failed) setFontsFailed(true);
      else setFontsReady(true);
    };

    const fontTimer = window.setTimeout(() => finishFonts({ failed: true }), FONT_LOAD_TIMEOUT_MS);
    /** Clears the timeout and records the font promise outcome once. */
    const settleFromLoad = ({ failed }: { failed: boolean }) => {
      window.clearTimeout(fontTimer);
      finishFonts({ failed });
    };
    loadExperienceFonts()
      .then(() => settleFromLoad({ failed: false }))
      .catch(() => settleFromLoad({ failed: true }));
    loadBaseMapPaths()
      .then((paths) => {
        if (alive) setMapPaths(paths);
      })
      .catch(() => {
        if (alive) setMapFailed(true);
      });
    return () => {
      alive = false;
      window.clearTimeout(fontTimer);
    };
  }, []);

  return { fontsReady, fontsFailed, mapPaths, mapFailed };
};
