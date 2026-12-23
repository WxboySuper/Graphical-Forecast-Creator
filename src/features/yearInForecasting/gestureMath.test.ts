/** Wheel normalization and momentum lock behavior. */
import { normalizeWheelDelta, wheelDirection, type WheelState } from './gestureMath';

const freshWheel = (): WheelState => ({ accum: 0, lastTime: 0, lockUntil: 0 });

describe('wheel navigation math', () => {
  test('keeps the lock armed while trackpad momentum events continue, then re-arms after a quiet gap', () => {
    const state = freshWheel();
    expect(wheelDirection({ state, deltaY: 40, now: 1000 })).toBe(1);

    for (let now = 1100; now <= 3000; now += 100) {
      expect(wheelDirection({ state, deltaY: 40, now })).toBe(0);
    }

    expect(wheelDirection({ state, deltaY: 40, now: 3300 })).toBe(1);
  });

  test('normalizes pixel, line, and page wheel deltas to pixels', () => {
    expect(normalizeWheelDelta({ deltaY: 40, deltaMode: 0, pageHeight: 800 })).toBe(40);
    expect(normalizeWheelDelta({ deltaY: 3, deltaMode: 1, pageHeight: 800 })).toBe(48);
    expect(normalizeWheelDelta({ deltaY: 1, deltaMode: 2, pageHeight: 800 })).toBe(800);
  });
});
