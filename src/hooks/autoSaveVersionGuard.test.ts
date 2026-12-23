/**
 * Unit tests for the autosave key lock wrapper. Web Locks can refuse a request
 * (SecurityError, InvalidStateError); the wrapper must still run the operation
 * exactly once and must not leave a rejected promise behind.
 */
import { runAutoSaveKeyLocked } from './autoSaveVersionGuard';

const installLocks = (locks: unknown) => {
  Object.defineProperty(window.navigator, 'locks', { value: locks, configurable: true });
};

/** Lets rejected promises and their handlers settle on the real event loop. */
const settle = () => new Promise<void>((resolve) => {
  setTimeout(resolve, 0);
});

describe('runAutoSaveKeyLocked', () => {
  afterEach(() => {
    Reflect.deleteProperty(window.navigator, 'locks');
  });

  test('runs the operation inside the autosave key lock when Web Locks grants it', async () => {
    const request = jest.fn((_name: string, callback: () => unknown) => Promise.resolve(callback()));
    installLocks({ request });
    const operation = jest.fn();

    runAutoSaveKeyLocked('forecastData', operation);
    await settle();

    expect(request).toHaveBeenCalledWith('gfc-autosave:forecastData', expect.any(Function));
    expect(operation).toHaveBeenCalledTimes(1);
  });

  test('runs the operation unlocked when the lock request rejects with SecurityError', async () => {
    installLocks({
      request: () => Promise.reject(new DOMException('blocked', 'SecurityError')),
    });
    const operation = jest.fn();

    runAutoSaveKeyLocked('forecastData', operation);
    await settle();

    expect(operation).toHaveBeenCalledTimes(1);
  });

  test('runs the operation unlocked when the lock request throws synchronously', async () => {
    installLocks({
      request: () => {
        throw new DOMException('invalid', 'InvalidStateError');
      },
    });
    const operation = jest.fn();

    runAutoSaveKeyLocked('forecastData', operation);
    await settle();

    expect(operation).toHaveBeenCalledTimes(1);
  });

  test('does not run the operation a second time when the request rejects after the lock callback ran', async () => {
    installLocks({
      request: (_name: string, callback: () => unknown) => {
        callback();
        return Promise.reject(new DOMException('invalid', 'InvalidStateError'));
      },
    });
    const operation = jest.fn();

    runAutoSaveKeyLocked('forecastData', operation);
    await settle();

    expect(operation).toHaveBeenCalledTimes(1);
  });

  test('leaves no unhandled rejection when the lock request is refused', async () => {
    const onUnhandled = jest.fn();
    process.on('unhandledRejection', onUnhandled);
    try {
      installLocks({
        request: () => Promise.reject(new DOMException('blocked', 'SecurityError')),
      });

      runAutoSaveKeyLocked('forecastData', jest.fn());
      await settle();

      expect(onUnhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});
