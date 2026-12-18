/** Share card export waits for fonts and map boundaries, with explicit font and map fallbacks. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { buildCopy } from './copy';
import { CardScene, type CardSceneProps } from './CardScene';
import { YEAR_IN_FORECASTING_FIXTURES } from './fixtures';
import { deriveYear } from './model';
import { exportShareCardPng } from './shareCard';

jest.mock('./shareCard', () => {
  const actual = jest.requireActual('./shareCard');
  return {
    ...actual,
    renderShareCardToCanvas: jest.fn(() => true),
    exportShareCardPng: jest.fn(() => Promise.resolve(null)),
  };
});

const data = YEAR_IN_FORECASTING_FIXTURES.dense;
const derived = deriveYear(data);
const copy = buildCopy({ voice: 'playful', data, derived });
const mockedExport = exportShareCardPng as jest.Mock;

const baseProps: CardSceneProps = {
  data,
  derived,
  copy,
  voice: 'playful',
  reducedMotion: false,
  active: true,
  map: null,
  fontsReady: true,
  fontsFailed: false,
  mapFailed: false,
  onReplay: jest.fn(),
};

const renderScene = (overrides: Partial<CardSceneProps> = {}) =>
  render(<CardScene {...baseProps} {...overrides} />);

describe('CardScene export readiness', () => {
  beforeEach(() => {
    mockedExport.mockClear();
  });

  test('disables export while fonts are loading', () => {
    renderScene({ fontsReady: false });
    expect(screen.getByRole('button', { name: 'Download story PNG' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for fonts before export.');
  });

  test('disables export while map boundaries are still loading', () => {
    renderScene({ fontsReady: true, map: null, mapFailed: false });
    expect(screen.getByRole('button', { name: 'Download story PNG' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for map boundaries before export.');
  });

  test('allows export with an explicit fallback when map boundaries failed', async () => {
    renderScene({ fontsReady: true, map: null, mapFailed: true });
    const button = screen.getByRole('button', { name: 'Download story PNG' });
    expect(button).toBeEnabled();
    expect(screen.getByRole('status')).toHaveTextContent('Map boundaries did not load');
    fireEvent.click(button);
    await waitFor(() => expect(mockedExport).toHaveBeenCalledWith(expect.any(Object), 'story', null));
  });

  test('allows export with a warning when fonts fail to settle', async () => {
    renderScene({
      fontsReady: false,
      fontsFailed: true,
      map: { countries: '', states: '', lakes: '' },
      mapFailed: false,
    });
    const button = screen.getByRole('button', { name: 'Download story PNG' });
    expect(button).toBeEnabled();
    expect(screen.getByRole('status')).toHaveTextContent('Fonts did not finish loading');
    expect(screen.getByRole('status')).toHaveTextContent('Ready to export at 1080 × 1920.');
    fireEvent.click(button);
    await waitFor(() => expect(mockedExport).toHaveBeenCalledWith(expect.any(Object), 'story', {
      countries: '',
      states: '',
      lakes: '',
    }));
  });

  test('locks the size switch while an export is running', () => {
    mockedExport.mockReturnValueOnce(new Promise(() => {}));
    renderScene({
      fontsReady: true,
      fontsFailed: false,
      map: { countries: '', states: '', lakes: '' },
      mapFailed: false,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Download story PNG' }));
    expect(screen.getByRole('status')).toHaveTextContent('Preparing PNG...');
    expect(screen.getByRole('button', { name: /Story/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Post/ })).toBeDisabled();
  });
});
