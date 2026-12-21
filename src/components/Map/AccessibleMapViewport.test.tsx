/**
 * Unit tests for AccessibleMapViewport: verifies focusability, ARIA semantics,
 * hidden keyboard instructions, and ref forwarding.
 */
import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import { AccessibleMapViewport, DEFAULT_MAP_INSTRUCTIONS } from './AccessibleMapViewport';

describe('AccessibleMapViewport', () => {
  it('renders a focusable interactive map region with linked keyboard instructions', () => {
    const ref = createRef<HTMLDivElement>();
    render(
      <AccessibleMapViewport
        ref={ref}
        label="Forecast map"
        className="custom-map"
        data-testid="forecast-viewport"
      />,
    );

    const viewport = screen.getByRole('region', { name: 'Forecast map' });
    expect(viewport).toBe(ref.current);
    expect(viewport).toHaveAttribute('tabindex', '0');
    expect(viewport).toHaveAttribute('aria-roledescription', 'interactive map');
    expect(viewport).toHaveAttribute('data-accessible-map-viewport', 'true');
    expect(viewport).toHaveAttribute('data-testid', 'forecast-viewport');
    expect(viewport).toHaveClass('accessible-map-viewport', 'custom-map');
    expect(viewport).toHaveAccessibleDescription(DEFAULT_MAP_INSTRUCTIONS);

    const describedById = viewport.getAttribute('aria-describedby');
    expect(describedById).toBeTruthy();
    const instructionsEl = screen.getByText(DEFAULT_MAP_INSTRUCTIONS);
    expect(instructionsEl).toHaveAttribute('id', describedById);
    expect(instructionsEl).toHaveClass('accessible-map-viewport__instructions');
    expect(instructionsEl).toHaveTextContent(/arrow keys/i);
    expect(instructionsEl).toHaveTextContent(/plus and minus/i);
  });

  it('supports custom keyboard instructions when provided', () => {
    render(
      <AccessibleMapViewport
        label="Winter forecast map"
        instructions="Custom map keyboard instructions."
      />,
    );

    const viewport = screen.getByRole('region', { name: 'Winter forecast map' });
    expect(viewport).toHaveAccessibleDescription('Custom map keyboard instructions.');
  });
});
