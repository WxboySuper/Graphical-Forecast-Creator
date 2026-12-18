/** Share card export waits for fonts and map boundaries, with explicit font and map fallbacks. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { trackEvent } from '../../lib/telemetry/events';
import { buildCopy } from './copy';
import { CardScene, type CardSceneProps } from './CardScene';
import { YEAR_IN_FORECASTING_FIXTURES } from './fixtures';
import { deriveYear } from './model';
import { exportShareCardPng, renderShareCardToCanvas } from './shareCard';

jest.mock('../../lib/telemetry/events', () => ({ trackEvent: jest.fn() }));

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
const mockedPreview = renderShareCardToCanvas as jest.Mock;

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

const mapPaths = { countries: '', states: '', lakes: '' };

const renderScene = (overrides: Partial<CardSceneProps> = {}) =>
  render(<CardScene {...baseProps} {...overrides} />);

const stubDownload = () => {
  Object.defineProperty(URL, 'createObjectURL', { value: jest.fn(() => 'blob:mock'), configurable: true });
  Object.defineProperty(URL, 'revokeObjectURL', { value: jest.fn(), configurable: true });
  return jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
};

describe('CardScene export readiness', () => {
  beforeEach(() => {
    mockedExport.mockClear();
    mockedPreview.mockReset().mockReturnValue(true);
    jest.mocked(trackEvent).mockClear();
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

  test('counts successful story and post downloads by size only', async () => {
    const clickSpy = stubDownload();
    mockedExport
      .mockResolvedValueOnce(new Blob(['story'], { type: 'image/png' }))
      .mockResolvedValueOnce(new Blob(['post'], { type: 'image/png' }));
    renderScene({
      fontsReady: true,
      map: mapPaths,
      mapFailed: false,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Download story PNG' }));
    await waitFor(() =>
      expect(trackEvent).toHaveBeenCalledWith('year_in_forecasting_card_downloaded', 'story'),
    );

    fireEvent.click(screen.getByRole('button', { name: /Post/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Download post PNG' }));
    await waitFor(() =>
      expect(trackEvent).toHaveBeenCalledWith('year_in_forecasting_card_downloaded', 'post'),
    );
    clickSpy.mockRestore();
  });

  test('does not count a failed download', async () => {
    renderScene({
      fontsReady: true,
      map: { countries: '', states: '', lakes: '' },
      mapFailed: false,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Download story PNG' }));
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('The PNG could not be created'),
    );
    expect(trackEvent).not.toHaveBeenCalled();
  });

  test.each([
    ['a false return', () => mockedPreview.mockReturnValue(false)],
    [
      'a thrown drawing error',
      () =>
        mockedPreview.mockImplementation(() => {
          throw new Error('2D context unavailable');
        }),
    ],
  ])('reports preview failure on %s instead of a ready status and disables export', (_label, arrangeFailure) => {
    arrangeFailure();
    renderScene({
      fontsReady: true,
      map: mapPaths,
      mapFailed: false,
    });
    expect(screen.getByRole('status')).not.toHaveTextContent('Ready to export');
    expect(screen.getByRole('status')).toHaveTextContent(/preview could not be drawn/i);
    expect(screen.getByRole('button', { name: 'Download story PNG' })).toBeDisabled();
  });

  test('clears preview failure and re-enables export after a successful redraw', async () => {
    const clickSpy = stubDownload();
    mockedPreview.mockReturnValueOnce(false).mockReturnValue(true);
    mockedExport.mockResolvedValueOnce(new Blob(['post'], { type: 'image/png' }));
    renderScene({
      fontsReady: true,
      map: mapPaths,
      mapFailed: false,
    });
    expect(screen.getByRole('status')).toHaveTextContent(/preview could not be drawn/i);
    expect(screen.getByRole('button', { name: 'Download story PNG' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /Post/ }));
    expect(screen.getByRole('status')).not.toHaveTextContent(/preview could not be drawn/i);
    expect(screen.getByRole('status')).toHaveTextContent('Ready to export at 1080 × 1350.');
    const download = screen.getByRole('button', { name: 'Download post PNG' });
    expect(download).toBeEnabled();
    fireEvent.click(download);
    await waitFor(() => expect(mockedExport).toHaveBeenCalledWith(expect.any(Object), 'post', mapPaths));
    clickSpy.mockRestore();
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
