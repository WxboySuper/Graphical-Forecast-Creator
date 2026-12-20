/** Count-up starts at zero on activation instead of flashing the final value first. */
import { act, renderHook } from '@testing-library/react';
import { useCountUp } from './sceneHooks';

describe('useCountUp', () => {
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCancel = globalThis.cancelAnimationFrame;

  afterEach(() => {
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCancel;
    jest.restoreAllMocks();
  });

  test('keeps state at zero while inactive and starts from zero when activated', () => {
    let nextId = 0;
    const frames = new Map<number, FrameRequestCallback>();
    globalThis.requestAnimationFrame = jest.fn((callback: FrameRequestCallback) => {
      nextId += 1;
      frames.set(nextId, callback);
      return nextId;
    });
    globalThis.cancelAnimationFrame = jest.fn((id: number) => {
      frames.delete(id);
    });

    const { result, rerender, unmount } = renderHook(
      ({ active }: { active: boolean }) => useCountUp({ target: 10, active, reducedMotion: false }),
      { initialProps: { active: false } },
    );

    expect(result.current).toBe(10);
    rerender({ active: true });
    expect(result.current).toBe(0);

    act(() => {
      const first = Array.from(frames.entries())[0];
      frames.delete(first[0]);
      first[1](1000);
      const second = Array.from(frames.entries())[0];
      frames.delete(second[0]);
      second[1](1700);
    });

    expect(result.current).toBe(10);

    rerender({ active: false });
    expect(result.current).toBe(10);
    rerender({ active: true });
    expect(result.current).toBe(0);
    unmount();
  });
});
