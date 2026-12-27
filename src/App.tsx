/**
 * Application shell: this module composes providers, global lifecycle hooks,
 * route definitions, lazy page boundaries, and top-level error handling. It
 * owns application composition but delegates state, feature exposure, auth,
 * and page behavior to their dedicated modules.
 */
import DesktopSignInPage from './components/Beta/DesktopSignInPage';
import DesktopSignInCompletePage from './components/Beta/DesktopSignInCompletePage';
import { useEffect, useState, useCallback, Suspense } from 'react';
import { Provider, useDispatch, useSelector } from 'react-redux';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router';
import { store, type RootState } from './store';
import { setActiveOutlookType, setEmergencyMode, setForecastWorkspace } from './store/forecastSlice';
import useAutoCategorical from './hooks/useAutoCategorical';
import './App.css';

import {
  getFirstExposedOutlookType,
  shouldActivateEmergencyMode,
} from './config/productExposureSelectors';

import { useAutoSave } from './hooks/useAutoSave';
import { useFirestoreSleepRecovery } from './hooks/useFirestoreSleepRecovery';
import { setupCycleHistoryListener, useCycleHistoryPersistence } from './utils/cycleHistoryPersistence';
import { WorkflowAwarenessProvider } from './hooks/useWorkflowAwarenessSync';
import { AuthProvider, useAuth } from './auth/AuthProvider';
import { PremiumTrialReminder } from './billing/PremiumTrialReminder';
import { EntitlementProvider } from './billing/EntitlementProvider';
import { RouteFallback } from './components/ui/RouteFallback';

// New UI components
import { AppLayout } from './components/Layout';
import HomePage from './pages/HomePage';
import AccountPage from './pages/AccountPage';
import { TelemetryRouteTracker } from './components/TelemetryRouteTracker';
import { TelemetryConsentPrompt } from './components/Telemetry/TelemetryDialogs';
import ToSModal, { hasAcceptedToS } from './components/ToS/ToSModal';
import PrivacyPolicyModal, { hasAcceptedPrivacyPolicy } from './components/PrivacyPolicy/PrivacyPolicyModal';
import { pingDailyActive, pingVisit, recordDesktopLaunch } from './lib/telemetry';
import { buildFeatureGatedRoutes } from './routing/buildFeatureGatedRoutes';
import { lazyWithReload } from './routing/lazyWithReload';
import { ExternalRedirect } from './routing/ExternalRedirect';
import { MARKETING_PRICING_URL, MARKETING_UPDATES_URL } from './config/marketingLinks';
import {
  getDefaultForecastWorkspacePath,
  getForecastWorkspacePath,
  getExposedForecastWorkspaceRoutes,
  getUnavailableForecastWorkspaceRoutes,
  resolveRouteForecastWorkspaceContext,
  type ForecastWorkspaceId,
} from './routing/forecastWorkspaceRoutes';
import { UnavailableForecastWorkspacePage } from './pages/UnavailableForecastWorkspacePage';
import { isDesktopApp } from './desktop/desktopBridge';
import { DesktopDragStrip } from './desktop/DesktopDragStrip';

// Heavy feature routes are lazy-loaded so the application shell stays small and
// independent of the map/editor and secondary workflow chunks. Each route reloads
// once on a stale-asset chunk failure (GFC-WEB-16) to pick up fresh hashes.
const ForecastPage = lazyWithReload('forecast', () =>
  import('./pages/ForecastPage').then((module) => ({ default: module.ForecastPage }))
);
const MesoscalePage = lazyWithReload('mesoscale', () =>
  import('./pages/MesoscalePage').then((module) => ({ default: module.MesoscalePage }))
);
const WinterPage = lazyWithReload('winter', () =>
  import('./pages/WinterPage').then((module) => ({ default: module.WinterPage }))
);

/** Renders the page for an exposed forecast workspace route. */
const ForecastWorkspaceRoutePage: React.FC<{ workspaceId: ForecastWorkspaceId }> = ({ workspaceId }) => {
  if (workspaceId === 'mesoscale') return <MesoscalePage />;
  if (workspaceId === 'winter') return <WinterPage />;
  return <ForecastPage workspaceId={workspaceId} />;
};
const VerificationPage = lazyWithReload('verification', () =>
  import('./pages/VerificationPage').then((module) => ({ default: module.VerificationPage }))
);
const MonitorPage = lazyWithReload('monitor', () =>
  import('./pages/MonitorPage').then((module) => ({ default: module.MonitorPage }))
);
const CloudLibraryPage = lazyWithReload('cloud', () => import('./pages/CloudLibraryPage'));
const AdminPage = lazyWithReload('admin', () =>
  import('./pages/AdminPage').then((module) => ({ default: module.AdminPage }))
);

