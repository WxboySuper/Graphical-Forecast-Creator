/**
 * Winter page tests. The route renders this page directly, so it must restore
 * the saved Winter session on mount and write edits back to this device.
 * The telemetry module is mocked because the shell records a usage event.
 * The map is mocked because jsdom has no canvas for OpenLayers.
 */
import { MemoryRouter } from 'react-router';
import { act, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import winterReducer, {
  selectWinterForecast,
  setWinterDiscussion,
} from '../store/winterSlice';
import { createInitialWinterForecast } from '../types/winter';
import { getWinterAutoSaveKey } from '../hooks/useWinterAutoSave';
import { saveWinterAutosave } from '../utils/winterPersistence';
import { WinterPage } from './WinterPage';

jest.mock('../lib/telemetry/events', () => ({ trackEvent: jest.fn() }));
jest.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ user: null, status: 'signed_out' }) }));
jest.mock('../components/Mesoscale/MesoscaleMap', () => ({
  MesoscaleMap: () => <div data-testid="winter-map-mock" />,
}));

/** Builds a store with only the Winter reducer. */
const makeStore = () => configureStore({ reducer: { winter: winterReducer } });

/** Renders the page in a store and returns that store. */
const renderPage = (store = makeStore()) => {
  render(
    <MemoryRouter>
      <Provider store={store}><WinterPage /></Provider>
    </MemoryRouter>,
  );
  return store;
};

describe('WinterPage', () => {
  beforeEach(() => {
    localStorage.clear();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('restores the saved Winter session when the page opens', () => {
    saveWinterAutosave({ ...createInitialWinterForecast(), discussion: 'Saved before reload.' }, null);
    const store = renderPage();
    expect(selectWinterForecast(store.getState()).discussion).toBe('Saved before reload.');
  });

  test('restores the on-device session again after remounting', () => {
    const first = render(
      <MemoryRouter>
        <Provider store={makeStore()}><WinterPage /></Provider>
      </MemoryRouter>,
    );
    first.unmount();

    saveWinterAutosave({ ...createInitialWinterForecast(), discussion: 'Saved while away.' }, null);
    const store = renderPage();
    expect(selectWinterForecast(store.getState()).discussion).toBe('Saved while away.');
  });

  test('preserves a rejected stored save until the forecast changes', () => {
    const corrupt = JSON.stringify({ schemaVersion: 1, workspaceId: 'severe', forecast: {} });
    localStorage.setItem(getWinterAutoSaveKey(null), corrupt);
    const store = renderPage();

    act(() => { jest.advanceTimersByTime(5000); });
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    expect(localStorage.getItem(getWinterAutoSaveKey(null))).toBe(corrupt);

    act(() => { store.dispatch(setWinterDiscussion('Typed after the bad save.')); });
    act(() => { jest.advanceTimersByTime(5000); });
    expect(localStorage.getItem(getWinterAutoSaveKey(null))).toContain('Typed after the bad save.');
  });

  test('renders the Winter shell inside the page frame', () => {
    renderPage();
    expect(screen.getByTestId('winter-page')).toBeInTheDocument();
    expect(screen.getByTestId('winter-workspace')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Map/ })).toBeInTheDocument();
  });

  test('flushes Winter edits on pagehide before the autosave delay', () => {
    const store = renderPage();
    act(() => { store.dispatch(setWinterDiscussion('Typed just before closing.')); });
    expect(localStorage.getItem(getWinterAutoSaveKey(null))).toBeNull();
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    expect(localStorage.getItem(getWinterAutoSaveKey(null))).toContain('Typed just before closing.');
  });

  test('saves Winter edits to this device after the autosave delay', () => {
    const store = renderPage();
    act(() => { store.dispatch(setWinterDiscussion('Written on the page.')); });
    expect(localStorage.getItem(getWinterAutoSaveKey(null))).toBeNull();
    act(() => { jest.advanceTimersByTime(5000); });
    expect(localStorage.getItem(getWinterAutoSaveKey(null))).toContain('Written on the page.');
  });
});
