import {
  DEFAULT_FORECAST_WORKSPACE,
  getDefaultForecastWorkspacePath,
  getExposedForecastWorkspacePaths,
  getExposedForecastWorkspaceRoutes,
  getForecastWorkspacePath,
  getUnavailableForecastWorkspaceRoutes,
  isSupportedCloudLoadWorkspace,
  resolveExposedForecastWorkspacePath,
  resolveExposedLegacyForecastWorkspacePath,
  resolveForecastWorkspacePath,
  resolveLegacyForecastWorkspacePath,
  resolveRouteForecastWorkspace,
  resolveRouteForecastWorkspaceContext,
  resolveUnavailableForecastWorkspacePath,
} from './forecastWorkspaceRoutes';
import { getForecastWorkspace } from '../config/forecastWorkspaces';
import { BUILD_TARGETS } from '../config/buildTarget';
import { withFlag } from '../testing/flags';

describe('forecast workspace route contract', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('uses the canonical Severe route for the legacy Forecast entry point', () => {
    expect(DEFAULT_FORECAST_WORKSPACE).toBe('severe');
    expect(getDefaultForecastWorkspacePath()).toBe('/forecast/severe');
  });

  test('resolves canonical workspace paths without exposing them', () => {
    expect(getForecastWorkspacePath('mesoscale')).toBe('/forecast/mesoscale');
    expect(resolveForecastWorkspacePath('/forecast/mesoscale')?.id).toBe('mesoscale');
    expect(resolveForecastWorkspacePath('/forecast/unknown')).toBeUndefined();
  });

  test('resolves exposed workspace hints across discussion and Monitor handoff paths', () => {
    expect(resolveRouteForecastWorkspaceContext('/discussion', '?workspace=custom')?.id).toBe('custom');
    expect(resolveRouteForecastWorkspaceContext('/monitor', '?workspace=custom')?.id).toBe('custom');
    expect(resolveRouteForecastWorkspaceContext('/monitor', '?workspace=unknown')).toBeUndefined();
    expect(resolveRouteForecastWorkspaceContext('/discussion/', '?workspace=custom')?.id).toBe('custom');
    expect(resolveRouteForecastWorkspaceContext('/discussion/thread/1', '?workspace=custom')?.id).toBe('custom');
    expect(resolveRouteForecastWorkspaceContext('/discussion/thread/1', '?workspace=unknown')).toBeUndefined();
  });

  test('maps legacy paths to their owning workspace', () => {
    expect(resolveLegacyForecastWorkspacePath('/forecast')?.id).toBe('severe');
    expect(resolveLegacyForecastWorkspacePath('/custom-products')).toBeUndefined();
    expect(resolveLegacyForecastWorkspacePath('/discussion')).toBeUndefined();
  });

  test('returns only exposed canonical routes for each build target', () => {
    expect(getExposedForecastWorkspacePaths('production')).toEqual([
      '/forecast/severe',
      '/forecast/winter',
    ]);
    // #914 ships the contract only: Custom stays out of release builds but
    // remains exercisable where the workspace is switched on.
    expect(getExposedForecastWorkspacePaths('local')).toEqual([
      '/forecast/severe',
      '/forecast/mesoscale',
      '/forecast/winter',
      '/forecast/custom',
    ]);
  });

  test.each(BUILD_TARGETS)('keeps navigation route exposure aligned on the %s target', (target) => {
    const exposedPaths = getExposedForecastWorkspacePaths(target);
    const routePaths = getExposedForecastWorkspaceRoutes(target).map((route) => route.path);

    expect(routePaths).toEqual(exposedPaths);
    expect(exposedPaths).not.toContain('/forecast/tropical');
    if (target === 'staging') {
      expect(exposedPaths).toEqual(['/forecast/severe']);
    } else if (target === 'production') {
      expect(exposedPaths).toEqual(['/forecast/severe', '/forecast/winter']);
    } else {
      // Mesoscale and Winter are in beta early access; Custom is exercisable on beta and local.
      expect(exposedPaths).toEqual(['/forecast/severe', '/forecast/mesoscale', '/forecast/winter', '/forecast/custom']);
    }
  });

  test('scopes route identity to forecast routes and gates legacy fallback by exposure', () => {
    // Non-forecast pages never own workspace identity.
    expect(resolveRouteForecastWorkspace('/')).toBeUndefined();
    expect(resolveRouteForecastWorkspace('/cloud')).toBeUndefined();
    expect(resolveRouteForecastWorkspace('/discussion')).toBeUndefined();
    expect(resolveRouteForecastWorkspace('/custom-products')).toBeUndefined();
    expect(resolveRouteForecastWorkspace('/verification')).toBeUndefined();
    expect(resolveRouteForecastWorkspace('/monitor')).toBeUndefined();
    expect(resolveRouteForecastWorkspace('/forecast/unknown')).toBeUndefined();
    // Canonical routes tolerate bookmarked trailing slashes.
    expect(resolveRouteForecastWorkspace('/forecast/severe/')?.id).toBe('severe');
    // Legacy entry points resolve only when the owning workspace is exposed.
    expect(resolveRouteForecastWorkspace('/forecast')?.id).toBe('severe');
    expect(resolveExposedForecastWorkspacePath('/forecast/mesoscale', 'production')).toBeUndefined();
    expect(resolveExposedLegacyForecastWorkspacePath('/forecast', 'production')?.id).toBe('severe');
  });

  test('registers exposed workspaces from validated route records', () => {
    const routes = getExposedForecastWorkspaceRoutes('production');
    expect(routes.map((route) => route.id)).toEqual(['severe', 'winter']);
    const betaRoutes = getExposedForecastWorkspaceRoutes('beta');
    expect(betaRoutes.map((route) => route.id)).toEqual(['severe', 'mesoscale', 'winter', 'custom']);
    for (const route of betaRoutes) {
      expect(route.path).toBe(`/forecast/${route.routePath}`);
    }
    // Unexposed workspaces never produce a route record.
    expect(routes.some((route) => route.id === 'mesoscale')).toBe(false);
    expect(routes.some((route) => route.id === 'custom')).toBe(false);
  });

  test('supports cloud loads only for workspaces with a registered exposed editor route', () => {
    expect(isSupportedCloudLoadWorkspace('severe', getForecastWorkspace('severe'))).toBe(true);
    expect(isSupportedCloudLoadWorkspace('custom', getForecastWorkspace('custom'))).toBe(true);
    // A gated workspace has no editor route to open the payload in.
    expect(isSupportedCloudLoadWorkspace('custom', getForecastWorkspace('custom'), 'production')).toBe(false);
    expect(isSupportedCloudLoadWorkspace('mesoscale', getForecastWorkspace('mesoscale'))).toBe(false);
    expect(isSupportedCloudLoadWorkspace('tropical', getForecastWorkspace('tropical'))).toBe(false);
    expect(isSupportedCloudLoadWorkspace('winter', getForecastWorkspace('winter'))).toBe(true);
    expect(isSupportedCloudLoadWorkspace('winter', getForecastWorkspace('winter'), 'production')).toBe(true);
    expect(isSupportedCloudLoadWorkspace('severe', undefined)).toBe(false);
    expect(isSupportedCloudLoadWorkspace('severe', getForecastWorkspace('custom'))).toBe(false);
  });

  test('routes direct gated URLs to the unavailable page and keeps unknown paths unregistered', () => {
    expect(resolveUnavailableForecastWorkspacePath('/forecast/tropical', 'production')?.id).toBe('tropical');
    expect(resolveUnavailableForecastWorkspacePath('/forecast/mesoscale', 'production')?.id).toBe('mesoscale');
    expect(resolveUnavailableForecastWorkspacePath('/forecast/winter', 'production')).toBeUndefined();
    expect(resolveUnavailableForecastWorkspacePath('/forecast/custom', 'production')?.id).toBe('custom');
    // Exposed editors never count as unavailable.
    expect(resolveUnavailableForecastWorkspacePath('/forecast/severe', 'production')).toBeUndefined();
    expect(resolveUnavailableForecastWorkspacePath('/forecast/custom', 'beta')).toBeUndefined();
    // Unknown paths stay on the existing not-found behavior.
    expect(resolveUnavailableForecastWorkspacePath('/forecast/unknown', 'production')).toBeUndefined();
    expect(resolveRouteForecastWorkspace('/forecast/unknown', 'production')).toBeUndefined();

    const unavailable = getUnavailableForecastWorkspaceRoutes('production');
    expect(unavailable.map((route) => route.id)).toEqual(['mesoscale', 'tropical', 'custom']);
    for (const route of unavailable) {
      expect(route.path).toBe(`/forecast/${route.routePath}`);
    }
    expect(unavailable.some((route) => route.id === 'severe')).toBe(false);
  });

  test('exposes the Winter route only while winterWorkspace is on for the target', () => {
    withFlag('winterWorkspace', true, 'beta');

    expect(getExposedForecastWorkspaceRoutes('beta').map((route) => route.id)).toContain('winter');
    expect(getExposedForecastWorkspacePaths('beta')).toContain('/forecast/winter');
    expect(resolveExposedForecastWorkspacePath('/forecast/winter', 'beta')?.id).toBe('winter');
    expect(getUnavailableForecastWorkspaceRoutes('beta').map((route) => route.id)).not.toContain('winter');
    // Winter is exposed on local, beta, and production, while staging stays off.
    expect(getExposedForecastWorkspaceRoutes('production').map((route) => route.id)).toContain('winter');
    expect(getExposedForecastWorkspaceRoutes('staging').map((route) => route.id)).not.toContain('winter');
    expect(getExposedForecastWorkspaceRoutes('local').map((route) => route.id)).toContain('winter');
  });

  test('keeps Winter unexposed while winterWorkspace is off', () => {
    withFlag('winterWorkspace', false, 'beta');

    expect(getExposedForecastWorkspaceRoutes('beta').map((route) => route.id)).not.toContain('winter');
    expect(resolveExposedForecastWorkspacePath('/forecast/winter', 'beta')).toBeUndefined();
    expect(resolveUnavailableForecastWorkspacePath('/forecast/winter', 'beta')?.id).toBe('winter');
  });

  test('keeps Winter unavailable on staging while its flag is off', () => {
    withFlag('winterWorkspace', false, 'staging');

    expect(getExposedForecastWorkspaceRoutes('staging').map((route) => route.id)).not.toContain('winter');
    expect(resolveExposedForecastWorkspacePath('/forecast/winter', 'staging')).toBeUndefined();
    expect(resolveUnavailableForecastWorkspacePath('/forecast/winter', 'staging')?.id).toBe('winter');
  });
});