/** Redirects the legacy Forecast entry point without dropping deep-link options. */
export const ForecastLegacyRedirect = () => {
  const location = useLocation();
  const existingState = location.state && typeof location.state === 'object' && !Array.isArray(location.state)
    ? location.state as Record<string, unknown>
    : {};
  return (
    <Navigate
      to={{ pathname: getDefaultForecastWorkspacePath(), search: location.search, hash: location.hash }}
      state={{ ...existingState, legacyForecastRedirect: true }}
      replace
    />
  );
};

/**
 * Sends legacy Discussion links into the matching workspace with their query and
 * hash intact. The legacy Discussion page had a single URL, so any extra path
 * after `/discussion` carries no meaning and is intentionally dropped.
 */
export const DiscussionLegacyRedirect = () => {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  params.delete('workspace');
  params.set('surface', 'discussion');
  const hintedWorkspace = resolveRouteForecastWorkspaceContext(location.pathname, location.search);
  const pathname = hintedWorkspace ? getForecastWorkspacePath(hintedWorkspace.id) : '/forecast/severe';
  return <Navigate to={{ pathname, search: params.toString() ? `?${params.toString()}` : '', hash: location.hash }} replace />;
};

// App-level hooks component (runs shared hooks)
const AppHooks = () => {
  const dispatch = useDispatch();
  const location = useLocation();
  const { user } = useAuth();
  const userId = user?.uid;
  useEffect(() => {
    pingDailyActive(user);
  }, [user]);
  const activeWorkspaceId = useSelector((state: RootState) => state.forecast.workspaceId);
  // Forecast routes and exposed discussion or Monitor handoff links own workspace identity.
  const routeWorkspace = resolveRouteForecastWorkspaceContext(location.pathname, location.search);
  const routeWorkspaceId = routeWorkspace?.id;
  const workspaceId = routeWorkspaceId ?? activeWorkspaceId;

  // Use the auto categorical hook to generate categorical outlooks
  useAutoCategorical();

  // Enable account-scoped Auto-Save. Winter owns its save slot through its
  // own hook, so the shared severe-shaped save must never write there.
  useAutoSave(userId, workspaceId, workspaceId !== 'winter');

  // Keep Redux workspace ownership aligned with the canonical URL so local
  // history and future workspace-specific UI consume the same identity.
  // setForecastWorkspace resets stale forecastCycle/history/discussion drafts
  // when the route actually switches products; ForecastPage restores the
  // target workspace autosave or cloud payload on top of that blank slate.
  useEffect(() => {
    if (routeWorkspaceId && routeWorkspaceId !== activeWorkspaceId) {
      dispatch(setForecastWorkspace(routeWorkspaceId));
    }
  }, [activeWorkspaceId, dispatch, routeWorkspace, routeWorkspaceId]);

  // Pause Firestore while the tab sleeps (Safari IndexedDB recovery)
  useFirestoreSleepRecovery();

  // Hydrate the active account before starting its persistence listener. React runs
  // effect cleanups before new effects, so the previous listener is removed before
  // this clears Redux and the new listener only observes the hydrated scope.
  useCycleHistoryPersistence(userId);
  useEffect(() => {
    return setupCycleHistoryListener(store, userId);
  }, [userId]);

  // Derive emergency mode and the first exposed outlook from build-target exposure.
  useEffect(() => {
    dispatch(setEmergencyMode(shouldActivateEmergencyMode()));
    dispatch(setActiveOutlookType(getFirstExposedOutlookType()));
  }, [dispatch]);

  return null;
};

/** Composes the application providers without coupling them to route markup. */
const AppProviders: React.FC<React.PropsWithChildren> = ({ children }) => (
  <Provider store={store}>
    <AuthProvider>
      <EntitlementProvider>
        <WorkflowAwarenessProvider><PremiumTrialReminder />{children}</WorkflowAwarenessProvider>
      </EntitlementProvider>
    </AuthProvider>
  </Provider>
);

/** The desktop app opens straight into the forecast workspace. The browser keeps the home page. */
const HomeRoute: React.FC = () => (isDesktopApp() ? <Navigate to={getDefaultForecastWorkspacePath()} replace /> : <HomePage />);

