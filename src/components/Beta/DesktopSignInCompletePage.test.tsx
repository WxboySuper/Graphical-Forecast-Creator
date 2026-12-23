/**
 * Desktop sign-in completion: the ticket moves out of the URL fragment before anything else runs, Clerk redeems it
 * once, and the user lands on the account page. Failures show a plain message with retry advice.
 */
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import DesktopSignInCompletePage from './DesktopSignInCompletePage';
import { useAuth } from '../../auth/AuthProvider';
import { useSignIn } from '../../auth/clerkUiAdapter';
import { isBetaClerkD1Mode } from '../../lib/betaApi';

jest.mock('../../auth/AuthProvider', () => ({ useAuth: jest.fn() }));
jest.mock('../../lib/betaApi', () => ({ isBetaClerkD1Mode: jest.fn(() => true) }));
jest.mock('../../auth/clerkUiAdapter', () => ({ useSignIn: jest.fn() }));

const TICKET = 'ticket_desktop_0123456789abcdef';
const mockedUseAuth = useAuth as jest.Mock;
const mockedUseSignIn = useSignIn as jest.Mock;

const makeSignIn = (overrides: Partial<{ status: string; createError: unknown }> = {}) => {
  const signIn = {
    status: overrides.status ?? 'complete',
    create: jest.fn(async () => ({ error: overrides.createError ?? null })),
    finalize: jest.fn(async (params?: { navigate?: () => void }) => {
      params?.navigate?.();
      return { error: null };
    }),
  };
  mockedUseSignIn.mockReturnValue({ signIn, errors: {}, fetchStatus: 'idle' });
  return signIn;
};

const renderAt = (url: string) => render(
  <MemoryRouter initialEntries={[url]}>
    <Routes>
      <Route path="/desktop-sign-in/complete" element={<DesktopSignInCompletePage />} />
      <Route path="/account" element={<p>Account page</p>} />
    </Routes>
  </MemoryRouter>,
);

describe('DesktopSignInCompletePage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (isBetaClerkD1Mode as jest.Mock).mockReturnValue(true);
    mockedUseAuth.mockReturnValue({ status: 'signed_out', user: null });
    window.history.replaceState(null, '', '/');
  });

  it('removes the ticket from the address bar and redeems it once', async () => {
    const signIn = makeSignIn();
    window.history.replaceState(null, '', `/desktop-sign-in/complete#ticket=${TICKET}`);
    renderAt(`/desktop-sign-in/complete#ticket=${TICKET}`);
    expect(await screen.findByText('Account page')).toBeTruthy();
    expect(window.location.hash).toBe('');
    expect(signIn.create).toHaveBeenCalledTimes(1);
    expect(signIn.create).toHaveBeenCalledWith({ strategy: 'ticket', ticket: TICKET });
    expect(signIn.finalize).toHaveBeenCalledTimes(1);
  });

  it('goes straight to the account page when already signed in', async () => {
    mockedUseAuth.mockReturnValue({ status: 'signed_in', user: { email: 'pilot@example.test' } });
    const signIn = makeSignIn();
    renderAt(`/desktop-sign-in/complete#ticket=${TICKET}`);
    expect(await screen.findByText('Account page')).toBeTruthy();
    expect(signIn.create).not.toHaveBeenCalled();
  });

  it('never touches Clerk on builds without it', () => {
    (isBetaClerkD1Mode as jest.Mock).mockReturnValue(false);
    renderAt('/desktop-sign-in/complete');
    expect(screen.getByText(/not available here/)).toBeTruthy();
    expect(mockedUseSignIn).not.toHaveBeenCalled();
  });

  it('asks for a fresh sign-in when there is no usable ticket', async () => {
    const signIn = makeSignIn();
    renderAt('/desktop-sign-in/complete');
    expect(await screen.findByRole('alert')).toHaveTextContent('Start sign-in again from GFC desktop.');
    expect(signIn.create).not.toHaveBeenCalled();
  });

  it('shows a plain retry message when Clerk rejects the ticket', async () => {
    makeSignIn({ createError: { message: 'ticket_invalid raw detail' } });
    window.history.replaceState(null, '', `/desktop-sign-in/complete#ticket=${TICKET}`);
    renderAt(`/desktop-sign-in/complete#ticket=${TICKET}`);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('We could not finish signing in. The sign-in link may have expired.');
    expect(alert).toHaveTextContent('Start sign-in again from GFC desktop.');
    expect(document.body.textContent).not.toContain('raw detail');
  });
});
