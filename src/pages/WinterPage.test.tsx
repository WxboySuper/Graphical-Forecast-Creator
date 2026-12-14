/**
 * Winter page tests. The telemetry module is mocked because the shell records
 * a usage event on mount; the page itself only owns the route frame.
 */
import { render, screen } from '@testing-library/react';
import { WinterPage } from './WinterPage';

jest.mock('../lib/telemetry/events', () => ({ trackEvent: jest.fn() }));

describe('WinterPage', () => {
  it('renders the Winter shell inside the page frame', () => {
    render(<WinterPage />);

    expect(screen.getByTestId('winter-page')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Winter workspace' })).toBeInTheDocument();
  });
});