/** Renders the full application route tree. */
const AppRoutes: React.FC = () => {
  return (
    <Routes>
      {/* The closed-beta gate is gone; keep old bookmarks and invite links working. */}
      <Route path="beta" element={<Navigate to="/" replace />} />
      <Route path="beta-access/*" element={<Navigate to="/" replace />} />
      {/* Desktop app browser sign-in: standalone pages outside the app shell. */}
      <Route path="desktop-sign-in" element={<DesktopSignInPage />} />
      <Route path="desktop-sign-in/complete" element={<DesktopSignInCompletePage />} />
      <Route element={<AppLayout />}>
        {/* Pricing and release notes now live on the marketing site. */}
        <Route path="updates" element={<ExternalRedirect to={MARKETING_UPDATES_URL} label="what's new" />} />
        <Route index element={<HomeRoute />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="pricing" element={<ExternalRedirect to={MARKETING_PRICING_URL} label="pricing" />} />
        <Route path="admin" element={<Suspense fallback={<RouteFallback />}><AdminPage /></Suspense>} />
        <Route path="cloud" element={<Suspense fallback={<RouteFallback />}><CloudLibraryPage /></Suspense>} />
        <Route path="forecast">
          <Route index element={<ForecastLegacyRedirect />} />
          {getExposedForecastWorkspaceRoutes().map((route) => (
            <Route
              key={route.id}
              path={route.routePath}
              element={<Suspense fallback={<RouteFallback />}><ForecastWorkspaceRoutePage workspaceId={route.id} /></Suspense>}
            />
          ))}
          {getUnavailableForecastWorkspaceRoutes().map((route) => (
            <Route
              key={`unavailable-${route.id}`}
              path={route.routePath}
              element={<UnavailableForecastWorkspacePage workspaceId={route.id} />}
            />
          ))}
        </Route>
        <Route path="discussion/*" element={<DiscussionLegacyRedirect />} />
        <Route path="verification" element={<Suspense fallback={<RouteFallback />}><VerificationPage /></Suspense>} />
        <Route path="monitor" element={<Suspense fallback={<RouteFallback />}><MonitorPage /></Suspense>} />
        {buildFeatureGatedRoutes()}
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};

/** Reads agreement acceptance, including the development-only beta bypass. */
const getAgreementState = (localBetaBypass: boolean) => ({
  tosAccepted: localBetaBypass || hasAcceptedToS(),
  privacyAccepted: localBetaBypass || hasAcceptedPrivacyPolicy(),
});

/** Starts providers and shared hooks after the required agreements are accepted. */
const AcceptedApplication: React.FC = () => (
  <AppProviders>
    <AppHooks />
    <TelemetryRouteTracker />
    <TelemetryConsentPrompt />
    <AppRoutes />
  </AppProviders>
);

/** Reads agreement state and initializes consented analytics. */
const useAgreementState = () => {
  const localBetaBypass = __GFC_DEV_MODE__ && new URLSearchParams(window.location.search).get('localBetaBypass') === 'true';
  const initial = getAgreementState(localBetaBypass);
  const [tosAccepted, setTosAccepted] = useState(initial.tosAccepted);
  const [privacyAccepted, setPrivacyAccepted] = useState(initial.privacyAccepted);
  useEffect(() => {
    const next = getAgreementState(localBetaBypass);
    setTosAccepted(next.tosAccepted);
    setPrivacyAccepted(next.privacyAccepted);
  }, [localBetaBypass]);
  return { tosAccepted, privacyAccepted, setTosAccepted, setPrivacyAccepted };
};

/** Handles the agreement flow before the main app is allowed to initialize. */
const AgreementGate: React.FC = () => {
  const { tosAccepted, privacyAccepted, setTosAccepted, setPrivacyAccepted } = useAgreementState();

  const handleAcceptToS = useCallback(() => {
    setTosAccepted(true);
  }, [setTosAccepted]);

  const handleAcceptPrivacyPolicy = useCallback(() => {
    setPrivacyAccepted(true);
  }, [setPrivacyAccepted]);

  // The desktop window has no title bar here, so the agreement screens need their own strip to drag by.
  const dragStrip = <DesktopDragStrip />;

  if (!tosAccepted) return <>{dragStrip}<ToSModal onAccept={handleAcceptToS} /></>;

  if (!privacyAccepted) {
    return <>{dragStrip}<PrivacyPolicyModal onAccept={handleAcceptPrivacyPolicy} /></>;
  }

  // Keep the routed product tree behind the agreement boundary. Previously the
  // modal was rendered beside AppRoutes, so pages, providers, and global hooks
  // were live in the DOM before the user accepted the policies.
  return <AcceptedApplication />;
};

// Main App with Router
/** Renders the routed application inside the shared providers. */
const AppContent: React.FC = () => (
  <BrowserRouter>
    <AgreementGate />
  </BrowserRouter>
);

/** Starts the consent-free visit counter before the agreement gate, and counts a desktop launch once per window. */
const VisitPing: React.FC = () => {
  useEffect(() => {
    pingVisit();
    recordDesktopLaunch();
  }, []);
  return null;
};

/** Renders the authenticated application shell and route tree. */
function App() {
  return <><VisitPing /><AppContent /></>;
}

export default App;
