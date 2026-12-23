/**
 * Autosave conflict notice: appears only while this tab's Severe autosave is
 * paused by another tab, offers the two recovery choices, and reports each
 * choice to telemetry.
 */
import { Provider } from 'react-redux';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import forecastReducer, { setMapView } from '../../store/forecastSlice';
import { getAutoSaveStorageKey, markAutoSaveRestored, resolveAutoSaveConflict, useAutoSave } from '../../hooks/useAutoSave';
import { serializeForecast } from '../../utils/fileUtils';
import { trackEvent } from '../../lib/telemetry/events';
import { reloadAutoSaveFromOtherTab } from '../../pages/forecastPageController';
import { resetAutoSaveVersionGuard } from '../../hooks/autoSaveVersionGuard';
import { AutoSaveConflictNotice, type AutoSaveConflictNoticeProps } from './AutoSaveConflictNotice';

jest.mock('../../utils/fileUtils', () => ({
  serializeForecast: jest.fn(),
}));
jest.mock('../../lib/telemetry/events', () => ({
  trackEvent: jest.fn(),
}));
jest.mock('../../pages/forecastPageController', () => ({
  ...jest.requireActual('../../pages/forecastPageController'),
  reloadAutoSaveFromOtherTab: jest.fn(),
}));

const KEY = getAutoSaveStorageKey(undefined, 'severe');
const payloadAtZoom = (zoom: number): string =>
  JSON.stringify({ schemaVersion: 1, workspaceId: 'severe', forecast: { zoom } });

const createStore = () =>
  configureStore({
    reducer: { forecast: forecastReducer },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({ serializableCheck: false, immutableCheck: false }),
  });

describe('AutoSaveConflictNotice', () => {
  let store: ReturnType<typeof createStore>;
  const addToast = jest.fn();

  let pageProps: Partial<AutoSaveConflictNoticeProps> = {};

  const Harness = () => {
    useAutoSave(undefined, 'severe');
    return <AutoSaveConflictNotice userId={undefined} workspaceId="severe" addToast={addToast} {...pageProps} />;
  };

  beforeEach(() => {
    jest.useFakeTimers();
    localStorage.clear();
    resetAutoSaveVersionGuard();
    jest.mocked(trackEvent).mockClear();
    jest.mocked(reloadAutoSaveFromOtherTab).mockReset().mockImplementation(() => {
      resolveAutoSaveConflict(KEY);
      return true;
    });
    addToast.mockClear();
    pageProps = {};
    (serializeForecast as jest.Mock).mockReset().mockImplementation(
      (_cycle: unknown, mapView: { zoom: number }) => ({ zoom: mapView.zoom }),
    );
    store = createStore();
  });

  /** Mounts this tab's editor for a case and records its restored (empty) baseline. */
  const mountTab = () => {
    render(
      <Provider store={store}>
        <Harness />
      </Provider>,
    );
    markAutoSaveRestored(undefined, 'severe');
  };

  afterEach(() => {
    jest.useRealTimers();
    localStorage.clear();
  });

  /** Saves this tab at zoom 6, then makes another tab save zoom 9 and this tab edit again. */
  const causeConflict = () => {
    act(() => {
      store.dispatch(setMapView({ center: [35, -97], zoom: 6 }));
    });
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    act(() => {
      localStorage.setItem(KEY, payloadAtZoom(9));
      window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: payloadAtZoom(9) }));
    });
  };

  test('stays hidden for a single tab', () => {
    mountTab();
    act(() => {
      store.dispatch(setMapView({ center: [35, -97], zoom: 6 }));
      jest.advanceTimersByTime(5000);
    });

    expect(screen.queryByRole('alert')).toBeNull();
    expect(trackEvent).not.toHaveBeenCalledWith('autosave_conflict_shown', 'severe');
  });

  test('appears with both recovery choices and records that it was shown', () => {
    mountTab();
    causeConflict();

    const notice = screen.getByRole('alert');
    expect(notice).toHaveTextContent('Another tab changed this forecast');
    expect(screen.getByRole('button', { name: "Load other tab's version" })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Keep this tab's version" })).toBeInTheDocument();
    expect(trackEvent).toHaveBeenCalledWith('autosave_conflict_shown', 'severe');
  });

  test("Load other tab's version loads the other version and hides the notice", () => {
    mountTab();
    causeConflict();

    fireEvent.click(screen.getByRole('button', { name: "Load other tab's version" }));

    expect(reloadAutoSaveFromOtherTab).toHaveBeenCalledWith(expect.objectContaining({
      userId: undefined,
      workspaceId: 'severe',
    }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(trackEvent).toHaveBeenCalledWith('autosave_conflict_resolved', 'severe:load_other');
  });

  test("Load other tab's version tells the page the editor was replaced, so discussion text resets", () => {
    const onDiscussionReplaced = jest.fn();
    pageProps = { onDiscussionReplaced };
    mountTab();
    causeConflict();

    fireEvent.click(screen.getByRole('button', { name: "Load other tab's version" }));

    expect(onDiscussionReplaced).toHaveBeenCalledTimes(1);
  });

  test("Load other tab's version clears the cloud selection so the loaded version cannot sync into it", () => {
    const onCloudSelectionCleared = jest.fn();
    pageProps = { onCloudSelectionCleared };
    mountTab();
    causeConflict();

    fireEvent.click(screen.getByRole('button', { name: "Load other tab's version" }));

    expect(onCloudSelectionCleared).toHaveBeenCalledTimes(1);
  });

  test("Load other tab's version keeps the notice when the other version cannot be read", () => {
    mountTab();
    causeConflict();
    jest.mocked(reloadAutoSaveFromOtherTab).mockReturnValue(false);

    fireEvent.click(screen.getByRole('button', { name: "Load other tab's version" }));

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(trackEvent).not.toHaveBeenCalledWith('autosave_conflict_resolved', 'severe:load_other');
  });

  test('offers no load choice when the other tab cleared the saved forecast', () => {
    mountTab();
    causeConflict();
    act(() => {
      localStorage.removeItem(KEY);
      window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: null }));
    });

    expect(screen.getByRole('alert')).toHaveTextContent('Another tab cleared this forecast');
    expect(screen.queryByRole('button', { name: "Load other tab's version" })).toBeNull();
    expect(screen.getByRole('button', { name: "Keep this tab's version" })).toBeInTheDocument();
  });

  test("Keep this tab's version saves this tab's state, hides the notice and records the choice", () => {
    mountTab();
    causeConflict();
    act(() => {
      store.dispatch(setMapView({ center: [35, -97], zoom: 7 }));
    });

    fireEvent.click(screen.getByRole('button', { name: "Keep this tab's version" }));

    expect(localStorage.getItem(KEY)).toBe(payloadAtZoom(7));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(trackEvent).toHaveBeenCalledWith('autosave_conflict_resolved', 'severe:keep_this');
  });
});
