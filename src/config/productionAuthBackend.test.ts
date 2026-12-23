/**
 * Production auth backend tests. Verify which builds bundle Clerk+D1 auth, so a production build stays on Firebase unless the release workflow selects clerk-d1.
 */
import { isClerkD1BuildSelected, resolveProductionAuthBackend } from './productionAuthBackend';

describe('resolveProductionAuthBackend', () => {
  test('defaults an omitted or blank value to firebase', () => {
    expect(resolveProductionAuthBackend()).toBe('firebase');
    expect(resolveProductionAuthBackend('')).toBe('firebase');
    expect(resolveProductionAuthBackend('   ')).toBe('firebase');
  });

  test('accepts the two production auth backends, trimming whitespace', () => {
    expect(resolveProductionAuthBackend('firebase')).toBe('firebase');
    expect(resolveProductionAuthBackend(' clerk-d1 ')).toBe('clerk-d1');
  });

  test('rejects unknown values instead of silently picking an auth backend', () => {
    for (const value of ['clerk', 'Clerk-D1', 'firestore', 'clerk_d1']) {
      expect(() => resolveProductionAuthBackend(value)).toThrow(/Invalid VITE_PRODUCTION_AUTH_BACKEND/);
    }
  });
});

describe('isClerkD1BuildSelected', () => {
  test('a production build stays on Firebase when the backend is omitted or firebase', () => {
    expect(isClerkD1BuildSelected('production')).toBe(false);
    expect(isClerkD1BuildSelected('production', 'firebase')).toBe(false);
  });

  test('a production build uses Clerk+D1 only when the backend is explicitly clerk-d1', () => {
    expect(isClerkD1BuildSelected('production', 'clerk-d1')).toBe(true);
  });

  test('a beta build always uses Clerk+D1, whatever the production backend says', () => {
    expect(isClerkD1BuildSelected('beta')).toBe(true);
    expect(isClerkD1BuildSelected('beta', 'firebase')).toBe(true);
    expect(isClerkD1BuildSelected('beta', 'clerk-d1')).toBe(true);
  });

  test('local and staging builds never use Clerk+D1', () => {
    expect(isClerkD1BuildSelected('local')).toBe(false);
    expect(isClerkD1BuildSelected('staging')).toBe(false);
    expect(isClerkD1BuildSelected('local', 'firebase')).toBe(false);
  });

  test('clerk-d1 on a non-production, non-beta target fails the build rather than being ignored', () => {
    expect(() => isClerkD1BuildSelected('local', 'clerk-d1')).toThrow(/only applies to VITE_BUILD_TARGET=production/);
    expect(() => isClerkD1BuildSelected('staging', 'clerk-d1')).toThrow(/only applies to VITE_BUILD_TARGET=production/);
  });
});
