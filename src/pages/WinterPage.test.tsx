/**
 * Winter page tests. The layout workspace is stubbed because the page itself
 * only owns the full-height route frame and picks the sidebar layout.
 */
import { render, screen } from '@testing-library/react';
import { WinterPage } from './WinterPage';

jest.mock('../components/Winter/sidebar/WinterSidebarWorkspace', () => ({
  WinterSidebarWorkspace: () => <div>Winter workspace mock</div>,
}));
jest.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ user: null, status: 'signed_out' }) }));

describe('WinterPage', () => {
  it('renders the sidebar layout inside the full-height page frame', () => {
    render(<WinterPage />);

    const page = screen.getByTestId('winter-page');
    expect(page).toHaveAttribute('data-winter-layout', 'sidebar');
    expect(screen.getByText('Winter workspace mock')).toBeInTheDocument();
  });
});
