/** The Review drawer is a development-only tool. */
import { isReviewDrawerEnabled } from './reviewTools';

describe('isReviewDrawerEnabled', () => {
  afterEach(() => {
    globalThis.__GFC_DEV_MODE__ = false;
  });

  test('follows the build dev switch', () => {
    globalThis.__GFC_DEV_MODE__ = false;
    expect(isReviewDrawerEnabled()).toBe(false);
    globalThis.__GFC_DEV_MODE__ = true;
    expect(isReviewDrawerEnabled()).toBe(true);
  });
});
