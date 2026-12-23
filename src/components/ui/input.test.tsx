/**
 * Input primitive tests. Verify native props, class merging, and ref forwarding
 * for the shared text input boundary.
 */
import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import { Input } from './input';

describe('Input', () => {
  it('forwards its ref and native props to the input element', () => {
    const ref = createRef<HTMLInputElement>();

    render(
      <Input ref={ref} type="search" aria-label="Search forecast" className="custom-input" />
    );

    const input = screen.getByRole('searchbox', { name: 'Search forecast' });
    expect(ref.current).toBe(input);
    expect(input).toHaveClass('custom-input');
  });
});
