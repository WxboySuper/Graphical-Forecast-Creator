/**
 * Winter page tests. The telemetry module is mocked because the shell records
 * a usage event on mount, and the map is stubbed because OpenLayers needs a
 * real canvas; the page itself only owns the route frame.
 */
import { render, screen } from '@testing-library/react';
import { WinterPage } from './WinterPage';

jest.mock('../lib/telemetry/events', () => ({ trackEvent: jest.fn() }));
jest.mock('../components/Winter/WinterMap', () => ({
  WinterMap: ({ children, label }: { children?: React.ReactNode; label: string }) => (
    <div data-testid="winter-map" aria-label={label}>{children}</div>
  ),
}));

describe('WinterPage', () => {
  it('renders the Winter workspace inside the page frame', () => {
    render(<WinterPage />);

    expect(screen.getByTestId('winter-page')).toBeInTheDocument();
    expect(screen.getByTestId('winter-workspace')).toBeInTheDocument();
    expect(screen.getByRole('tablist', { name: 'Winter forecast workspace' })).toBeInTheDocument();
  });
});
