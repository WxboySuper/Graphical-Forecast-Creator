/**
 * Instrumentation test boundary: this suite verifies Sentry initialization,
 * route tracing, error capture, redaction, and Redux breadcrumb behavior at
 * the client observability boundary.
 */
import * as Sentry from '@sentry/react';
import type { GfcDesktopBridge } from './desktop/desktopBridge';

jest.mock('@sentry/react', () => ({
  addBreadcrumb: jest.fn(),
  init: jest.fn(),
  reactRouterV7BrowserTracingIntegration: jest.fn(() => ({})),
}));

describe('instrument', () => {
  const globalScope = globalThis as typeof globalThis & {
    __GFC_SENTRY_DSN__?: string;
    __GFC_SENTRY_ENVIRONMENT__?: string;
    __GFC_APP_VERSION__?: string;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    globalScope.__GFC_SENTRY_DSN__ = '';
    globalScope.__GFC_SENTRY_ENVIRONMENT__ = '';
    globalScope.__GFC_APP_VERSION__ = '1.0.0';
  });

  it('tags Sentry events with the same client platform the usage events carry', () => {
    globalScope.__GFC_SENTRY_DSN__ = 'https://example@o0.ingest.sentry.io/0';
    globalScope.__GFC_SENTRY_ENVIRONMENT__ = 'production';
    jest.isolateModules(() => {
      require('./instrument');
    });
    expect((Sentry.init as jest.Mock).mock.calls[0][0].initialScope).toEqual({ tags: { client_platform: 'web' } });

    jest.clearAllMocks();
    window.gfcDesktop = { platform: 'darwin' } as unknown as GfcDesktopBridge;
    try {
      jest.isolateModules(() => {
        require('./instrument');
      });
      expect((Sentry.init as jest.Mock).mock.calls[0][0].initialScope).toEqual({ tags: { client_platform: 'desktop-mac' } });
    } finally {
      delete window.gfcDesktop;
    }
  });

  it('is disabled without a DSN', () => {
    jest.isolateModules(() => {
      globalScope.__GFC_SENTRY_DSN__ = '';
      // skipcq: JS-C1003, JS-0359 — isolateModules needs require for fresh module load
      const { isSentryEnabled: enabled } = require('./instrument');
      expect(enabled()).toBe(false);
      expect(Sentry.init).not.toHaveBeenCalled();
    });
  });

  it('initializes Sentry with tracing when a DSN is configured', () => {
    jest.isolateModules(() => {
      globalScope.__GFC_SENTRY_DSN__ = 'https://example@o0.ingest.sentry.io/0';
      globalScope.__GFC_SENTRY_ENVIRONMENT__ = 'production';
      // skipcq: JS-C1003, JS-0359 — isolateModules needs require for fresh module load
      const { isSentryEnabled: enabled } = require('./instrument');
      expect(enabled()).toBe(true);
      expect(Sentry.init).toHaveBeenCalledWith(
        expect.objectContaining({
          dsn: 'https://example@o0.ingest.sentry.io/0',
          tunnel: '/api/sentry-tunnel',
          environment: 'production',
          release: 'graphical-forecast-creator@1.0.0',
          dataCollection: {
            userInfo: false,
            cookies: false,
            httpHeaders: { request: false, response: false },
            httpBodies: [],
            urlQueryParams: false,
            genAI: { inputs: false, outputs: false },
            databaseQueryData: false,
          },
          normalizeDepth: 10,
          beforeSend: expect.any(Function),
          beforeSendTransaction: expect.any(Function),
          beforeSendSpan: expect.any(Function),
          beforeBreadcrumb: expect.any(Function),
          tracesSampleRate: 0.1,
          tracePropagationTargets: expect.arrayContaining([
            'localhost',
            expect.any(RegExp),
            expect.any(RegExp),
            expect.any(RegExp),
          ]),
        })
      );
      const initCall = (Sentry.init as jest.Mock).mock.calls[0][0];
      expect(initCall.integrations).toHaveLength(1);
      expect(initCall.dataCollection.userInfo).toBe(false);
      expect(initCall.dataCollection.httpHeaders).toEqual({ request: false, response: false });
    });
  });

  it('removes account, request, context, and breadcrumb data before sending errors', () => {
    jest.isolateModules(() => {
      const beforeSend = loadBeforeSend();
      const event = {
        message: 'Failure for meteor@example.com, 192.0.2.18 and abcdefghijklmnopqrstuvwxyz12',
        user: { id: 'full-firebase-user-id', email: 'meteor@example.com' },
        request: { url: 'https://app.gfcweather.com/forecast/private-cycle?uid=full-firebase-user-id', headers: { Authorization: 'Bearer secret' } },
        contexts: { account: { uid: 'full-firebase-user-id' } },
        extra: { email: 'meteor@example.com' },
        tags: { uid: 'full-firebase-user-id', area: 'forecast' },
        breadcrumbs: [{ category: 'console', message: 'User meteor@example.com', data: { uid: 'full-firebase-user-id' } }],
        exception: { values: [{ value: 'Failure for meteor@example.com abcdefghijklmnopqrstuvwxyz12', stacktrace: { frames: [{ filename: 'src/App.tsx' }] } }] },
      };
      beforeSend(event as never, {});
      expect(event.user).toBeUndefined();
      expect(event.request).toBeUndefined();
      expect(event.contexts).toBeUndefined();
      expect(event.extra).toBeUndefined();
      expect(event.tags).toEqual({ area: 'forecast' });
      expect(event.message).not.toMatch(/meteor@example.com|192\.0\.2\.18|abcdefghijklmnopqrstuvwxyz12/);
      expect(event.exception.values[0].value).not.toMatch(/meteor@example.com|abcdefghijklmnopqrstuvwxyz12/);
      expect(event.breadcrumbs[0]).toEqual(expect.objectContaining({ category: 'console', message: 'User [redacted-email]' }));
      expect(event.breadcrumbs[0].data).toBeUndefined();
    });
  });

  const createOpenLayersCanvasEvent = (
    value: string,
    mechanismType = 'auto.browser.browserapierrors.requestAnimationFrame'
  ) => ({
    exception: {
      values: [
        {
          value,
          mechanism: {
            type: mechanismType,
            handled: false,
          },
          stacktrace: {
            frames: [{ filename: 'assets/index-BmG6v9Rh.js', function: 'n' }],
          },
        },
      ],
    },
  });

  it.each([
    ["Safari/WebKit observed shape", "null is not an object (evaluating 'a.canvas')"],
    ["Safari/WebKit alternate minified name", "null is not an object (evaluating 'b.canvas')"],
    ["Safari/WebKit two-character minified name", "null is not an object (evaluating 'ab.canvas')"],
  ])('drops OpenLayers canvas render-frame noise: %s', (_label, message) => {
    expectBeforeSendToDrop(() => createOpenLayersCanvasEvent(message));
  });

  it('keeps matching canvas TypeErrors when they come from application frames', () => {
    expectBeforeSendToKeep(() =>
      createOpenLayersCanvasEvent(
        "null is not an object (evaluating 'a.canvas')",
        'auto.browser.global_handlers.onerror'
      )
    );
  });

  const createRequestLifecycleEvent = (value: string, withStack = false) => ({
    exception: {
      values: [
        {
          value,
          stacktrace: withStack
            ? { frames: [{ filename: 'src/lib/openFreeMap.ts', function: 'loadStyle' }] }
            : undefined,
        },
      ],
    },
  });

  const createRequestLifecycleEventWithFrames = (value: string, frames: unknown[]) => ({
    exception: {
      values: [{ value, stacktrace: { frames } }],
    },
  });

  const createOpaqueGlobalError = (value = 'uncaught exception: undefined', withStack = false) => ({
    exception: {
      values: [
        {
          value,
          mechanism: {
            type: 'auto.browser.global_handlers.onerror',
            handled: false,
          },
          stacktrace: withStack
            ? { frames: [{ filename: 'src/App.tsx', function: 'renderForecast', lineno: 10 }] }
            : undefined,
        },
      ],
    },
  });

  const createKeylessUnhandledRejection = (
    value: string,
    options: {
      type?: string;
      mechanismType?: string;
      frameFilename?: string;
      frameFilenames?: string[];
      breadcrumbs?: Array<{ category?: string; message?: string }>;
    } = {},
  ) => ({
    exception: {
      values: [
        {
          type: options.type,
          value,
          mechanism: {
            type: options.mechanismType ?? 'auto.browser.global_handlers.onunhandledrejection',
            handled: false,
          },
          stacktrace: options.frameFilenames
            ? { frames: options.frameFilenames.map((filename) => ({ filename, function: 'error' })) }
            : options.frameFilename
              ? { frames: [{ filename: options.frameFilename, function: 'renderForecast' }] }
              : undefined,
        },
      ],
    },
    breadcrumbs: options.breadcrumbs,
  });

  const customEventRejectionMessage =
    'Event `CustomEvent` (type=unhandledrejection) captured as promise rejection';
  const emptyObjectRejectionMessage =
    'Object captured as promise rejection with keys: [object has no keys]';

  const keylessUnhandledRejectionCases: Array<[
    string,
    string,
    Parameters<typeof createKeylessUnhandledRejection>[1],
    boolean,
  ]> = [
    [
      'drops the CustomEvent wrapper',
      customEventRejectionMessage,
      { type: 'CustomEvent' },
      true,
    ],
    [
      'drops the empty Object wrapper',
      emptyObjectRejectionMessage,
      { type: 'UnhandledRejection' },
      true,
    ],
    [
      'keeps the CustomEvent wrapper with an app frame',
      customEventRejectionMessage,
      { type: 'CustomEvent', frameFilename: 'src/App.tsx' },
      false,
    ],
    [
      'keeps the empty Object wrapper with an app frame',
      emptyObjectRejectionMessage,
      { type: 'UnhandledRejection', frameFilename: 'src/App.tsx' },
      false,
    ],
    [
      'keeps the CustomEvent wrapper from another mechanism',
      customEventRejectionMessage,
      { type: 'CustomEvent', mechanismType: 'auto.browser.global_handlers.onerror' },
      false,
    ],
    [
      'keeps the empty Object wrapper from another mechanism',
      emptyObjectRejectionMessage,
      { type: 'UnhandledRejection', mechanismType: 'auto.browser.global_handlers.onerror' },
      false,
    ],
    [
      'keeps wrappers with actionable breadcrumbs',
      customEventRejectionMessage,
      { type: 'CustomEvent', breadcrumbs: [{ message: 'forecast route loaded' }] },
      false,
    ],
    [
      'keeps other unhandled rejection messages',
      'Object captured as promise rejection with keys: [object has keys: value]',
      { type: 'UnhandledRejection' },
      false,
    ],
  ];

  const loadBeforeSend = () => {
    globalScope.__GFC_SENTRY_DSN__ = 'https://example@o0.ingest.sentry.io/0';
    // skipcq: JS-C1003, JS-0359 — isolateModules needs require for fresh module load
    return require('./instrument').beforeSend;
  };

  const expectBeforeSendToDrop = <T extends object>(createEvent: () => T) => {
    jest.isolateModules(() => {
      const beforeSend = loadBeforeSend();

      expect(beforeSend(createEvent() as Parameters<typeof beforeSend>[0], {})).toBeNull();
    });
  };

  const expectBeforeSendToKeep = <T extends object>(createEvent: () => T) => {
    jest.isolateModules(() => {
      const beforeSend = loadBeforeSend();
      const event = createEvent() as Parameters<typeof beforeSend>[0];

      expect(beforeSend(event, {})).toBe(event);
    });
  };

  it.each([
    ['GFC-WEB-K NetworkError', 'A network error occurred.'],
    ['GFC-WEB-F wrapped NetworkError', 'NetworkError: A network error occurred.'],
    ['GFC-WEB-E wrapped AbortError', 'AbortError: The user aborted a request.'],
    ['bare AbortError variant', 'The user aborted a request.'],
    ['GFC-WEB-P idb AbortError DOMException', 'AbortError: AbortError'],
    ['bare GFC-WEB-P idb AbortError value', 'AbortError'],
  ])('drops no-stack request lifecycle noise: %s', (_label, message) => {
    expectBeforeSendToDrop(() => createRequestLifecycleEvent(message));
  });

  it('drops no-stack AbortError rejections even when breadcrumbs provide context', () => {
    expectBeforeSendToDrop(() => ({
      ...createRequestLifecycleEvent('AbortError: AbortError'),
      breadcrumbs: [{ message: '@firebase/app: Error thrown when reading from IndexedDB.' }],
    }));
  });

  it('keeps matching request lifecycle errors with stack frames', () => {
    expectBeforeSendToKeep(() => createRequestLifecycleEvent('A network error occurred.', true));
  });

  it('keeps AbortError rejections with stack frames', () => {
    expectBeforeSendToKeep(() => createRequestLifecycleEvent('AbortError: AbortError', true));
  });

  it.each([
    ['raw Failed to fetch', 'Failed to fetch'],
    ['TypeError-prefixed Failed to fetch', 'TypeError: Failed to fetch'],
    ['NetworkError-prefixed Failed to fetch', 'NetworkError: Failed to fetch'],
  ])('drops no-stack fetch-failure lifecycle noise (GFC-WEB-Q): %s', (_label, message) => {
    expectBeforeSendToDrop(() => createRequestLifecycleEvent(message));
  });

  it('drops fetch-failure noise even when breadcrumbs provide context (GFC-WEB-Q)', () => {
    expectBeforeSendToDrop(() => ({
      ...createRequestLifecycleEvent('Failed to fetch'),
      breadcrumbs: [
        { category: 'redux.action', message: 'forecast/applyAutoCategoricalSync' },
        { category: 'ui.click' },
        { category: 'http', message: 'firestore.googleapis.com', data: { status_code: 200 } },
      ],
    }));
  });

  it('drops fetch-failure noise when only third-party SDK frames are present (GFC-WEB-Q)', () => {
    expectBeforeSendToDrop(() =>
      createRequestLifecycleEventWithFrames('Failed to fetch', [
        { filename: 'node_modules/@firebase/webchannel-wrapper/dist/index.js', function: 'a' },
        { filename: 'node_modules/@firebase/firestore/dist/index.js', function: 'b' },
      ])
    );
  });

  it('keeps fetch-failure errors when they carry application stack frames', () => {
    expectBeforeSendToKeep(() => createRequestLifecycleEvent('Failed to fetch', true));
  });

  it('drops fetch-failure noise when frames point into the bare firebase package', () => {
    expectBeforeSendToDrop(() =>
      createRequestLifecycleEventWithFrames('Failed to fetch', [
        { filename: 'firebase/firestore/dist/index.mjs', function: 'n' },
      ])
    );
  });

  it('keeps fetch-failure noise when a frame has no filename (conservative)', () => {
    expectBeforeSendToKeep(() =>
      createRequestLifecycleEventWithFrames('Failed to fetch', [{ filename: '', function: 'n' }])
    );
  });

  it.each([
    ['double-space NetworkError', 'NetworkError:  A network error occurred.'],
    ['leading/trailing whitespace', '  AbortError:   The user aborted a request.  '],
  ])('drops whitespace variants of request lifecycle noise: %s', (_label, message) => {
    expectBeforeSendToDrop(() => createRequestLifecycleEvent(message));
  });

  it('drops no-stack opaque global error noise from Firefox', () => {
    expectBeforeSendToDrop(() => createOpaqueGlobalError());
  });

  it('keeps real Error rejections', () => {
    expectBeforeSendToKeep(() =>
      createKeylessUnhandledRejection(customEventRejectionMessage, {
        type: 'Error',
      })
    );
  });

  it('drops literal Sentry type/value shapes for both keyless wrappers', () => {
    jest.isolateModules(() => {
      const beforeSend = loadBeforeSend();
      const mechanism = {
        type: 'auto.browser.global_handlers.onunhandledrejection',
        handled: false,
      };
      const events = [
        {
          exception: {
            values: [{
              type: 'CustomEvent',
              value: 'Event `CustomEvent` (type=unhandledrejection) captured as promise rejection',
              mechanism,
            }],
          },
        },
        {
          exception: {
            values: [{
              type: 'UnhandledRejection',
              value: 'Object captured as promise rejection with keys: [object has no keys]',
              mechanism,
            }],
          },
        },
      ];

      events.forEach((event) => {
        expect(beforeSend(event as Parameters<typeof beforeSend>[0], {})).toBeNull();
      });
    });
  });

  it.each(keylessUnhandledRejectionCases)('%s', (_label, message, options, shouldDrop) => {
    jest.isolateModules(() => {
      const beforeSend = loadBeforeSend();
      const event = createKeylessUnhandledRejection(message, options) as Parameters<typeof beforeSend>[0];

      expect(beforeSend(event, {})).toBe(shouldDrop ? null : event);
    });
  });

  const createSdkPlaceholderStackError = (frame: object) => {
    const event = createOpaqueGlobalError();
    return {
      exception: {
        values: [{ ...event.exception.values[0], stacktrace: { frames: [frame] } }],
      },
    };
  };

  it('drops the opaque global error carrying only the SDK stand-in frame (GFC-WEB-15)', () => {
    expectBeforeSendToDrop(() => createSdkPlaceholderStackError({
      filename: 'https://app.gfcweather.com/',
      function: '?',
      lineno: 0,
      colno: 1,
      in_app: true,
    }));
  });

  it.each([
    ['a line number', { filename: 'https://app.gfcweather.com/', function: '?', lineno: 12 }],
    ['a function name', { filename: 'https://app.gfcweather.com/', function: 'save', lineno: 0 }],
    ['a script filename', { filename: 'https://app.gfcweather.com/assets/index-a1.js', function: '?', lineno: 0 }],
  ])('keeps opaque global errors whose frame has %s', (_label, frame) => {
    expectBeforeSendToKeep(() => createSdkPlaceholderStackError(frame));
  });

  const deletedDatabaseMessage = 'UnknownError: Database deleted by request of the user';

  it('drops the cleared-site-data IndexedDB rejection despite breadcrumbs (GFC-WEB-14)', () => {
    expectBeforeSendToDrop(() => createKeylessUnhandledRejection(deletedDatabaseMessage, {
      type: 'Error',
      breadcrumbs: [{ category: 'console', message: 'Error thrown when reading from IndexedDB.' }],
    }));
  });

  const bundledFrames = [
    'https://app.gfcweather.com/assets/index-a1b2c3d4.js',
    'https://app.gfcweather.com/assets/index-a1b2c3d4.js',
  ];

  it('drops the cleared-site-data rejection with bundled frames when Firebase logged the IndexedDB failure (GFC-WEB-1P)', () => {
    expectBeforeSendToDrop(() => createKeylessUnhandledRejection(deletedDatabaseMessage, {
      type: 'UnknownError',
      frameFilenames: bundledFrames,
      breadcrumbs: [
        { category: 'redux.action' },
        {
          category: 'console',
          message: '[2026-12-19T20:49:49.080Z]  @firebase/app: Firebase: Error thrown when opening IndexedDB. Original error: The operation failed for reasons unrelated to the database itself.',
        },
      ],
    }));
  });

  it('keeps the deleted-database rejection with bundled frames and no Firebase IndexedDB breadcrumb', () => {
    expectBeforeSendToKeep(() => createKeylessUnhandledRejection(deletedDatabaseMessage, {
      type: 'UnknownError',
      frameFilenames: bundledFrames,
      breadcrumbs: [{ category: 'redux.action' }],
    }));
  });

  it.each([
    ['has a stack frame', deletedDatabaseMessage, { frameFilename: 'src/App.tsx' }],
    ['was not an unhandled rejection', deletedDatabaseMessage, { mechanismType: 'generic' }],
    ['is a different IndexedDB failure', 'UnknownError: Internal error opening backing store', {}],
  ])('keeps an IndexedDB error that %s', (_label, message, options) => {
    expectBeforeSendToKeep(() => createKeylessUnhandledRejection(message, { type: 'Error', ...options }));
  });

  it('keeps opaque global errors when they have application stack frames', () => {
    expectBeforeSendToKeep(() => createOpaqueGlobalError(undefined, true));
  });

  it('keeps opaque global errors when breadcrumbs provide context', () => {
    jest.isolateModules(() => {
      const beforeSend = loadBeforeSend();
      const event = createOpaqueGlobalError();
      event.breadcrumbs = [{ message: 'forecast route loaded' }];

      expect(beforeSend(event, {})).toBe(event);
    });
  });

  it('drops opaque global errors with only Redux initialization context', () => {
    expectBeforeSendToDrop(() => {
      return {
        ...createOpaqueGlobalError(),
        breadcrumbs: [{
          category: 'redux.action',
          data: { type: '@@redux/INITu.s.n.p.5.4' },
        }],
      };
    });
  });

  it('keeps the opaque message when it comes from another mechanism', () => {
    expectBeforeSendToKeep(() => {
      const event = createOpaqueGlobalError();
      event.exception.values[0].mechanism.type = 'auto.browser.global_handlers.onunhandledrejection';
      return event;
    });
  });

  const cspUnsafeEvalMessage =
    "Evaluating a string as JavaScript violates the following Content Security Policy directive because 'unsafe-eval' is not an allowed source of script: script-src 'self' https://apis.google.com\".\n";

  const createCspUnsafeEvalEvent = (options: {
    type?: string;
    value?: string;
    frames?: Array<{ filename?: string; function?: string; lineno?: number; colno?: number; inApp?: boolean }>;
  } = {}) => ({
    exception: {
      values: [
        {
          type: options.type ?? 'EvalError',
          value: options.value ?? cspUnsafeEvalMessage,
          mechanism: {
            type: 'auto.browser.global_handlers.onerror',
            handled: false,
          },
          stacktrace: {
            frames: options.frames ?? [
              { filename: '<anonymous>', lineno: 1, colno: 23, inApp: true },
              { filename: '<anonymous>', lineno: 1, colno: 5, inApp: true },
              { filename: '<anonymous>', function: 'new Function', lineno: 1, inApp: true },
            ],
          },
        },
      ],
    },
  });

  it('drops the third-party Google sign-in CSP unsafe-eval noise (GFC-WEB-1N)', () => {
    expectBeforeSendToDrop(() => createCspUnsafeEvalEvent());
  });

  it('drops the Chromium wording of third-party CSP unsafe-eval noise', () => {
    expectBeforeSendToDrop(() =>
      createCspUnsafeEvalEvent({
        value:
          'Refused to evaluate a string as JavaScript because \'unsafe-eval\' is not an allowed source of script in the following Content Security Policy directive: "script-src \'self\' https://apis.google.com".',
      })
    );
  });

  it('drops CSP unsafe-eval noise whose stack names the apis.google.com script', () => {
    expectBeforeSendToDrop(() =>
      createCspUnsafeEvalEvent({
        frames: [
          { filename: 'https://apis.google.com/_/scs/abc-static/_/js/k=gapi.lb.en/test/m=gapi_iframes', lineno: 1, colno: 23 },
          { filename: 'https://apis.google.com/js/api.js', function: 'new Function', lineno: 1, colno: 1 },
        ],
      })
    );
  });

  it('keeps CSP unsafe-eval errors with an application stack frame', () => {
    expectBeforeSendToKeep(() =>
      createCspUnsafeEvalEvent({
        frames: [
          { filename: '<anonymous>', lineno: 1, colno: 23, inApp: true },
          { filename: 'assets/index-DsJvaxho.js', function: 'evaluateRule', lineno: 42, colno: 8 },
        ],
      })
    );
  });

  it('keeps CSP unsafe-eval errors when the app frame is a full app URL', () => {
    expectBeforeSendToKeep(() =>
      createCspUnsafeEvalEvent({
        frames: [
          { filename: 'https://app.gfcweather.com/assets/index-DsJvaxho.js', function: 'evaluateRule', lineno: 42, colno: 8 },
        ],
      })
    );
  });

  it('keeps a matching CSP message when the exception type is not EvalError', () => {
    expectBeforeSendToKeep(() => createCspUnsafeEvalEvent({ type: 'Error' }));
  });

  it('keeps other EvalErrors', () => {
    expectBeforeSendToKeep(() =>
      createCspUnsafeEvalEvent({
        value: 'EvalError: evaluation failed in forecast rule',
      })
    );
  });

  it('keeps CSP errors that are not about unsafe-eval', () => {
    expectBeforeSendToKeep(() =>
      createCspUnsafeEvalEvent({
        value:
          "Refused to evaluate a string as JavaScript because 'unsafe-inline' is not an allowed source of script in the following Content Security Policy directive: \"script-src 'self'\".",
      })
    );
  });

  it('keeps matching request lifecycle messages without exception values', () => {
    expectBeforeSendToKeep(() => ({ message: 'A network error occurred.' }));
  });

  it('keeps unrelated application errors', () => {
    expectBeforeSendToKeep(() => createRequestLifecycleEvent('Cannot read properties of undefined'));
  });

  it('drops explicitly tagged expected Monitor reference outages', () => {
    expectBeforeSendToDrop(() => ({
      ...createRequestLifecycleEvent('SPC mesoscale discussions unavailable.'),
      tags: {
        gfc_area: 'monitor',
        gfc_monitor_reference_layer: 'spc-mesoscale-discussion',
        gfc_monitor_reference_outage: 'true',
      },
    }));
  });

  it('records expected Monitor outages as breadcrumb context instead of a dropped error', () => {
    jest.isolateModules(() => {
      globalScope.__GFC_SENTRY_DSN__ = 'https://example@o0.ingest.sentry.io/0';
      // skipcq: JS-C1003, JS-0359 — isolateModules needs require for fresh module load
      const { captureExpectedMonitorReferenceFailure } = require('./instrument');

      captureExpectedMonitorReferenceFailure('spc-mesoscale-discussion', new Error('SPC unavailable'));

      expect(Sentry.addBreadcrumb).toHaveBeenCalledWith({
        category: 'monitor.reference',
        level: 'warning',
        message: 'Expected upstream failure for spc-mesoscale-discussion',
        data: {
          sourceId: 'spc-mesoscale-discussion',
          expectedUpstreamFailure: true,
          error: { name: 'Error' },
        },
      });
    });
  });

  it('records bounded retry context without recording provider error messages', () => {
    jest.isolateModules(() => {
      globalScope.__GFC_SENTRY_DSN__ = 'https://example@o0.ingest.sentry.io/0';
      // skipcq: JS-C1003, JS-0359 — isolateModules needs require for fresh module load
      const { captureExpectedMonitorReferenceFailure } = require('./instrument');

      captureExpectedMonitorReferenceFailure(
        'spc-mesoscale-discussion',
        Object.assign(new Error('SPC unavailable (503)'), {
          name: 'MonitorReferenceError',
          retryable: true,
        })
      );
      captureExpectedMonitorReferenceFailure('spc-mesoscale-discussion', 'provider response');

      expect(Sentry.addBreadcrumb).toHaveBeenNthCalledWith(1, expect.objectContaining({
        data: expect.objectContaining({ error: { name: 'MonitorReferenceError', retryable: true } }),
      }));
      expect(Sentry.addBreadcrumb).toHaveBeenNthCalledWith(2, expect.objectContaining({
        data: expect.objectContaining({ error: { type: 'string' } }),
      }));
    });
  });

  describe('chunk load errors while the app server is unreachable', () => {
    const originalFetch = global.fetch;
    let fetchMock: jest.Mock;

    const mockNavigatorOnline = (online: boolean) => {
      jest.spyOn(globalThis.navigator, 'onLine', 'get').mockReturnValue(online);
    };

    const callBeforeSend = <T extends object>(createEvent: () => T) => {
      let result: unknown;
      jest.isolateModules(() => {
        const beforeSend = loadBeforeSend();
        result = beforeSend(createEvent() as Parameters<typeof beforeSend>[0], {});
      });
      return result;
    };

    const createChunkLoadEvent = (
      value = 'Failed to fetch dynamically imported module: https://app.gfcweather.com/assets/ForecastPage-abc.js',
      options: { message?: string } = {},
    ) => ({
      message: options.message ?? 'Chunk load failed',
      user: { email: 'meteor@example.com' },
      request: { url: 'https://app.gfcweather.com/forecast?uid=secret' },
      exception: {
        values: [{ type: 'TypeError', value }],
      },
    });

    beforeEach(() => {
      mockNavigatorOnline(true);
      fetchMock = jest.fn();
      global.fetch = fetchMock as unknown as typeof fetch;
    });

    afterEach(() => {
      global.fetch = originalFetch;
      jest.restoreAllMocks();
    });

    it.each([
      'Unable to preload CSS for https://app.gfcweather.com/assets/ForecastMap-2yPt00pt.css',
      'Failed to fetch dynamically imported module: https://app.gfcweather.com/assets/ForecastPage-abc.js',
      'Importing a module script failed.',
    ])('drops a chunk load error while offline without probing: %s', async (message) => {
      mockNavigatorOnline(false);

      await expect(callBeforeSend(() => createChunkLoadEvent(message))).resolves.toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('drops a chunk load error when the same-origin version probe rejects', async () => {
      fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

      await expect(callBeforeSend(() => createChunkLoadEvent())).resolves.toBeNull();
      expect(fetchMock).toHaveBeenCalledWith(
        '/version.json',
        expect.objectContaining({ cache: 'no-store', signal: expect.any(AbortSignal) })
      );
    });

    it('drops a chunk load error when the version probe times out', async () => {
      jest.useFakeTimers();
      try {
        fetchMock.mockImplementation(
          (_url: string, init?: RequestInit) =>
            new Promise((_resolve, reject) => {
              init?.signal?.addEventListener('abort', () =>
                reject(new DOMException('Aborted', 'AbortError'))
              );
            })
        );

        const result = callBeforeSend(() => createChunkLoadEvent());
        expect(result).toBeInstanceOf(Promise);
        jest.advanceTimersByTime(3000);

        await expect(result).resolves.toBeNull();
        expect(fetchMock).toHaveBeenCalledWith(
          '/version.json',
          expect.objectContaining({ cache: 'no-store', signal: expect.any(AbortSignal) })
        );
      } finally {
        jest.useRealTimers();
      }
    });

    it.each([
      ['a successful response', { ok: true, status: 200 }],
      ['an error response', { ok: false, status: 503 }],
    ])('keeps a scrubbed chunk load error when the probe answers with %s', async (_label, response) => {
      fetchMock.mockResolvedValue(response);

      const event = createChunkLoadEvent(undefined, {
        message: 'Chunk load failed for meteor@example.com',
      });
      const result = callBeforeSend(() => event);

      await expect(result).resolves.toBe(event);
      expect(event.user).toBeUndefined();
      expect(event.request).toBeUndefined();
      expect(event.message).toBe('Chunk load failed for [redacted-email]');
      expect(fetchMock).toHaveBeenCalledWith(
        '/version.json',
        expect.objectContaining({ cache: 'no-store', signal: expect.any(AbortSignal) })
      );
    });

    it.each([true, false])(
      'keeps unrelated errors synchronous without probing when navigator.onLine is %s',
      (online) => {
        mockNavigatorOnline(online);
        const event = {
          message: 'Cannot read properties of undefined',
          exception: { values: [{ type: 'TypeError', value: 'Cannot read properties of undefined' }] },
        };

        const result = callBeforeSend(() => event);

        expect(result).toBe(event);
        expect(result).not.toBeInstanceOf(Promise);
        expect(fetchMock).not.toHaveBeenCalled();
      }
    );
  });
});
