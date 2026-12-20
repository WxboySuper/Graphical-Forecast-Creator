import { BUILD_TARGETS, type BuildTarget } from './buildTarget';
import {
  DEFAULT_FORECAST_WORKSPACE,
  FORECAST_WORKSPACES,
  getDefaultForecastWorkspace,
  getExposedForecastWorkspaces,
  getForecastWorkspace,
  getForecastWorkspaceByLegacyPath,
  getForecastWorkspaceByPath,
  isForecastWorkspaceExposed,
  isCustomWorkspaceActive,
  requireForecastWorkspaceId,
  resolveStoredWorkspaceId,
} from './forecastWorkspaces';

describe('forecast workspace product contract', () => {
  test.each([
    [false, false, false],
    [false, true, false],
    [true, false, false],
    [true, true, true],
  ])('activates Custom only when both feature flags are enabled (%s, %s)', (customProducts, customWorkspace, expected) => {
    expect(isCustomWorkspaceActive('custom', customProducts, customWorkspace)).toBe(expected);
  });

  test('does not activate Custom for another workspace even when both flags are enabled', () => {
    expect(isCustomWorkspaceActive('severe', true, true)).toBe(false);
  });

  test('defines canonical workspace paths in product order', () => {
    expect(FORECAST_WORKSPACES.map((workspace) => workspace.path)).toEqual([
      '/forecast/severe',
      '/forecast/mesoscale',
      '/forecast/tropical',
      '/forecast/winter',
      '/forecast/custom',
    ]);
  });

  test('provides a description and focused talking points for every workspace', () => {
    for (const workspace of FORECAST_WORKSPACES) {
      expect(workspace.description.trim().length).toBeGreaterThan(0);
      expect(workspace.focus.length).toBeGreaterThanOrEqual(2);
      expect(workspace.focus.length).toBeLessThanOrEqual(3);
      expect(workspace.focus.every((point) => point.trim().length > 0)).toBe(true);
    }
  });

  const EXPECTED_EXPOSED: Record<BuildTarget, string[]> = {
    production: ['severe'],
    staging: ['severe'],
    beta: ['severe', 'mesoscale', 'winter', 'custom'],
    local: ['severe', 'mesoscale', 'winter', 'custom'],
  };

  test.each(BUILD_TARGETS)('exposes Severe and gates Custom, Mesoscale, and Winter on the %s target', (target: BuildTarget) => {
    const expected = EXPECTED_EXPOSED[target];
    expect(getExposedForecastWorkspaces(target).map((workspace) => workspace.id)).toEqual(expected);
  });

  test('keeps unknown IDs and malformed paths out of the contract', () => {
    expect(getForecastWorkspace('unknown')).toBeUndefined();
    expect([
      '/forecast/unknown',
      '/forecast/severe/',
      '/Forecast/severe',
      '',
    ].map(getForecastWorkspaceByPath)).toEqual([undefined, undefined, undefined, undefined]);
    expect(['unknown', '/custom-products/', '/Custom-products', ''].map(getForecastWorkspaceByLegacyPath))
      .toEqual([undefined, undefined, undefined, undefined]);
  });

  test('resolves canonical workspace records', () => {
    expect(getForecastWorkspace('mesoscale')).toMatchObject({
      path: '/forecast/mesoscale',
      productType: 'mesoscale',
      status: 'gated',
      exposureKey: 'mesoscaleWorkspace',
    });
    expect(getForecastWorkspaceByPath('/forecast/custom')).toMatchObject({
      id: 'custom',
      productType: 'custom',
    });
  });

  test('registers Winter as a gated workspace on the winterWorkspace flag', () => {
    expect(getForecastWorkspace('winter')).toMatchObject({
      path: '/forecast/winter',
      productType: 'winter',
      status: 'gated',
      exposureKey: 'winterWorkspace',
      upcoming: true,
    });
  });

  test('does not expose a gated workspace without an explicit feature key', () => {
    const customWorkspace = getForecastWorkspace('custom')!;

    expect(customWorkspace.status).toBe('gated');
    expect(isForecastWorkspaceExposed({ ...customWorkspace, exposureKey: null }, 'production')).toBe(false);
  });

  test('keeps product identity separate from workspace exposure', () => {
    expect(getForecastWorkspace('severe')?.productType).toBe('severe');
    expect(getForecastWorkspace('custom')?.productType).toBe('custom');
    expect(isForecastWorkspaceExposed(getForecastWorkspace('severe')!, 'production')).toBe(true);
    expect(isForecastWorkspaceExposed(getForecastWorkspace('mesoscale')!, 'production')).toBe(false);
    expect(isForecastWorkspaceExposed(getForecastWorkspace('winter')!, 'production')).toBe(false);
    // #914 ships the route contract only: no future workspace opens on a release target.
    expect(isForecastWorkspaceExposed(getForecastWorkspace('custom')!, 'production')).toBe(false);
    expect(isForecastWorkspaceExposed(getForecastWorkspace('custom')!, 'staging')).toBe(false);
    expect(getForecastWorkspace('custom')?.exposureKey).toBe('customWorkspace');
    // The library feature gate must not decide whether the editor route registers.
    expect(getForecastWorkspace('custom')?.exposureKey).not.toBe('customProducts');
  });

  test('keeps the Custom Products library separate from legacy Forecast entry points', () => {
    expect(DEFAULT_FORECAST_WORKSPACE).toBe('severe');
    expect(getDefaultForecastWorkspace().path).toBe('/forecast/severe');
    expect(getDefaultForecastWorkspace().legacyPaths).toContain('/forecast');
    expect(getForecastWorkspaceByLegacyPath('/forecast')?.id).toBe('severe');
    expect(getForecastWorkspaceByLegacyPath('/custom-products')).toBeUndefined();
  });

  test('returns a registered workspace from requireForecastWorkspaceId', () => {
    expect(requireForecastWorkspaceId('severe')).toBe('severe');
    expect(requireForecastWorkspaceId('custom')).toBe('custom');
  });

  test('fails closed when a writer cannot name a registered workspace', () => {
    for (const invalid of [undefined, null, '', 'Severe', 'mesoscale-v2', 42, {}]) {
      expect(() => requireForecastWorkspaceId(invalid)).toThrow('valid workspace');
    }
  });

  test('resolves stored workspace ids without relabeling an unknown owner', () => {
    // Absent means a record written before workspaces existed: stay on the default.
    expect(resolveStoredWorkspaceId(undefined)).toBe('severe');
    expect(resolveStoredWorkspaceId(null)).toBe('severe');
    // Registered ids are returned as-is.
    expect(resolveStoredWorkspaceId('custom')).toBe('custom');
    expect(resolveStoredWorkspaceId('mesoscale')).toBe('mesoscale');
    // Anything else has no usable owner and must stay distinguishable.
    expect(resolveStoredWorkspaceId('bogus')).toBeNull();
    expect(resolveStoredWorkspaceId('Severe')).toBeNull();
    expect(resolveStoredWorkspaceId(42)).toBeNull();
    expect(resolveStoredWorkspaceId({})).toBeNull();
  });
});
