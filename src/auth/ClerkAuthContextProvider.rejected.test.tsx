import React, { useEffect, useContext } from 'react';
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
