import type { BuildTarget } from './buildTarget';

export const PRODUCTION_AUTH_BACKENDS = ['firebase', 'clerk-d1'] as const;
export type ProductionAuthBackend = (typeof PRODUCTION_AUTH_BACKENDS)[number];

/** Resolves VITE_PRODUCTION_AUTH_BACKEND. An omitted or blank value means firebase, the release default. */
export const resolveProductionAuthBackend = (value?: string): ProductionAuthBackend => {
  const trimmed = value?.trim() ?? '';
  if (trimmed === '') return 'firebase';
  if (PRODUCTION_AUTH_BACKENDS.some((backend) => backend === trimmed)) return trimmed as ProductionAuthBackend;
  throw new Error(
    `Invalid VITE_PRODUCTION_AUTH_BACKEND ${JSON.stringify(value)}. Expected one of: ${PRODUCTION_AUTH_BACKENDS.join(', ')}.`
  );
};

/**
 * True when the build bundles Clerk+D1 auth. Beta always does. Production does only when the release workflow
 * explicitly selects clerk-d1, so the default production build keeps Firebase. Other targets reject clerk-d1 rather
 * than ignoring it, so a misplaced setting fails the build instead of shipping the wrong backend.
 */
export const isClerkD1BuildSelected = (buildTarget: BuildTarget, productionAuthBackend?: string): boolean => {
  const backend = resolveProductionAuthBackend(productionAuthBackend);
  if (buildTarget === 'beta') return true;
  if (buildTarget === 'production') return backend === 'clerk-d1';
  if (backend === 'clerk-d1') {
    throw new Error(`VITE_PRODUCTION_AUTH_BACKEND=clerk-d1 only applies to VITE_BUILD_TARGET=production, got ${buildTarget}.`);
  }
  return false;
};
