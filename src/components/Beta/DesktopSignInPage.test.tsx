/**
 * Desktop sign-in page: signed-out visitors get the Clerk sign-in card, signed-in visitors confirm with one click,
 * and the ticket is only sent to the fixed loopback address the desktop app opened.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import DesktopSignInPage from './DesktopSignInPage';
import { useAuth } from '../../auth/AuthProvider';
import { fetchBetaApi, isBetaClerkD1Mode } from '../../lib/betaApi';
import { openDesktopCallback } from './desktopSignIn';

jest.mock('./desktopSignIn', () => ({
  ...jest.requireActual('./desktopSignIn'),
  openDesktopCallback: jest.fn(),
}));

jest.mock('../../auth/AuthProvider', () => ({ useAuth: jest.fn() }));
jest.mock('../../lib/betaApi', () => ({
  fetchBetaApi: jest.fn(),
  isBetaClerkD1Mode: jest.fn(() => true),
}));
jest.mock('../../auth/clerkUiAdapter', () => ({
  ClerkProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  GoogleOneTap: () => null,
  SignIn: () => <div data-testid="clerk-sign-in" />,
  SignUp: () => <div data-testid="clerk-sign-up" />,
  useSignIn: jest.fn(),
}));

const STATE = 'a'.repeat(64);
const TICKET = 'ticket_desktop_0123456789abcdef';
const mockedUseAuth = useAuth as jest.Mock;
const mockedFetch = fetchBetaApi as jest.Mock;

/** A minimal fetch Response stand-in; jsdom does not provide the Fetch API Response class. */
const fakeResponse = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

const renderAt = (search: string) => render(
  <MemoryRouter initialEntries={[`/desktop-sign-in${search}`]}>
    <DesktopSignInPage />
  </MemoryRouter>,
);

describe('DesktopSignInPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (isBetaClerkD1Mode as jest.Mock).mockReturnValue(true);
  });

  it('asks for a fresh desktop sign-in when the link is incomplete', () => {
    mockedUseAuth.mockReturnValue({ status: 'signed_out', user: null });
    renderAt('?port=80');
    expect(screen.getByText('This sign-in link is incomplete')).toBeTruthy();
    expect(screen.queryByTestId('clerk-sign-in')).toBeNull();
  });

  it('shows the Clerk sign-in card when signed out', () => {
    mockedUseAuth.mockReturnValue({ status: 'signed_out', user: null });
    renderAt(`?port=52000&state=${STATE}`);
    expect(screen.getByTestId('clerk-sign-in')).toBeTruthy();
  });

  it('shows the account email and waits for an explicit click when signed in', () => {
    mockedUseAuth.mockReturnValue({ status: 'signed_in', user: { email: 'pilot@example.test' } });
    renderAt(`?port=52000&state=${STATE}`);
    expect(screen.getByText(/pilot@example.test/)).toBeTruthy();
    expect(mockedFetch).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Continue to GFC desktop' })).toBeTruthy();
  });

  it('requests a ticket with POST on click and never shows the ticket', async () => {
    mockedUseAuth.mockReturnValue({ status: 'signed_in', user: { email: 'pilot@example.test' } });
    mockedFetch.mockResolvedValue(fakeResponse(200, { ticket: TICKET }));
    renderAt(`?port=52000&state=${STATE}`);
    fireEvent.click(screen.getByRole('button', { name: 'Continue to GFC desktop' }));
    await waitFor(() => expect(openDesktopCallback).toHaveBeenCalledWith(`http://127.0.0.1:52000/callback?ticket=${TICKET}&state=${STATE}`));
    expect(mockedFetch).toHaveBeenCalledWith('/api/desktop/sign-in-ticket', { method: 'POST' });
    expect(document.body.textContent).not.toContain(TICKET);
  });

  it('shows a plain retry message and does not navigate when the ticket request fails', async () => {
    mockedUseAuth.mockReturnValue({ status: 'signed_in', user: { email: 'pilot@example.test' } });
    mockedFetch.mockResolvedValue(fakeResponse(502, { error: 'raw provider text' }));
    renderAt(`?port=52000&state=${STATE}`);
    fireEvent.click(screen.getByRole('button', { name: 'Continue to GFC desktop' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('We could not start the sign-in. Please try again in a moment.');
    expect(screen.queryByText(/raw provider text/)).toBeNull();
  });
});
