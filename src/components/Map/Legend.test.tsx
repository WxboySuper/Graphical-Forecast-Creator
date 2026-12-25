/**
 * File: src/components/Map/Legend.test.tsx
 * Purpose: Covers map legend rendering, labels, categories, and accessibility behavior.
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import forecastReducer, { addCustomLayer } from '../../store/forecastSlice';
import { CUSTOM_PRODUCTS_SCHEMA_VERSION } from '../../types/customProducts';
import { asCustomLayerId } from '../../lib/customProducts';
import themeReducer from '../../store/themeSlice';
import stormReportsReducer from '../../store/stormReportsSlice';
import type { StormReportsState } from '../../types/stormReports';
import Legend from './Legend';

const defaultStormReportsState: StormReportsState = {
  reports: [],
  date: null,
  loading: false,
  clearGeneration: 0,
  error: null,
  visible: false,
  filterByType: { tornado: true, wind: true, hail: true },
};

const createMockStore = (preloadedState = {}) =>
  configureStore({
    reducer: {
      forecast: forecastReducer,
      theme: themeReducer,
      stormReports: stormReportsReducer,
    },
    preloadedState: {
      stormReports: defaultStormReportsState,
      ...preloadedState,
    },
  });

const renderSevereLegend = (
  activeOutlookType: 'categorical' | 'tornado' | 'wind' | 'hail' | 'totalSevere' | 'day4-8',
  props: Partial<React.ComponentProps<typeof Legend>> = {},
  darkMode = false,
) => {
  const store = createMockStore({
    forecast: { drawingState: { activeOutlookType }, uiVariant: 'standard' },
    theme: { darkMode },
  });
  return render(<Provider store={store}><Legend activeOutlookType={activeOutlookType} {...props} /></Provider>);
};

const addWinterCustomLayer = (store: ReturnType<typeof createMockStore>) => {
  store.dispatch(addCustomLayer({
    schemaVersion: CUSTOM_PRODUCTS_SCHEMA_VERSION,
    id: asCustomLayerId('winter'), label: 'Winter impacts', order: 0,
    categories: [
      { id: 'major' as never, label: 'Major', order: 1, style: { fillColor: '#ef4444', fillOpacity: .7, strokeColor: '#111827', strokeOpacity: 1, strokeWidth: 2, hatch: 'crosshatch' } },
      { id: 'minor' as never, label: 'Minor', order: 0, style: { fillColor: '#22c55e', fillOpacity: .5, strokeColor: '#111827', strokeOpacity: 1, strokeWidth: 2, hatch: 'none' } },
    ], features: [], createdAt: '2026-07-17T12:00:00.000Z', updatedAt: '2026-07-17T12:00:00.000Z',
  }));
};

describe('Legend', () => {
  it('renders custom categories in the Custom workspace without an editor-mode dispatch', () => {
    const forecastState = forecastReducer(undefined, { type: 'test/init' });
    const store = createMockStore({ forecast: { ...forecastState, workspaceId: 'custom' } });
    addWinterCustomLayer(store);
    render(<Provider store={store}><Legend /></Provider>);
    expect(screen.getByText('Winter impacts')).toBeInTheDocument();
    const items = screen.getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual(['Minor', 'Major']);
    expect(screen.getByRole('img', { name: 'Major custom style' })).toHaveStyle({ backgroundColor: '#ef4444', opacity: '1' });
  });

  it('keeps the Severe legend in Severe even when the saved cycle has custom layers', () => {
    const forecastState = forecastReducer(undefined, { type: 'test/init' });
    const store = createMockStore({ forecast: { ...forecastState, drawingState: { ...forecastState.drawingState, activeOutlookType: 'tornado' } } });
    addWinterCustomLayer(store);
    render(<Provider store={store}><Legend /></Provider>);

    expect(screen.getByText(/tornado probabilities/i)).toBeInTheDocument();
    expect(screen.queryByText('Winter impacts')).not.toBeInTheDocument();
  });

  it('renders the legend component without crashing', () => {
    renderSevereLegend('categorical');
    // Legend should render its title
    expect(screen.getByText(/categorical risk levels/i)).toBeInTheDocument();
  });

  it('renders tornado outlook type', () => {
    renderSevereLegend('tornado');
    expect(screen.getByText(/tornado/i)).toBeInTheDocument();
  });

  it('uses the red tornado report color in the report legend', () => {
    const store = createMockStore({
      forecast: { drawingState: { activeOutlookType: 'tornado' }, uiVariant: 'standard' },
      stormReports: { ...defaultStormReportsState, visible: true },
    });
    render(<Provider store={store}><Legend activeOutlookType="tornado" showReportLegend /></Provider>);
    expect(screen.getByRole('img', { name: 'Tornado report color' })).toHaveStyle({ backgroundColor: 'rgb(255, 0, 0)' });
    expect(screen.getByRole('img', { name: 'Wind report color' })).toHaveStyle({ backgroundColor: 'rgb(0, 0, 255)' });
    expect(screen.getByRole('img', { name: 'Hail report color' })).toHaveStyle({ backgroundColor: 'rgb(0, 255, 0)' });
  });

  it('marks the legend as open for the mobile popout state', () => {
    renderSevereLegend('tornado', { mobileOpen: true });

    expect(screen.getByRole('complementary', { name: /map legend/i })).toHaveClass('map-legend--mobile-open');
  });

  it('marks the legend as hidden when the desktop key is toggled off', () => {
    renderSevereLegend('tornado', { desktopOpen: false });

    expect(screen.getByRole('complementary', { name: /map legend/i })).toHaveClass('map-legend--desktop-hidden');
  });

  it.each([
    ['wind', /wind probabilities/i, /90%/i, /CIG3 \(Hatching\)/i],
    ['hail', /hail probabilities/i, /60%/i, /CIG2 \(Hatching\)/i],
    ['totalSevere', /totalsevere probabilities/i, /45%/i, /CIG1 \(Hatching\)/i],
    ['day4-8', /day4-8 probabilities/i, /15%/i, /30%/i],
  ] as const)('renders %s probability entries', (activeOutlookType, title, firstEntry, secondEntry) => {
    renderSevereLegend(activeOutlookType);

    expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.getByText(firstEntry)).toBeInTheDocument();
    expect(screen.getByText(secondEntry)).toBeInTheDocument();
  });

  it('uses dark-mode styling for hatch swatches', () => {
    renderSevereLegend('tornado', {}, true);

    expect(screen.getByRole('img', { name: /Legend for CIG1/i })).toHaveStyle({
      border: '1px solid rgba(255,255,255,0.55)',
    });
  });

  it('renders distinct vector hatching for each CIG swatch', () => {
    const store = createMockStore({
      forecast: { drawingState: { activeOutlookType: 'tornado' }, uiVariant: 'standard' },
    });
    const { container } = render(<Provider store={store}>
      <Legend activeOutlookType="tornado" />
      <Legend activeOutlookType="tornado" />
    </Provider>);
    const swatches = Array.from(container.querySelectorAll('.legend-hatch-color')) as HTMLElement[];
    expect(swatches).toHaveLength(6);
    expect(swatches[0].style.backgroundImage).toContain('data:image/svg+xml');
    expect(swatches[0].style.backgroundImage).not.toBe(swatches[1].style.backgroundImage);
    expect(swatches[1].style.backgroundImage).not.toBe(swatches[2].style.backgroundImage);
  });

  it('keeps the report legend opt-in for maps that display storm reports', () => {
    const store = createMockStore({
      forecast: { drawingState: { activeOutlookType: 'tornado' }, uiVariant: 'standard' },
      theme: { darkMode: false },
      stormReports: { visible: true, filterByType: { tornado: true, wind: true, hail: true } },
    });

    const { rerender } = render(<Provider store={store}><Legend /></Provider>);
    expect(screen.queryByText('Reports visible')).not.toBeInTheDocument();

    rerender(<Provider store={store}><Legend showReportLegend /></Provider>);
    expect(screen.getByText('Reports visible')).toBeInTheDocument();
  });
});
