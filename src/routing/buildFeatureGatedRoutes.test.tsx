/**
 * Feature-gated route tests. Verify route builders include only the features exposed to the active target.
 */
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes } from 'react-router';
import { runWithBuildTarget, withFlag } from '../testing/flags';
import { buildFeatureGatedRoutes, getExposedGatedRoutePaths } from './buildFeatureGatedRoutes';

jest.mock('../pages/gated/TropicalWorkspacePage', () => ({
  __esModule: true,
  default: () => <div>Tropical workspace page</div>,
}));

jest.mock('../pages/gated/CollaborationRoomPage', () => ({
  __esModule: true,
  default: () => <div>Collaboration room page</div>,
}));

jest.mock('../pages/gated/CustomProductsPage', () => ({
  __esModule: true,
  default: () => <div>Custom products page</div>,
}));

jest.mock('../features/yearInForecasting/YearInForecastingPage', () => ({
  __esModule: true,
  default: () => <div>Year in forecasting page</div>,
}));

describe('buildFeatureGatedRoutes', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('registers the release-approved custom products route while the recap, while other gated routes remain disabled', () => {
    runWithBuildTarget('beta', () => {
      expect(getExposedGatedRoutePaths('beta')).toEqual(['/custom-products', '/year-in-forecasting']);
    });
  });

  test.each(['local', 'beta', 'staging', 'production'] as const)('registers custom products on the %s target', async (target) => {
    expect(getExposedGatedRoutePaths(target)).toContain('/custom-products');

    render(
      <MemoryRouter initialEntries={['/custom-products']}>
        <Routes>{buildFeatureGatedRoutes(target)}</Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText('Custom products page')).toBeInTheDocument();
  });

  test('registers exposed gated routes and lazy-loads their modules', async () => {
    withFlag('tropicalWorkspace', true, 'local');

    expect(getExposedGatedRoutePaths('local')).toEqual(['/tropical', '/custom-products', '/year-in-forecasting']);

    render(
      <MemoryRouter initialEntries={['/tropical']}>
        <Routes>{buildFeatureGatedRoutes('local')}</Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText('Tropical workspace page')).toBeInTheDocument();
  });

  test('registers the year in forecasting route on local, beta and production only', async () => {
    expect(getExposedGatedRoutePaths('local')).toContain('/year-in-forecasting');
    expect(getExposedGatedRoutePaths('production')).toContain('/year-in-forecasting');
    expect(getExposedGatedRoutePaths('beta')).toContain('/year-in-forecasting');
    for (const target of ['staging'] as const) {
      expect(getExposedGatedRoutePaths(target)).not.toContain('/year-in-forecasting');
    }

    render(
      <MemoryRouter initialEntries={['/year-in-forecasting']}>
        <Routes>{buildFeatureGatedRoutes('local')}</Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText('Year in forecasting page')).toBeInTheDocument();
  });
});