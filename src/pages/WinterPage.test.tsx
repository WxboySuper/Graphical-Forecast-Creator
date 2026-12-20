/**
 * Winter page tests. The layout workspace is stubbed because the page itself
 * only owns the full-height route frame and picks the sidebar layout.
 */
import { render, screen } from '@testing-library/react';
import { getWinterLayout, WinterPage } from './WinterPage';

jest.mock('../components/Winter/sidebar/WinterSidebarWorkspace', () => ({
  WinterSidebarWorkspace: () => <div>Winter workspace mock</div>,
}));
jest.mock('../components/Winter/bottom/WinterBottomWorkspace', () => ({
  WinterBottomWorkspace: () => <div>Winter bottom workspace mock</div>,
}));
jest.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ user: null, status: 'signed_out' }) }));

describe('WinterPage', () => {
  afterEach(() => window.history.replaceState({}, '', '/forecast/winter'));

  it('renders the sidebar layout inside the full-height page frame', () => {
    render(<WinterPage />);

    const page = screen.getByTestId('winter-page');
    expect(page).toHaveAttribute('data-winter-layout', 'sidebar');
    expect(screen.getByText('Winter workspace mock')).toBeInTheDocument();
  });

  it('selects the bottom layout from the beta testing query parameter', () => {
    window.history.replaceState({}, '', '/forecast/winter?winterLayout=bottom');
    render(<WinterPage />);

    expect(screen.getByTestId('winter-page')).toHaveAttribute('data-winter-layout', 'bottom');
    expect(screen.getByText('Winter bottom workspace mock')).toBeInTheDocument();
  });

  it('uses the sidebar layout for missing or unknown layout values', () => {
    expect(getWinterLayout('')).toBe('sidebar');
    expect(getWinterLayout('?winterLayout=unknown')).toBe('sidebar');
  });
});
