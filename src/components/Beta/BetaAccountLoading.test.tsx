import React from 'react';
import { act, render, screen } from '@testing-library/react';
import BetaAccountLoading from './BetaAccountLoading';

describe('BetaAccountLoading', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('shows only the loading message at first', () => {
    render(<BetaAccountLoading />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading your beta account');
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('explains and offers a retry when sign-in never loads', () => {
    render(<BetaAccountLoading />);
    act(() => { jest.advanceTimersByTime(15_000); });
    expect(screen.getByRole('alert')).toHaveTextContent('taking longer than it should');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
