/**
 * Client instrumentation boundary: this module configures Sentry, error
 * capture, navigation tracing, and Redux breadcrumbs for supported deployment
 * targets. It owns observability setup and redaction, not product state,
 * authentication, or server-side monitoring.
 */
import * as Sentry from '@sentry/react';
import React from 'react';
import {
  sanitizeBreadcrumb,
  sanitizeStreamedSpan,
  scrubSensitiveEvent,
  scrubTransactionEvent,
} from './instrument-privacy';
import { isChunkLoadError } from './routing/lazyWithReload';
import { getClientPlatform } from './desktop/desktopBridge';
import {
  useLocation,
  useNavigationType,
  createRoutesFromChildren,
  matchRoutes,
} from 'react-router';

declare const __GFC_SENTRY_DSN__: string;
declare const __GFC_SENTRY_ENVIRONMENT__: string;
declare const __GFC_APP_VERSION__: string;

type SentryExceptionValue = NonNullable<NonNullable<Sentry.Event['exception']>['values']>[number];

const OPENLAYERS_CANVAS_MESSAGE = /^null is not an object \(evaluating '[a-z]{1,2}\.canvas'\)$/i;
const REQUEST_ANIMATION_FRAME_MECHANISM = 'auto.browser.browserapierrors.requestAnimationFrame';
const OPAQUE_GLOBAL_ERROR_MESSAGE = /^uncaught exception: undefined$/i;
const GLOBAL_ERROR_MECHANISM = 'auto.browser.global_handlers.onerror';
const SCRIPT_FILENAME = /\.[cm]?[jt]sx?(?:[?#:]|$)/i;
const DELETED_DATABASE_MESSAGE = /^(UnknownError: )?Database deleted by request of the user\.?$/i;
const UNHANDLED_REJECTION_MECHANISM = 'auto.browser.global_handlers.onunhandledrejection';
const KEYLESS_UNHANDLED_REJECTION_VALUES_BY_TYPE = new Map([
  ['CustomEvent', 'Event `CustomEvent` (type=unhandledrejection) captured as promise rejection'],
  ['UnhandledRejection', 'Object captured as promise rejection with keys: [object has no keys]'],
]);
const EXPECTED_MONITOR_REFERENCE_OUTAGE_TAG = 'gfc_monitor_reference_outage';

const REQUEST_LIFECYCLE_MESSAGES = [
  /^(NetworkError: )?A network error occurred\.?$/i,
  /^(AbortError: )?The user aborted a request\.?$/i,
  /^(TypeError: |NetworkError: )?Failed to fetch\.?$/i,
];
const CSP_UNSAFE_EVAL_MESSAGE = /^(?:Evaluating a string as JavaScript violates the following Content Security Policy directive because|Refused to evaluate a string as JavaScript because) 'unsafe-eval' is not an allowed source of script\b/i;
const NON_APP_CSP_EVAL_FRAME = /^(?:<anonymous>$|native$|(?:https?:)?\/\/apis\.google\.com(?:[/:?#]|$)|[a-z][a-z0-9+.-]*-extension:\/\/)/i;
const SERVER_REACHABILITY_PROBE_URL = '/version.json';
const SERVER_REACHABILITY_PROBE_TIMEOUT_MS = 3000;

/** Returns the Sentry DSN baked in at build time, or an empty string when monitoring is off. */
function getSentryDsn(): string {
  return typeof __GFC_SENTRY_DSN__ !== 'undefined' ? __GFC_SENTRY_DSN__ : '';
}

/** True when a DSN was baked into the build (hosted production or beta deploys). */
export function isSentryEnabled(): boolean {
  return Boolean(getSentryDsn().trim());
}

/** Returns the Sentry release string derived from the app version, when available. */
function getRelease(): string | undefined {
  const version = typeof __GFC_APP_VERSION__ !== 'undefined' ? __GFC_APP_VERSION__ : '';
  return version ? `graphical-forecast-creator@${version}` : undefined;
}

/** Returns the configured Sentry environment label (production, beta, etc.). */
function getEnvironment(): string {
  const configured =
    typeof __GFC_SENTRY_ENVIRONMENT__ !== 'undefined' ? __GFC_SENTRY_ENVIRONMENT__ : '';
  return configured.trim() || 'production';
}

/** True for the OpenLayers Safari canvas renderer noise from requestAnimationFrame. */
function isOpenLayersCanvasNoise(value: SentryExceptionValue): boolean {
  return (
    OPENLAYERS_CANVAS_MESSAGE.test(value.value ?? '') &&
    value.mechanism?.type === REQUEST_ANIMATION_FRAME_MECHANISM &&
    value.mechanism.handled === false
  );
}

/** True for the opaque Firefox global error with no exception value or stack. */
function isOpaqueGlobalError(value: SentryExceptionValue): boolean {
  return (
    OPAQUE_GLOBAL_ERROR_MESSAGE.test(value.value ?? '') &&
    value.mechanism?.type === GLOBAL_ERROR_MECHANISM &&
    value.mechanism.handled === false
  );
}

/** True when Firebase logged an IndexedDB failure to the console just before the event. */
function hasFirebaseIndexedDbBreadcrumb(event: Sentry.Event): boolean {
  return (event.breadcrumbs ?? []).some(
    (breadcrumb) =>
      breadcrumb.category === 'console' &&
      /@firebase\/[^\s:]*:.*IndexedDB/i.test(breadcrumb.message ?? ''),
  );
}

/**
 * True for the rejection raised when someone clears site data while Firebase's
 * heartbeat store is writing to IndexedDB (GFC-WEB-14, GFC-WEB-1P). GFC keeps no
 * user data of its own in IndexedDB, so there is nothing to recover or fix.
 *
 * It arrives stackless, or with frames from the idb and Sentry wrappers. The
 * browser only sees bundled asset URLs there (source maps are applied later, in
 * Sentry), so frames cannot tell library code from GFC code. The Firebase
 * console warning that precedes the failure is the signal instead.
 */
function isDeletedDatabaseRejection(value: SentryExceptionValue, event: Sentry.Event): boolean {
  return (
    DELETED_DATABASE_MESSAGE.test(value.value ?? '') &&
    hasUnhandledRejectionMechanism(value) &&
    ((value.stacktrace?.frames?.length ?? 0) === 0 || hasFirebaseIndexedDbBreadcrumb(event))
  );
}

/** True when a rejection wrapper's type and message are one of the known keyless pairs. */
function hasKeylessUnhandledRejectionMessage(value: SentryExceptionValue): boolean {
  return KEYLESS_UNHANDLED_REJECTION_VALUES_BY_TYPE.get(value.type ?? '') === value.value;
}

function hasUnhandledRejectionMechanism(value: SentryExceptionValue): boolean {
  return (
    value.mechanism?.type === UNHANDLED_REJECTION_MECHANISM &&
    value.mechanism.handled === false
  );
}

function isKeylessUnhandledRejectionWrapper(value: SentryExceptionValue): boolean {
  if (!hasKeylessUnhandledRejectionMessage(value)) {
    return false;
  }
  if (value.type === 'Error') {
    return false;
  }
  return hasUnhandledRejectionMechanism(value);
}

/** True for one matching browser rejection wrapper with no actionable context. */
function isKeylessUnhandledRejectionNoise(event: Sentry.Event): boolean {
  const values = event.exception?.values ?? [];
  if (values.length !== 1) {
    return false;
  }
  if (!isKeylessUnhandledRejectionWrapper(values[0])) {
    return false;
  }
  if (hasApplicationStackFrame(values)) {
    return false;
  }

  // As with opaque global errors, keep stackless wrappers when breadcrumbs show
  // useful activity. Their exact messages alone do not explain that context.
  return !hasActionableBreadcrumbs(event);
}

/** True for a no-stack AbortError DOMException rejection (SDK/browser noise). */
function isNoStackAbortError(value: SentryExceptionValue): boolean {
  return (
    (value.stacktrace?.frames?.length ?? 0) === 0 &&
    /^AbortError(: .*)?$/i.test(value.value ?? '')
  );
}

/** True when every frame in a CSP unsafe-eval error is anonymous or third-party. */
function hasOnlyNonApplicationCspEvalFrames(value: SentryExceptionValue): boolean {
  return (value.stacktrace?.frames ?? []).every((frame) => {
    const filename = (frame.filename ?? '').trim();
    if (!filename) {
      return true;
    }
    return NON_APP_CSP_EVAL_FRAME.test(filename);
  });
}

/**
 * True for the EvalError Firefox reports when Google's gapi helper calls
 * new Function under GFC's script-src (GFC-WEB-1N). Firebase Auth loads gapi
 * for sign-in; real eval errors from GFC code keep their app frame and stay visible.
 */
function isCspUnsafeEvalNoise(value: SentryExceptionValue): boolean {
  return (
    value.type === 'EvalError' &&
    CSP_UNSAFE_EVAL_MESSAGE.test(value.value ?? '') &&
    hasOnlyNonApplicationCspEvalFrames(value)
  );
}

/** True when any exception value is SDK/browser noise safe to drop unconditionally. */
function isUnconditionalSdkNoise(values: SentryExceptionValue[], event: Sentry.Event): boolean {
  return values.some((value) =>
    isOpenLayersCanvasNoise(value) ||
    isNoStackAbortError(value) ||
    isDeletedDatabaseRejection(value, event) ||
    isCspUnsafeEvalNoise(value)
  );
}

/** True when an exception value matches known request-lifecycle browser noise. */
function isRequestLifecycleNoise(values: SentryExceptionValue[], message: string): boolean {
  return (
    values.length > 0 &&
    REQUEST_LIFECYCLE_MESSAGES.some((pattern) => pattern.test(message))
  );
}

/** True when a stack frame originates from the application rather than a bundled SDK. */
function isApplicationStackFrame(frame: { filename?: string }): boolean {
  const filename = frame.filename ?? '';
  if (!filename) {
    return true;
  }
  return (
    !/node_modules\//.test(filename) &&
    !/@firebase\//.test(filename) &&
    !/^firebase\//.test(filename)
  );
}

/** True when any exception value carries an application stack frame. */
function hasApplicationStackFrame(values: SentryExceptionValue[]): boolean {
  return values.some((value) =>
    (value.stacktrace?.frames ?? []).some(isApplicationStackFrame)
  );
}

/**
 * True for the stand-in frame the SDK's onerror handler adds when the browser
 * reports no stack: the page URL at line 0 with no function name. A script
 * filename is kept even without a position, since it still says where to look.
 */
function isPlaceholderFrame(frame: { filename?: string; function?: string; lineno?: number }): boolean {
  return (
    !frame.lineno &&
    (!frame.function || frame.function === '?') &&
    !SCRIPT_FILENAME.test(frame.filename ?? '')
  );
}

/** True when an application frame points at real code rather than the SDK stand-in. */
function hasLocatedApplicationStackFrame(values: SentryExceptionValue[]): boolean {
  return values.some((value) =>
    (value.stacktrace?.frames ?? []).some(
      (frame) => !isPlaceholderFrame(frame) && isApplicationStackFrame(frame)
    )
  );
}

/** True when breadcrumbs contain more than Redux's initial store action. */
function hasActionableBreadcrumbs(event: Sentry.Event): boolean {
  return (event.breadcrumbs ?? []).some((breadcrumb) => {
    if (breadcrumb.category !== 'redux.action') {
      return true;
    }

    const actionType = typeof breadcrumb.data?.type === 'string'
      ? breadcrumb.data.type
      : breadcrumb.message ?? '';
    return !/^@@redux\/INIT/i.test(actionType);
  });
}

/** True when the event is known browser noise that is safe to drop. */
function isKnownBrowserNoise(event: Sentry.Event): boolean {
  const values = event.exception?.values ?? [];
  const message = values[0]?.value ?? event.message ?? '';
  const normalizedMessage = message.replace(/\s+/g, ' ').trim();

  if (isUnconditionalSdkNoise(values, event)) {
    return true;
  }

  // Request-lifecycle noise (network failures, aborts, failed fetches) is safe to
  // drop unless the exception carries an application stack frame. Breadcrumbs from
  // ordinary user activity do not make a transport failure actionable (GFC-WEB-Q).
  if (isRequestLifecycleNoise(values, normalizedMessage)) {
    return !hasApplicationStackFrame(values);
  }

  // The opaque global error is only noise when it has neither an application stack
  // frame nor breadcrumbs that could explain what was happening. Redux's initial
  // store action is not useful context for an otherwise stackless browser error.
  if (values.some(isOpaqueGlobalError)) {
    return !(hasLocatedApplicationStackFrame(values) || hasActionableBreadcrumbs(event));
  }

  if (isKeylessUnhandledRejectionNoise(event)) {
    return true;
  }

  return false;
}

/** Returns whether an externally captured event is explicitly marked as an expected outage. */
function isExpectedMonitorReferenceOutage(event: Sentry.Event): boolean {
  return event.tags?.[EXPECTED_MONITOR_REFERENCE_OUTAGE_TAG] === 'true';
}

/** True when the event's exception is a hashed chunk or asset load failure. */
function isChunkLoadEvent(event: Sentry.Event): boolean {
  const values = event.exception?.values ?? [];
  if (values.length === 0) {
    return isChunkLoadError(event.message);
  }
  return values.some(
    (value) => isChunkLoadError(value.value) || isChunkLoadError(value.type)
  );
}

/**
 * Checks whether the app's own server answers a same-origin version request.
 * Offline browsers skip the request; other failures only mean no response
 * arrived before the short timeout, which is the unreachable signal.
 */
async function isAppServerReachable(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }

  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      fetch(SERVER_REACHABILITY_PROBE_URL, {
        cache: 'no-store',
        signal: controller.signal,
      }),
      new Promise<never>((_resolve, reject) => {
        timeoutId = setTimeout(() => {
          controller.abort();
          reject(new Error('Server reachability probe timed out'));
        }, SERVER_REACHABILITY_PROBE_TIMEOUT_MS);
      }),
    ]);
    return true;
  } catch {
    return false;
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}

/** Drops chunk load errors only while the app server is unreachable; keeps scrubbed failures otherwise. */
async function filterChunkLoadEvent(event: Sentry.ErrorEvent): Promise<Sentry.ErrorEvent | null> {
  if (!(await isAppServerReachable())) return null;
  return scrubSensitiveEvent(event);
}

/** Keeps expected-outage breadcrumb diagnostics useful without recording arbitrary error messages. */
function getSafeMonitorReferenceError(error: unknown): Record<string, boolean | string> {
  if (!(error instanceof Error)) {
    return { type: typeof error };
  }

  const safeError: Record<string, boolean | string> = { name: error.name };
  if (error.name === 'MonitorReferenceError' && 'retryable' in error) {
    safeError.retryable = Boolean(error.retryable);
  }
  return safeError;
}

/** Drops known no-stack browser noise while preserving actionable stacked errors. */
export function beforeSend(
  event: Sentry.ErrorEvent,
  _hint: Sentry.EventHint,
): Sentry.ErrorEvent | null | Promise<Sentry.ErrorEvent | null> {
  if (isKnownBrowserNoise(event)) return null;
  if (isExpectedMonitorReferenceOutage(event)) return null;
  if (isChunkLoadEvent(event)) return filterChunkLoadEvent(event);
  return scrubSensitiveEvent(event);
}

export const beforeSendTransaction = (
  event: Parameters<NonNullable<Sentry.BrowserOptions['beforeSendTransaction']>>[0],
): typeof event =>
  scrubTransactionEvent(event);

export const beforeSendSpan = (
  span: Parameters<NonNullable<Sentry.BrowserOptions['beforeSendSpan']>>[0],
): typeof span =>
  sanitizeStreamedSpan(span);

export { sanitizeBreadcrumb } from './instrument-privacy';

/** Records expected Monitor upstream failures without creating a dropped error event. */
export function captureExpectedMonitorReferenceFailure(
  sourceId: 'spc-mesoscale-discussion',
  error: unknown,
): void {
  if (!isSentryEnabled()) {
    return;
  }

  Sentry.addBreadcrumb({
    category: 'monitor.reference',
    level: 'warning',
    message: `Expected upstream failure for ${sourceId}`,
    data: {
      sourceId,
      expectedUpstreamFailure: true,
      error: getSafeMonitorReferenceError(error),
    },
  });
}

/** Initializes Sentry when a DSN is present. No-op in local dev without a DSN. */
export function initSentry(): void {
  if (!isSentryEnabled()) {
    return;
  }

  Sentry.init({
    dsn: getSentryDsn(),
    tunnel: '/api/sentry-tunnel',
    environment: getEnvironment(),
    release: getRelease(),
    // Same value as the usage events' platform marker, so errors filter desktop vs web.
    initialScope: { tags: { client_platform: getClientPlatform() } },
    // Privacy-safe baseline (Sentry v11): replaces the removed `sendDefaultPii: false`.
    // Explicit opt-outs preserve the v10 restrictive behavior instead of inheriting
    // v11's more permissive dataCollection defaults. Note: `enableLogs` was removed
    // in v11 — logs are sent when `Sentry.logger.*` is used.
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
    beforeSend,
    beforeSendTransaction,
    beforeSendSpan,
    beforeBreadcrumb: sanitizeBreadcrumb,
    integrations: [
      Sentry.reactRouterV7BrowserTracingIntegration({
        useEffect: React.useEffect,
        useLocation,
        useNavigationType,
        createRoutesFromChildren,
        matchRoutes,
      }),
    ],
    tracesSampleRate: 0.1,
    tracePropagationTargets: [
      'localhost',
      /^https:\/\/gfc\.weatherboysuper\.com/,
      /^https:\/\/beta-gfc\.weatherboysuper\.com/,
      /^https:\/\/beta\.gfcweather\.com/,
      /^\/api/,
    ],
  });
}

initSentry();

export { Sentry };
