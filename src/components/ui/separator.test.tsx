/**
 * Separator primitive tests. Verify orientation, decoration semantics, and native
 * attributes at the shared divider boundary.
 */
import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import { Separator } from './separator';

describe('Separator', () => {
  it('renders a decorative horizontal separator by default', () => {
    const { container } = render(<Separator data-testid="separator" />);

    const separator = screen.getByTestId('separator');
    expect(separator).toHaveAttribute('role', 'none');
    expect(separator).not.toHaveAttribute('aria-orientation');
    expect(separator).toHaveClass('h-[1px]', 'w-full');
    // eslint-disable-next-line testing-library/no-node-access -- verifying Separator renders as the root element
    expect(container.firstChild).toBe(separator);
  });

  it('renders an accessible vertical separator when not decorative', () => {
    render(<Separator decorative={false} orientation="vertical" className="custom" />);

    const separator = screen.getByRole('separator');
    expect(separator).toHaveAttribute('aria-orientation', 'vertical');
    expect(separator).toHaveClass('h-full', 'w-[1px]', 'custom');
  });

  it('forwards its ref to the rendered divider', () => {
    const ref = createRef<HTMLDivElement>();
    render(<Separator ref={ref} data-testid="divider" />);

    expect(ref.current).toBe(screen.getByTestId('divider'));
  });
});