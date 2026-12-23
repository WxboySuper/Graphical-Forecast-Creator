import { useEffect, useContext } from 'react';
import { act, render } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import theme from '../store/themeSlice';
import overlays from '../store/overlaysSlice';
import monitor from '../store/monitorSlice';
import { ClerkAuthContextProvider } from './ClerkAuthContextProvider';
import { AuthContext } from './AuthProvider';
import { fetchBetaApi } from '../lib/betaApi';

const mockGetToken = jest.fn().mockResolvedValue('token-without-azp');
const mockUser = { id: 'user_1', primaryEmailAddress: null, phoneNumbers: [], externalAccounts: [] };

const mockClerk = { signOut: jest.fn() };
jest.mock('@clerk/react', () => ({
  useAuth: () => ({ isLoaded: true, isSignedIn: true, getToken: mockGetToken }),
  // Clerk hands out a new user object whenever its client state updates, for example after a token refresh.
  useUser: () => ({ isLoaded: true, user: { ...mockUser } }),
  useClerk: () => mockClerk,
  useReverification: (fn: () => unknown) => () => fn(),
}));

/** Stands in for the metrics and billing providers, which reload whenever the user object changes. */
const Consumer = () => {
  const auth = useContext(AuthContext)!;
  useEffect(() => { if (auth.user) void fetchBetaApi('/api/user/metrics').catch(() => undefined); }, [auth.user, auth.status]);
  return <p>{auth.status}</p>;
};

it('does not hammer the Worker when it rejects the session', async () => {
  const fetchMock = jest.fn(async () => ({ ok: false, status: 401, json: async () => ({ error: 'Sign in required.' }) }));
  global.fetch = fetchMock as unknown as typeof fetch;
  const store = configureStore({ reducer: { theme, overlays, monitor } });
  render(<Provider store={store}><ClerkAuthContextProvider><Consumer /></ClerkAuthContextProvider></Provider>);
  for (let i = 0; i < 20; i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
  const paths = fetchMock.mock.calls.map((call) => String((call as unknown[])[0]));
  expect(paths.filter((path) => path === '/api/me/bootstrap')).toHaveLength(1);
  expect(paths).toHaveLength(1);
});

it('carries history saved under the old account id over to the new one', async () => {
  localStorage.clear();
  const history = '[{"date":"2026-05-01","savedAt":"2026-05-01T12:00:00.000Z","days":{}}]';
  localStorage.setItem('gfc-forecast-ledger-v1:user-firebase_old', history);
  global.fetch = jest.fn(async () => ({
    ok: true, status: 200, json: async () => ({ user: { id: 'user_1', betaAccess: true, legacyUid: 'firebase_old' } }),
  })) as unknown as typeof fetch;
  const store = configureStore({ reducer: { theme, overlays, monitor } });
  const seen: Array<string | null> = [];
  /** Records what was already copied each time the account became visible. */
  const Watcher = () => {
    const auth = useContext(AuthContext)!;
    if (auth.user) seen.push(localStorage.getItem('gfc-forecast-ledger-v1:user-user_1'));
    return null;
  };
  render(<Provider store={store}><ClerkAuthContextProvider><Watcher /></ClerkAuthContextProvider></Provider>);
  for (let i = 0; i < 20; i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.every((value) => value === history)).toBe(true);
});
