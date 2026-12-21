/**
 * Shared accessible OpenLayers map viewport container.
 *
 * Exposes a keyboard-focusable region with a workspace-specific label,
 * `aria-roledescription="interactive map"`, and visually hidden keyboard
 * instructions so screen reader and keyboard-only users can focus, pan,
 * zoom, and tab cleanly past every map workspace.
 */
import React, { forwardRef, useId } from 'react';
import './AccessibleMapViewport.css';

export const DEFAULT_MAP_INSTRUCTIONS =
  'Use arrow keys to pan the map, plus and minus keys to zoom, and Tab to move to map controls.';

export interface AccessibleMapViewportProps
  extends Omit<
    React.HTMLAttributes<HTMLDivElement>,
    'aria-describedby' | 'aria-label' | 'aria-roledescription' | 'role' | 'tabIndex'
  > {
  /** Required workspace-specific accessible name (e.g., "Forecast map"). */
  label: string;
  /** Optional override for the visually hidden keyboard instructions. */
  instructions?: string;
}

/** Keyboard-focusable OpenLayers map target paired with visually hidden usage instructions. */
export const AccessibleMapViewport = forwardRef<HTMLDivElement, AccessibleMapViewportProps>(
  ({ label, instructions = DEFAULT_MAP_INSTRUCTIONS, className, ...rest }, ref) => {
    const instructionsId = useId();
    const combinedClassName = className
      ? `accessible-map-viewport ${className}`
      : 'accessible-map-viewport';

    return (
      <>
        <div
          {...rest}
          ref={ref}
          className={combinedClassName}
          tabIndex={0}
          role="region"
          aria-roledescription="interactive map"
          aria-label={label}
          aria-describedby={instructionsId}
          data-accessible-map-viewport="true"
        />
        <span id={instructionsId} className="accessible-map-viewport__instructions">
          {instructions}
        </span>
      </>
    );
  },
);

AccessibleMapViewport.displayName = 'AccessibleMapViewport';

export default AccessibleMapViewport;
