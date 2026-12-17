/** Loads the GFC fonts and vendored map boundaries once per mount. */
import { useEffect, useState } from 'react';
import { loadExperienceFonts } from './fonts';
import { loadBaseMapPaths, type BaseMapPaths } from './mapProjection';

/** Longest wait for the bundled fonts before the scene continues and export can proceed. */
export const FONT_LOAD_TIMEOUT_MS = 4000;

/** Longest wait for vendored map boundaries before the scene continues without them. */
export const MAP_LOAD_TIMEOUT_MS = 4000;

export interface ExperienceAssets {
  fontsReady: boolean;
  fontsFailed: boolean;
  mapPaths: BaseMapPaths | null;
  mapFailed: boolean;
}

interface TimedAssetOptions<T> {
  load: () => Promise<T>;
  timeoutMs: number;
}

/** Resolves one asset once on success, rejection, or timeout. */
const useTimedAsset = <T,>({ load, timeoutMs }: TimedAssetOptions<T>) => {
  const [value, setValue] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    let settled = false;

    /** Records a timeout once while the component is still mounted. */
    const failOnTimeout = () => {
      if (!alive || settled) return;
      settled = true;
      setFailed(true);
    };
    const timer = window.setTimeout(failOnTimeout, timeoutMs);
    /** Records the asset promise outcome once and clears its timeout. */
    const settleFromLoad = ({ nextValue, didFail }: { nextValue: T | null; didFail: boolean }) => {
      if (!alive || settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (didFail || nextValue === null) setFailed(true);
      else setValue(nextValue);
    };
    load()
      .then((nextValue) => settleFromLoad({ nextValue, didFail: false }))
      .catch(() => settleFromLoad({ nextValue: null, didFail: true }));
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [load, timeoutMs]);

  return { value, failed };
};

/** Wraps the font loader with a settled value the shared asset hook can store. */
const loadFontsWithMarker = async (): Promise<true> => {
  await loadExperienceFonts();
  return true;
};

/** Loads fonts and vendored boundaries once and reports their state. */
export const useExperienceAssets = (): ExperienceAssets => {
  const fonts = useTimedAsset({ load: loadFontsWithMarker, timeoutMs: FONT_LOAD_TIMEOUT_MS });
  const map = useTimedAsset<BaseMapPaths>({ load: loadBaseMapPaths, timeoutMs: MAP_LOAD_TIMEOUT_MS });
  return {
    fontsReady: fonts.value !== null,
    fontsFailed: fonts.failed,
    mapPaths: map.value,
    mapFailed: map.failed,
  };
};
