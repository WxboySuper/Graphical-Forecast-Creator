/**
 * Loads the two GFC typefaces (Bricolage Grotesque and IBM Plex Mono, the same families the
 * marketing site bundles) from the packages already in devDependencies. Fonts are registered
 * with the FontFace API so both the CSS and the share card canvas use the same loaded faces.
 */
import bricolageUrl from '@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wght-normal.woff2?url';
import plexMono400Url from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2?url';
import plexMono600Url from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-600-normal.woff2?url';

export const DISPLAY_FONT = '"Bricolage Grotesque", system-ui, -apple-system, "Segoe UI", sans-serif';
export const MONO_FONT = '"IBM Plex Mono", ui-monospace, Consolas, monospace';

let fontPromise: Promise<void> | null = null;

/** Creates, loads, and registers one font face. */
const registerFace = async (
  family: string,
  source: string,
  descriptors: FontFaceDescriptors,
): Promise<void> => {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') return;
  const face = new FontFace(family, `url(${source})`, descriptors);
  await face.load();
  document.fonts.add(face);
};

/** Loads both families once and rejects if a face fails to load. Resolves quietly without FontFace support. */
export const loadExperienceFonts = (): Promise<void> => {
  if (fontPromise) return fontPromise;
  fontPromise = Promise.all([
    registerFace('Bricolage Grotesque', bricolageUrl, { weight: '200 800', display: 'swap' }),
    registerFace('IBM Plex Mono', plexMono400Url, { weight: '400', display: 'swap' }),
    registerFace('IBM Plex Mono', plexMono600Url, { weight: '600', display: 'swap' }),
  ])
    .then(() => undefined)
    .catch((error: unknown) => {
      fontPromise = null;
      throw error;
    });
  return fontPromise;
};

/** Resolves true when Bricolage Grotesque is available to canvas text. */
export const fontsAreReady = (): boolean => {
  if (typeof document === 'undefined' || !document.fonts) return false;
  try {
    return document.fonts.check('700 32px "Bricolage Grotesque"');
  } catch {
    return false;
  }
};
