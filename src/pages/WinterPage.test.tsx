/**
 * Winter page tests. The telemetry module is mocked because the workspace
 * records a usage event on mount; the page itself only owns the route frame.
 */
import { MemoryRouter } from 'react-router';
import { render, screen } from '@testing-library/react';
import { WinterPage } from './WinterPage';

jest.mock('../lib/telemetry/events', () => ({ trackEvent: jest.fn() }));
jest.mock('../components/Mesoscale/MesoscaleMap', () => ({
  MesoscaleMap: () => <div data-testid="winter-map-mock" />,
}));

describe('WinterPage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders the Winter workspace inside the page frame', () => {
    render(
      <MemoryRouter>
        <WinterPage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('winter-page')).toBeInTheDocument();
    expect(screen.getByTestId('winter-workspace')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Map/ })).toBeInTheDocument();
  });
});
