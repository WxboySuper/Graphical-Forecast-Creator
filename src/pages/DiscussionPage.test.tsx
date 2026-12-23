/**
 * Discussion page tests. Verify discussion editing, loading, and forecast-context behavior.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, useSearchParams } from 'react-router';
import { DiscussionPage } from './DiscussionPage';
import { runExitPublishers } from '../utils/autoSaveExit';
import forecastReducer, { setDiscussionGroupings, setForecastDay, setWorkflowActive } from '../store/forecastSlice';
import overlaysReducer from '../store/overlaysSlice';
import stormReportsReducer from '../store/stormReportsSlice';
import appModeReducer from '../store/appModeSlice';
import themeReducer from '../store/themeSlice';
import verificationReducer from '../store/verificationSlice';

jest.mock('../auth/AuthProvider', () => ({
  useAuth: jest.fn(),
}));

jest.mock('react-router', () => ({
  ...jest.requireActual('react-router'),
  useOutletContext: () => ({
    addToast: jest.fn(),
  }),
}));

const mockUseAuth = jest.requireMock('../auth/AuthProvider').useAuth as jest.Mock;

const createStore = () =>
  configureStore({
    reducer: {
      forecast: forecastReducer,
      overlays: overlaysReducer,
      stormReports: stormReportsReducer,
      appMode: appModeReducer,
      theme: themeReducer,
      verification: verificationReducer,
    },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({
        serializableCheck: false,
        immutableCheck: false,
      }),
  });

const ChangeUrlButton: React.FC<{ label: string; parameter: string; value: string }> = ({ label, parameter, value }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const changeUrl = () => {
    const params = new URLSearchParams(searchParams);
    params.set(parameter, value);
    setSearchParams(params);
  };
  return <button type="button" onClick={changeUrl}>{label}</button>;
};

const renderEmbeddedDiscussion = (options: {
  groupings: Parameters<typeof setDiscussionGroupings>[0];
  initialGroup: string;
  currentDay?: Parameters<typeof setForecastDay>[0];
  urlChange?: { label: string; parameter: string; value: string };
}) => {
  mockUseAuth.mockReturnValue({
    syncedSettings: { defaultForecasterName: '' },
    user: { displayName: '' },
  });

  const store = createStore();
  store.dispatch(setDiscussionGroupings(options.groupings));
  store.dispatch(setWorkflowActive(true));
  if (options.currentDay !== undefined) store.dispatch(setForecastDay(options.currentDay));

  const rendered = render(
    <MemoryRouter initialEntries={[`/forecast/severe?surface=discussion&group=${options.initialGroup}`]}>
      <Provider store={store}>
        <DiscussionPage embedded />
        {options.urlChange && <ChangeUrlButton {...options.urlChange} />}
      </Provider>
    </MemoryRouter>,
  );

  return { store, ...rendered };
};

describe('DiscussionPage', () => {
  test('uses the synced default forecaster name when no discussion exists yet', () => {
    mockUseAuth.mockReturnValue({
      syncedSettings: {
        defaultForecasterName: 'WeatherboySuper',
      },
      user: {
        displayName: 'Fallback Name',
      },
    });

    render(
      <MemoryRouter>
        <Provider store={createStore()}>
          <DiscussionPage />
        </Provider>
      </MemoryRouter>
    );

    expect(screen.getByDisplayValue('WeatherboySuper')).toBeInTheDocument();
  });

  test('preserves unsaved scope text as a draft when changing grouping', () => {
    mockUseAuth.mockReturnValue({
      syncedSettings: { defaultForecasterName: '' },
      user: { displayName: '' },
    });

    const store = createStore();
    store.dispatch(setDiscussionGroupings([
      { id: 'day-1', label: 'Day 1', days: [1], discussionDay: 1 },
      { id: 'day-2', label: 'Day 2', days: [2], discussionDay: 2 },
    ]));

    render(
      <MemoryRouter>
        <Provider store={store}>
          <DiscussionPage />
        </Provider>
      </MemoryRouter>
    );

    fireEvent.change(screen.getByPlaceholderText(/Write your forecast discussion here/i), {
      target: { value: 'Unsaved scope text' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'Discussion scope' }), { target: { value: 'day-2' } });

    const state = store.getState().forecast;
    expect(state.discussionDraftsByScope['day-1']?.diyContent).toBe('Unsaved scope text');
    expect(state.forecastCycle.days[1].discussion).toBeUndefined();
  });

  test('renders the live preview card without the light card surface so dark mode matches the panel', () => {
    renderEmbeddedDiscussion({
      groupings: [{ id: 'day-1', label: 'Day 1', days: [1], discussionDay: 1 }],
      initialGroup: 'day-1',
    });

    const card = document.querySelector('.discussion-preview-card');
    expect(card).not.toBeNull();
    expect(card).not.toHaveClass('bg-card');
  });

  test('honors the requested discussion day when opening a workflow link', async () => {
    const { store } = renderEmbeddedDiscussion({
      groupings: [
        { id: 'day-1', label: 'Day 1', days: [1], discussionDay: 1 },
        { id: 'day-2', label: 'Day 2', days: [2], discussionDay: 2 },
      ],
      initialGroup: 'day-2',
    });

    await waitFor(() => expect(store.getState().forecast.forecastCycle.currentDay).toBe(2));
    expect(screen.getByRole('combobox', { name: 'Discussion scope' })).toHaveValue('day-2');
  });

  test('keeps a selected map day when the embedded discussion URL changes within a multi-day grouping', async () => {
    const { store } = renderEmbeddedDiscussion({
      groupings: [
        { id: 'day4-8', label: 'Days 4–8', days: [4, 5, 6, 7, 8], discussionDay: 4 },
      ],
      initialGroup: 'day4-8',
      currentDay: 6,
      urlChange: { label: 'Change layout', parameter: 'layout', value: 'panel' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Change layout' }));
    await waitFor(() => expect(store.getState().forecast.forecastCycle.currentDay).toBe(6));
    expect(screen.getByText('Days 4–8')).toBeInTheDocument();
  });

  test('syncs the map day when the embedded discussion grouping changes without a map-day change', async () => {
    const { store } = renderEmbeddedDiscussion({
      groupings: [
        { id: 'day4-8', label: 'Days 4–8', days: [4, 5, 6, 7, 8], discussionDay: 4 },
        { id: 'day-2', label: 'Day 2', days: [2], discussionDay: 2 },
      ],
      initialGroup: 'day4-8',
      currentDay: 6,
      urlChange: { label: 'Select Day 2 discussion', parameter: 'group', value: 'day-2' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Select Day 2 discussion' }));

    await waitFor(() => expect(store.getState().forecast.forecastCycle.currentDay).toBe(2));
    expect(screen.getByRole('combobox', { name: 'Discussion scope' })).toHaveValue('day-2');
  });

  test('keeps unsaved drafts across unmounts without mixing forecast days', () => {
    mockUseAuth.mockReturnValue({
      syncedSettings: { defaultForecasterName: '' },
      user: { displayName: '' },
    });

    const store = createStore();
    const renderPage = () => render(
      <MemoryRouter>
        <Provider store={store}>
          <DiscussionPage />
        </Provider>
      </MemoryRouter>
    );

    const dayOnePage = renderPage();
    fireEvent.change(screen.getByPlaceholderText(/Write your forecast discussion here/i), {
      target: { value: 'Day 1 draft' },
    });
    dayOnePage.unmount();

    store.dispatch(setForecastDay(2));
    const dayTwoPage = renderPage();
    expect(screen.getByPlaceholderText(/Write your forecast discussion here/i)).toHaveValue('');
    fireEvent.change(screen.getByPlaceholderText(/Write your forecast discussion here/i), {
      target: { value: 'Day 2 draft' },
    });
    dayTwoPage.unmount();

    store.dispatch(setForecastDay(1));
    const restoredDayOnePage = renderPage();
    expect(screen.getByPlaceholderText(/Write your forecast discussion here/i)).toHaveValue('Day 1 draft');
    restoredDayOnePage.unmount();

    store.dispatch(setForecastDay(2));
    renderPage();
    expect(screen.getByPlaceholderText(/Write your forecast discussion here/i)).toHaveValue('Day 2 draft');
  });

  test('publishes pending text at once when the page is closing', () => {
    mockUseAuth.mockReturnValue({
      syncedSettings: { defaultForecasterName: '' },
      user: { displayName: '' },
    });
    const store = createStore();
    render(
      <MemoryRouter>
        <Provider store={store}>
          <DiscussionPage />
        </Provider>
      </MemoryRouter>
    );

    fireEvent.change(screen.getByPlaceholderText(/Write your forecast discussion here/i), {
      target: { value: 'Typed just before leaving' },
    });
    expect(store.getState().forecast.forecastCycle.days[1]?.discussion).toBeUndefined();
    act(() => runExitPublishers());

    expect(store.getState().forecast.forecastCycle.days[1]?.discussion?.diyContent).toBe('Typed just before leaving');
  });

  test('blocks saving when Valid To is earlier than Valid From', () => {
    mockUseAuth.mockReturnValue({
      syncedSettings: { defaultForecasterName: '' },
      user: { displayName: '' },
    });
    const store = createStore();
    store.dispatch(setDiscussionGroupings([
      { id: 'day-1', label: 'Day 1', days: [1], discussionDay: 1 },
    ]));

    render(
      <MemoryRouter>
        <Provider store={store}>
          <DiscussionPage />
        </Provider>
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText('Valid From'), { target: { value: '2026-12-22T12:00' } });
    fireEvent.change(screen.getByLabelText('Valid To'), { target: { value: '2026-12-22T06:00' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    expect(screen.getByRole('alert')).toHaveTextContent('Valid To must be after Valid From');
    expect(store.getState().forecast.forecastCycle.days[1]?.discussion).toBeUndefined();
  });

  test('does not autosave a Valid To that is earlier than Valid From', () => {
    jest.useFakeTimers();
    try {
      mockUseAuth.mockReturnValue({
        syncedSettings: { defaultForecasterName: '' },
        user: { displayName: '' },
      });
      const store = createStore();
      store.dispatch(setDiscussionGroupings([
        { id: 'day-1', label: 'Day 1', days: [1], discussionDay: 1 },
      ]));

      render(
        <MemoryRouter>
          <Provider store={store}>
            <DiscussionPage />
          </Provider>
        </MemoryRouter>
      );

      fireEvent.change(screen.getByLabelText('Valid From'), { target: { value: '2026-12-22T12:00' } });
      fireEvent.change(screen.getByLabelText('Valid To'), { target: { value: '2026-12-22T06:00' } });
      fireEvent.change(screen.getByPlaceholderText(/Write your forecast discussion here/i), {
        target: { value: 'Inverted range text' },
      });
      act(() => { jest.advanceTimersByTime(5000); });

      expect(store.getState().forecast.forecastCycle.days[1]?.discussion).toBeUndefined();
    } finally {
      jest.useRealTimers();
    }
  });

  test.each(['2026-12-22T06:00', '2026-12-22T12:00'])(
    'holds edits while Valid To is %s and publishes them once the range is fixed',
    (badEnd) => {
      jest.useFakeTimers();
      try {
        mockUseAuth.mockReturnValue({
          syncedSettings: { defaultForecasterName: '' },
          user: { displayName: '' },
        });
        const store = createStore();
        store.dispatch(setDiscussionGroupings([
          { id: 'day-1', label: 'Day 1', days: [1], discussionDay: 1 },
        ]));
        render(
          <MemoryRouter>
            <Provider store={store}>
              <DiscussionPage />
            </Provider>
          </MemoryRouter>
        );
        const saved = () => store.getState().forecast.forecastCycle.days[1]?.discussion;

        fireEvent.change(screen.getByLabelText('Valid From'), { target: { value: '2026-12-22T12:00' } });
        fireEvent.change(screen.getByLabelText('Valid To'), { target: { value: '2026-12-22T18:00' } });
        fireEvent.change(screen.getByPlaceholderText(/Write your forecast discussion here/i), {
          target: { value: 'Pending text' },
        });
        // Reverse the range while that edit's autosave timer is still pending.
        fireEvent.change(screen.getByLabelText('Valid To'), { target: { value: badEnd } });
        act(() => { runExitPublishers(); jest.advanceTimersByTime(5000); });

        expect(saved()).toBeUndefined();
        expect(store.getState().forecast.discussionDraftsByScope['day-1']?.diyContent).toBe('Pending text');

        fireEvent.change(screen.getByLabelText('Valid To'), { target: { value: '2026-12-22T18:00' } });
        act(() => { jest.advanceTimersByTime(5000); });

        expect(saved()?.diyContent).toBe('Pending text');
      } finally {
        jest.useRealTimers();
      }
    },
  );
});
