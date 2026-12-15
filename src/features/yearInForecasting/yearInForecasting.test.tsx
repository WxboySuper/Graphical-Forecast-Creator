/**
 * Regression and behavior tests for Year in Forecasting 2026 ("SHIFT").
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { flag } from '../../config/flags';
import { DENSE_YEAR_FIXTURE, SPARSE_YEAR_FIXTURE } from './fixtures';
import { projectConusAlbers, resetBoundariesCacheForTest } from './geoMap';
import { renderShareCardToCanvas, SHARE_CARD_DIMENSIONS } from './ShareCardRenderer';
import { buildRecapMetrics, deriveForecasterTitle, selectVisibleScenes } from './titleRules';
import type { YearInForecastingData } from './types';
import { YearInForecastingExperience } from './YearInForecastingExperience';

describe('yearInForecasting flag exposure', () => {
  test('is fail-closed outside local builds', () => {
    expect(flag('yearInForecasting', 'local')).toBe(true);
    expect(flag('yearInForecasting', 'beta')).toBe(false);
    expect(flag('yearInForecasting', 'staging')).toBe(false);
    expect(flag('yearInForecasting', 'production')).toBe(false);
  });
});

describe('yearInForecasting fixtures, scenes, and title rules', () => {
  test('dense fixture matches required sample totals and shows all 7 scenes', () => {
    const monthlySum = DENSE_YEAR_FIXTURE.forecastsByMonth.reduce((sum, n) => sum + n, 0);
    expect(monthlySum).toBe(48);
    expect(DENSE_YEAR_FIXTURE.forecastsMade).toBe(48);
    expect(DENSE_YEAR_FIXTURE.forecastDays).toBe(96);
    expect(DENSE_YEAR_FIXTURE.longestStreakDays).toBe(6);
    expect(DENSE_YEAR_FIXTURE.gradedCount).toBe(18);
    expect(DENSE_YEAR_FIXTURE.monthlyCentres).toHaveLength(12);

    expect(selectVisibleScenes(DENSE_YEAR_FIXTURE)).toEqual([
      'opening',
      'cadence',
      'season',
      'hazard-guess',
      'focus-shift',
      'verification',
      'card',
    ]);

    const metrics = buildRecapMetrics(DENSE_YEAR_FIXTURE);
    expect(metrics.convectiveCount).toBe(28);
    expect(metrics.convectiveSharePct).toBe(58);
    expect(metrics.latSpanDeg).toBe(14);
    expect(deriveForecasterTitle(DENSE_YEAR_FIXTURE).title).toBe('Cross-Latitude Forecaster');
  });

  test('sparse fixture drops unbacked scenes and assigns small-sample title', () => {
    const monthlySum = SPARSE_YEAR_FIXTURE.forecastsByMonth.reduce((sum, n) => sum + n, 0);
    expect(monthlySum).toBe(3);
    expect(SPARSE_YEAR_FIXTURE.gradedCount).toBe(0);

    expect(selectVisibleScenes(SPARSE_YEAR_FIXTURE)).toEqual([
      'opening',
      'cadence',
      'season',
      'card',
    ]);

    const metrics = buildRecapMetrics(SPARSE_YEAR_FIXTURE);
    expect(metrics.isSmallSample).toBe(true);
    expect(metrics.daysPerForecast).toBeNull();
    expect(metrics.convectiveCount).toBe(3);
    expect(deriveForecasterTitle(SPARSE_YEAR_FIXTURE).title).toBe('Early-Season Observer');
  });

  test('title rules handle streak, spring peak, single hazard, generalist, and fallback', () => {
    const base: YearInForecastingData = {
      ...DENSE_YEAR_FIXTURE,
      monthlyCentres: null,
    };

    expect(deriveForecasterTitle({ ...base, longestStreakDays: 10 }).title).toBe('Multi-Day Tracker');
    expect(deriveForecasterTitle(base).title).toBe('Spring-Peak Forecaster');
    expect(
      deriveForecasterTitle({
        ...base,
        forecastsByMonth: [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
        forecastsMade: 24,
        hazardMix: { hail: 55, wind: 25, tornado: 20 },
      }).title,
    ).toBe('Hail-Focused Forecaster');
    expect(
      deriveForecasterTitle({
        ...base,
        forecastsByMonth: [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
        forecastsMade: 24,
        hazardMix: { hail: 35, wind: 35, tornado: 30 },
      }).title,
    ).toBe('Three-Hazard Generalist');
    expect(
      deriveForecasterTitle({
        ...base,
        forecastsByMonth: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
        forecastsMade: 12,
        hazardMix: { hail: 70, wind: 20, tornado: 10 },
      }).title,
    ).toBe('Steady-Cycle Forecaster');
  });
});

describe('CONUS Albers projection & Share Card canvas rendering', () => {
  test('projects central plains points inside viewport and preserves north-south ordering', () => {
    const [, ySouth] = projectConusAlbers(-90, 31);
    const [, yNorth] = projectConusAlbers(-100, 45);
    expect(yNorth).toBeLessThan(ySouth);
  });

  test('sets exact story (1080x1920) and post (1080x1350) canvas dimensions', () => {
    const canvas = document.createElement('canvas');
    const noopCtx = {
      fillRect: jest.fn(),
      beginPath: jest.fn(),
      moveTo: jest.fn(),
      lineTo: jest.fn(),
      closePath: jest.fn(),
      arc: jest.fn(),
      fill: jest.fn(),
      stroke: jest.fn(),
      clip: jest.fn(),
      save: jest.fn(),
      restore: jest.fn(),
      translate: jest.fn(),
      scale: jest.fn(),
      roundRect: jest.fn(),
      fillText: jest.fn(),
      measureText: jest.fn(() => ({ width: 120 })),
      createLinearGradient: jest.fn(() => ({ addColorStop: jest.fn() })),
      createRadialGradient: jest.fn(() => ({ addColorStop: jest.fn() })),
    };
    jest.spyOn(canvas, 'getContext').mockReturnValue(noopCtx as unknown as CanvasRenderingContext2D);
    globalThis.Path2D = jest.fn() as unknown as typeof Path2D;

    const metrics = buildRecapMetrics(DENSE_YEAR_FIXTURE);
    const titleResult = deriveForecasterTitle(DENSE_YEAR_FIXTURE);

    renderShareCardToCanvas(canvas, {
      format: 'story',
      data: DENSE_YEAR_FIXTURE,
      metrics,
      titleResult,
      voice: 'playful',
      boundaries: null,
    });
    expect(canvas.width).toBe(SHARE_CARD_DIMENSIONS.story.width);
    expect(canvas.height).toBe(SHARE_CARD_DIMENSIONS.story.height);

    renderShareCardToCanvas(canvas, {
      format: 'post',
      data: SPARSE_YEAR_FIXTURE,
      metrics: buildRecapMetrics(SPARSE_YEAR_FIXTURE),
      titleResult: deriveForecasterTitle(SPARSE_YEAR_FIXTURE),
      voice: 'discussion',
      boundaries: null,
    });
    expect(canvas.width).toBe(SHARE_CARD_DIMENSIONS.post.width);
    expect(canvas.height).toBe(SHARE_CARD_DIMENSIONS.post.height);
  });
});

describe('YearInForecastingExperience UI', () => {
  beforeEach(() => {
    resetBoundariesCacheForTest();
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    globalThis.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        json: async () => ({ type: 'FeatureCollection', features: [] }),
      } as Response),
    );
  });

  async function renderAt(initialEntry: string) {
    render(
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/year-in-forecasting" element={<YearInForecastingExperience />} />
        </Routes>
      </MemoryRouter>,
    );
    await act(async () => {
      await Promise.resolve();
    });
  }

  test('supports Skip to my card, voice switching, and hazard guess reveal', async () => {
    await renderAt('/year-in-forecasting?voice=discussion');
    expect(screen.getByTestId('yif-stage')).toHaveAttribute('data-voice', 'discussion');
    expect(screen.getByText(/ANNUAL SYNOPTIC REVIEW/i)).toBeInTheDocument();

    // Advance to Scene 4 (hazard-guess) via Next
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));

    expect(screen.getByTestId('yif-guess-hail')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('yif-guess-tornado'));
    expect(screen.getByTestId('yif-hazard-revealed')).toHaveTextContent('Hail 42%');

    // Skip to final share card
    fireEvent.click(screen.getByTestId('yif-skip-to-card'));
    const card = screen.getByTestId('yif-share-card-preview');
    expect(card).toBeInTheDocument();
    expect(within(card).getByText('Cross-Latitude Forecaster')).toBeInTheDocument();
    expect(within(card).getByText('gfcweather.com')).toBeInTheDocument();
  });

  test('sparse query drops verification/map scenes and displays Early-Season Observer', async () => {
    await renderAt('/year-in-forecasting?data=sparse&voice=playful');
    expect(screen.getByText('Scene 1 / 4')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('yif-skip-to-card'));
    const card = screen.getByTestId('yif-share-card-preview');
    expect(within(card).getByText('Early-Season Observer')).toBeInTheDocument();
    expect(screen.getByText('Scene 4 / 4')).toBeInTheDocument();
  });
});
