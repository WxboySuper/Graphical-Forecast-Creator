/**
 * Button primitive tests. Verify ref forwarding for the native button and the
 * Radix Slot-backed asChild form.
 */
import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import { Button } from './button';

describe('Button', () => {
  it('forwards its ref to the rendered button', () => {
    const ref = createRef<HTMLButtonElement>();

    render(
      <Button ref={ref} className="custom-button">
        Save
      </Button>
    );

    const button = screen.getByRole('button', { name: 'Save' });
    expect(ref.current).toBe(button);
    expect(button).toHaveClass('custom-button');
  });

  it('forwards its ref through Slot when asChild is set', () => {
    const ref = createRef<HTMLButtonElement>();

    render(
      <Button asChild ref={ref}>
        <a href="/forecast">Forecast</a>
      </Button>
    );

    const link = screen.getByRole('link', { name: 'Forecast' });
    expect(ref.current).toBe(link);
  });
});
