/**
 * Gates server-backed UI children according to feature exposure and runtime capability state.
 * This component owns exposure-boundary rendering; server capability detection and feature policy remain delegated to configuration and runtime hooks.
 */
import type { ReactNode } from 'react';
import { flag, flagCapability, type FlagName } from '../config/flags';
import {
  useServerBackedFeatureRuntimeState,
  useServerCapabilityAvailable,
} from '../config/serverCapabilityStatus';
import { FeatureBoundary } from './FeatureBoundary';

type ServerBackedFeatureBoundaryProps = {
  feature: FlagName;
  children: ReactNode;
  unavailableMessage?: string;
  /** Replaces the default boxed message, for spots such as toolbars that need something smaller. */
  unavailableFallback?: ReactNode;
};

const DEFAULT_UNAVAILABLE_MESSAGE =
  'This capability is temporarily unavailable on this deployment. Please check back later.';

/** Renders a non-sensitive fallback when a server-backed feature is unavailable at runtime. */
export const ServerBackedFeatureUnavailable = ({
  message = DEFAULT_UNAVAILABLE_MESSAGE,
}: {
  message?: string;
}) => (
  <div className="rounded-md border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
    {message}
  </div>
);

/** Returns whether a server-backed feature is available at runtime on this deployment. */
export const useServerBackedFeatureAvailable = (feature: FlagName): boolean => {
  const compileTimeExposed = flag(feature);
  const serverAvailable = useServerCapabilityAvailable(feature);

  if (!compileTimeExposed) {
    return false;
  }

  return flagCapability(feature) ? serverAvailable : true;
};

/** Applies runtime server availability checks inside a compile-time feature boundary. */
const ServerBackedFeatureRuntimeBoundary = ({
  feature,
  children,
  unavailableMessage,
  unavailableFallback,
}: ServerBackedFeatureBoundaryProps) => {
  const runtimeState = useServerBackedFeatureRuntimeState(feature);

  if (!flagCapability(feature)) {
    return children;
  }

  if (runtimeState === 'loading') {
    return null;
  }

  if (runtimeState === 'unavailable') {
    return unavailableFallback ?? <ServerBackedFeatureUnavailable message={unavailableMessage} />;
  }

  return children;
};

/** Mounts children only when compile-time exposure and runtime server availability both allow it. */
export const ServerBackedFeatureBoundary = ({
  feature,
  children,
  unavailableMessage,
  unavailableFallback,
}: ServerBackedFeatureBoundaryProps) => (
  <FeatureBoundary feature={feature}>
    <ServerBackedFeatureRuntimeBoundary
      feature={feature}
      unavailableMessage={unavailableMessage}
      unavailableFallback={unavailableFallback}
    >
      {children}
    </ServerBackedFeatureRuntimeBoundary>
  </FeatureBoundary>
);
