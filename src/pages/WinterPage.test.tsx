/**
 * Winter page tests. The layout workspace is stubbed because the page itself
 * only owns the full-height route frame and picks the sidebar layout.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate, useSearchParams } from 'react-router';
import { getWinterLayout, WinterPage } from './WinterPage';

jest.mock('../components/Winter/sidebar/WinterSidebarWorkspace', () => ({
  WinterSidebarWorkspace: () => <div>Winter workspace mock</div>,
}));
jest.mock('../components/Winter/bottom/WinterBottomWorkspace', () => ({
  WinterBottomWorkspace: ({ headerExtra }: { headerExtra?: React.ReactNode }) => <><div>Winter bottom workspace mock</div>{headerExtra}</>,
}));
jest.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ user: null, status: 'signed_out' }) }));

const NavigateToDefault = () => {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate('/forecast/winter')}>Default Winter URL</button>;
};

const NavigateBack = () => {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(-1)}>Back</button>;
};

describe('WinterPage', () => {
  afterEach(() => window.history.replaceState({}, '', '/forecast/winter'));

  beforeEach(() => window.localStorage.clear());

  it('renders the sidebar layout inside the full-height page frame', () => {
    render(<MemoryRouter><WinterPage /></MemoryRouter>);

    const page = screen.getByTestId('winter-page');
    expect(page).toHaveAttribute('data-winter-layout', 'sidebar');
    expect(screen.getByText('Winter workspace mock')).toBeInTheDocument();
  });

  it('selects the bottom layout from the beta testing query parameter', () => {
    render(<MemoryRouter initialEntries={['/forecast/winter?winterLayout=bottom']}><WinterPage /></MemoryRouter>);

    expect(screen.getByTestId('winter-page')).toHaveAttribute('data-winter-layout', 'bottom');
    expect(screen.getByText('Winter bottom workspace mock')).toBeInTheDocument();
  });

  it('uses the sidebar layout for missing or unknown layout values', () => {
    expect(getWinterLayout(null)).toBe('sidebar');
    expect(getWinterLayout('unknown')).toBe('sidebar');
    render(<MemoryRouter initialEntries={['/forecast/winter?winterLayout=unknown']}><WinterPage /></MemoryRouter>);
    expect(screen.getByTestId('winter-page')).toHaveAttribute('data-winter-layout', 'sidebar');
    expect(screen.getByText('Winter workspace mock')).toBeInTheDocument();
  });

  it('uses the stored layout when the URL has no explicit choice', () => {
    window.localStorage.setItem('gfc-winter-layout', 'bottom');
    render(<MemoryRouter><WinterPage /></MemoryRouter>);
    expect(screen.getByTestId('winter-page')).toHaveAttribute('data-winter-layout', 'bottom');
  });

  it('lets the URL override a stored layout and updates both URL and preference from the switch', async () => {
    window.localStorage.setItem('gfc-winter-layout', 'bottom');
    const Location = () => {
      const [params] = useSearchParams();
      return <output data-testid="winter-query">{params.get('winterLayout') ?? 'none'}</output>;
    };
    render(<MemoryRouter initialEntries={['/forecast/winter?winterLayout=sidebar']}><WinterPage /><Location /></MemoryRouter>);
    expect(screen.getByTestId('winter-page')).toHaveAttribute('data-winter-layout', 'sidebar');
    window.localStorage.removeItem('gfc-winter-layout');
    fireEvent.click(screen.getByRole('button', { name: 'Use bottom tabs layout' }));
    await waitFor(() => expect(screen.getByTestId('winter-query')).toHaveTextContent('bottom'));
    expect(window.localStorage.getItem('gfc-winter-layout')).toBe('bottom');
    expect(screen.getByTestId('winter-page')).toHaveAttribute('data-winter-layout', 'bottom');
  });

  it('replaces the current history entry when changing the layout', async () => {
    const Location = () => {
      const [params] = useSearchParams();
      const location = useLocation();
      return <output data-testid="winter-query-history">{location.pathname}:{params.get('winterLayout') ?? 'none'}</output>;
    };
    render(<MemoryRouter initialEntries={['/prior', '/forecast/winter?source=test']} initialIndex={1}><WinterPage /><Location /><NavigateBack /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Use bottom tabs layout' }));
    await waitFor(() => expect(screen.getByTestId('winter-query-history')).toHaveTextContent('/forecast/winter:bottom'));
    fireEvent.click(screen.getByRole('button', { name: 'Use sidebar layout' }));
    await waitFor(() => expect(screen.getByTestId('winter-query-history')).toHaveTextContent('/forecast/winter:sidebar'));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(screen.getByTestId('winter-query-history')).toHaveTextContent('/prior:none'));
  });

  it('reacts when router navigation removes the layout query parameter', async () => {
    render(<MemoryRouter initialEntries={['/forecast/winter?winterLayout=bottom']}><NavigateToDefault /><WinterPage /></MemoryRouter>);
    expect(screen.getByTestId('winter-page')).toHaveAttribute('data-winter-layout', 'bottom');
    fireEvent.click(screen.getByRole('button', { name: 'Default Winter URL' }));
    await waitFor(() => expect(screen.getByTestId('winter-page')).toHaveAttribute('data-winter-layout', 'sidebar'));
  });
});
