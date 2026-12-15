import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { YearInForecastingPage } from './YearInForecastingPage';

const renderPage = (entry: string) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <YearInForecastingPage />
    </MemoryRouter>
  );

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    }),
  });
});

describe('YearInForecastingPage prototype', () => {
  test('cover walks to volume, the guess reveal, and the card', async () => {
    const user = userEvent.setup();
    renderPage('/year-in-forecasting');

    expect(screen.getByRole('heading', { name: 'THE PLATES PART.' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Begin' }));
    expect(screen.getByRole('heading', { name: '48 FORECASTS ISSUED.' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next scene' }));
    expect(screen.getByRole('heading', { name: 'TOP HAZARD. CALL IT.' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Hail' }));
    expect(screen.getByText(/Correct call/)).toBeInTheDocument();
    expect(screen.getAllByText('42%').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Skip to my card' }));
    expect(screen.getByRole('heading', { name: 'TAKE THE YEAR WITH YOU.' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download PNG (1080×1920)' })).toBeInTheDocument();
  });

  test('voice toggle swaps the whole script', async () => {
    const user = userEvent.setup();
    renderPage('/year-in-forecasting?voice=playful');

    expect(screen.getByRole('heading', { name: 'Your year shifted.' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Discussion' }));
    expect(screen.getByRole('heading', { name: 'THE PLATES PART.' })).toBeInTheDocument();
  });

  test('arrow keys move between scenes', async () => {
    const user = userEvent.setup();
    renderPage('/year-in-forecasting');

    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('heading', { name: '48 FORECASTS ISSUED.' })).toBeInTheDocument();
  });

  test('sparse data drops to five scenes and never shows a best graded day', async () => {
    const user = userEvent.setup();
    renderPage('/year-in-forecasting?data=sparse');

    expect(screen.getAllByRole('button', { name: /^Go to scene \d:/ })).toHaveLength(5);
    expect(screen.queryByRole('button', { name: /Best graded day/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Skip to my card' }));
    expect(screen.getByRole('heading', { name: 'TAKE THE YEAR WITH YOU.' })).toBeInTheDocument();
  });
});
