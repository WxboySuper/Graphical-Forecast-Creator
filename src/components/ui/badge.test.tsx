/**
 * Badge primitive tests. Verify variant classes and prop/ref forwarding for the
 * shared status badge boundary.
 */
import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import { Badge } from './badge';

describe('Badge', () => {
  it('forwards its ref and props to the rendered div', () => {
    const ref = createRef<HTMLDivElement>();

    render(
      <Badge ref={ref} variant="outline" className="custom-badge" data-testid="badge">
        New
      </Badge>
    );

    const badge = screen.getByTestId('badge');
    expect(ref.current).toBe(badge);
    expect(badge).toHaveClass('custom-badge', 'text-foreground');
  });
});
