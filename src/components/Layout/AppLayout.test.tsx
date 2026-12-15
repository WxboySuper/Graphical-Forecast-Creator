/**
 * App-layout test suite. Verifies provider wiring, route-aware layout behavior,
 * theme handling, and forecast shell interactions.
 */
import mockReact from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { BrowserRouter } from 'react-router';
import appModeReducer from '../../store/appModeSlice';
import forecastReducer from '../../store/forecastSlice';
import themeReducer, { toggleDarkMode } from '../../store/themeSlice';
import AppLayout from './AppLayout';

/** Counts how many times the documentation panel mounts, so the test can detect remounts. */
const mockDocumentationMounts = { current: 0 };

const createMockStore = () =>
  configureStore({
    reducer: {
      appMode: appModeReducer,
      forecast: forecastReducer,
      theme: themeReducer,
    },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({ serializableCheck: false, immutableCheck: false }),
  });

const renderWithRouter = (ui: mockReact.ReactElement, store = createMockStore()) => {
  return render(
    <BrowserRouter>
      <Provider store={store}>
        {ui}
      </Provider>
    </BrowserRouter>
  );
};

jest.mock('react-router', () => ({
  ...jest.requireActual('react-router'),
  Outlet: () => mockReact.createElement('div', { 'data-testid': 'test-content' }),
  useNavigate: () => jest.fn(),
  Link: ({ children }: { children: mockReact.ReactNode }) => mockReact.createElement('a', null, children),
}));

jest.mock('../AlertBanner', () => ({
  AlertBanner: () => mockReact.createElement('div', { 'data-testid': 'alert-banner' }),
}));

jest.mock('./Navbar', () => ({
  Navbar: ({
    onToggleDocumentation,
    onViewTerms,
    onViewPrivacyPolicy,
  }: {
    onToggleDocumentation: () => void;
    onViewTerms: () => void;
    onViewPrivacyPolicy: () => void;
  }) =>
    mockReact.createElement('nav', { 'data-testid': 'navbar' }, [
      mockReact.createElement('button', { key: 'docs', onClick: onToggleDocumentation }, 'Docs'),
      mockReact.createElement('button', { key: 'terms', onClick: onViewTerms }, 'Terms'),
      mockReact.createElement('button', { key: 'privacy', onClick: onViewPrivacyPolicy }, 'Privacy'),
    ]),
}));

jest.mock('../Documentation/Documentation', () => ({
  __esModule: true,
  default: ({ onClose }: { onClose: () => void }) => {
    mockReact.useEffect(() => {
      mockDocumentationMounts.current += 1;
    }, []);
    return mockReact.createElement('div', { 'data-testid': 'docs' }, [
      mockReact.createElement('span', { key: 'label' }, 'Docs panel'),
      mockReact.createElement('button', { key: 'close', onClick: onClose }, 'Close Docs'),
    ]);
  },
}));

jest.mock('../Toast/Toast', () => ({
  ToastManager: ({ toasts, onDismiss }: { toasts: Array<{ id: string; message: string }>; onDismiss: (id: string) => void }) =>
    mockReact.createElement('div', { 'data-testid': 'toast' }, toasts.map((toast) =>
      mockReact.createElement('button', { key: toast.id, onClick: () => onDismiss(toast.id) }, toast.message)
    )),
}));

jest.mock('../ToS/ToSModal', () => ({
  __esModule: true,
  default: ({ onClose }: { onClose: () => void }) =>
    mockReact.createElement('div', { 'data-testid': 'tos' }, mockReact.createElement('button', { onClick: onClose }, 'Close Terms')),
}));

jest.mock('../PrivacyPolicy/PrivacyPolicyModal', () => ({
  __esModule: true,
  default: ({ onClose }: { onClose: () => void }) =>
    mockReact.createElement('div', { 'data-testid': 'privacy' }, mockReact.createElement('button', { onClick: onClose }, 'Close Privacy')),
}));

jest.mock('../PremiumUpgradeSurvey/PremiumUpgradeSurveyPrompt', () => ({
  __esModule: true,
  default: () => null,
}));

describe('AppLayout', () => {
  beforeEach(() => {
    mockDocumentationMounts.current = 0;
  });

  it('renders routed content within the app layout', () => {
    renderWithRouter(<AppLayout />);
    
    expect(screen.getByTestId('test-content')).toBeInTheDocument();
  });

  it('skips keyboard users past the navbar to the main landmark', () => {
    renderWithRouter(<AppLayout />);
    const skipLink = screen.getByRole('link', { name: 'Skip to main content' });
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main-content');
    fireEvent.click(skipLink);
    expect(main).toHaveFocus();
  });

  it('renders the navbar', () => {
    renderWithRouter(<AppLayout />);
    expect(screen.getByTestId('navbar')).toBeInTheDocument();
  });

  it('opens and closes documentation, terms, and privacy viewers', () => {
    renderWithRouter(<AppLayout />);

    fireEvent.click(screen.getByText('Docs'));
    expect(screen.getByTestId('docs')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('docs')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Docs'));
    fireEvent.click(screen.getByText('Close Docs'));
    expect(screen.queryByTestId('docs')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Terms'));
    expect(screen.getByTestId('tos')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Close Terms'));
    expect(screen.queryByTestId('tos')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Privacy'));
    expect(screen.getByTestId('privacy')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Close Privacy'));
    expect(screen.queryByTestId('privacy')).not.toBeInTheDocument();
  });

  it('traps focus in the documentation drawer and returns it to the opener', () => {
    renderWithRouter(<AppLayout />);
    const opener = screen.getByText('Docs');
    opener.focus();
    fireEvent.click(opener);

    const close = screen.getByText('Close Docs');
    expect(close).toHaveFocus();
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(close).toHaveFocus();
    // The background is hidden from assistive technology while the drawer is open.
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('docs')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('does not throw when Ctrl/Cmd keydown omits KeyboardEvent.key', () => {
    renderWithRouter(<AppLayout />);

    const event = new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true });
    Object.defineProperty(event, 'key', { value: undefined });

    expect(() => window.dispatchEvent(event)).not.toThrow();
  });

  it('keeps an open documentation panel mounted when the layout re-renders for unrelated state', () => {
    const store = createMockStore();
    renderWithRouter(<AppLayout />, store);

    fireEvent.click(screen.getByText('Docs'));
    expect(screen.getByTestId('docs')).toBeInTheDocument();
    expect(mockDocumentationMounts.current).toBe(1);

    act(() => {
      store.dispatch(toggleDarkMode());
    });

    expect(screen.getByTestId('docs')).toBeInTheDocument();
    expect(mockDocumentationMounts.current).toBe(1);
  });
});
