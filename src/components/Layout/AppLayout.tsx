/**
 * Top-level application layout. It owns the shared navigation shell, outlet
 * context, responsive layout state, and global UI actions around page content.
 */
import React, { useState, useCallback, useEffect, useRef } from 'react';
import { Outlet, useNavigate } from 'react-router';
import { useSelector } from 'react-redux';
import { Navbar } from './Navbar';
import Documentation from '../Documentation/Documentation';
import { isEmptyToastMessage, normalizeToastType, ToastManager, type ToastData } from '../Toast/Toast';
import ToSModal from '../ToS/ToSModal';
import PrivacyPolicyModal from '../PrivacyPolicy/PrivacyPolicyModal';
import { AlertBanner } from '../AlertBanner';
import { RootState } from '../../store';
import { TelemetrySettingsDialog } from '../Telemetry/TelemetryDialogs';
import { v4 as uuidv4 } from 'uuid';
import { cn } from '../../lib/utils';
import { DESKTOP_NAVBAR_HEIGHT, NAVBAR_HEIGHT } from '../../lib/uiConstants';
import { keyboardShortcutKey } from '../../utils/keyboardShortcutKey';
import { getNavigationKeyboardShortcuts } from '../../config/featureNavigation';
import { getDefaultForecastWorkspacePath } from '../../routing/forecastWorkspaceRoutes';
import { isDesktopApp, requestDesktopImport, type DesktopCommand } from '../../desktop/desktopBridge';
import { useDesktopCommands, useDesktopFileDrop, useDesktopTitleBarTheme } from '../../desktop/useDesktopShell';
import { isFeedbackEnabled } from '../../config/feedback';
import FeedbackDialog from '../Feedback/FeedbackDialog';
import { FeedbackProvider } from '../Feedback/FeedbackContext';
import { BetaFeedbackBanner, BetaFeedbackButton } from '../Feedback/BetaFeedbackChrome';
import PremiumUpgradeSurveyPrompt from '../PremiumUpgradeSurvey/PremiumUpgradeSurveyPrompt';
import { usePremiumSurveyBlocked } from '../PremiumUpgradeSurvey/usePremiumSurveyBlocked';
import { useRouteOrientation } from './useRouteOrientation';
import { useModalFocusTrap } from '../../hooks/useModalFocusTrap';

/** Maximum number of toasts kept in the queue; older entries are dropped first. */
const MAX_TOASTS = 4;

/** @deprecated Import ToastData from the Toast component instead. */
export type ToastItem = ToastData;

export type AddToastFn = (message: ToastData['message'], type?: ToastData['type']) => void;

interface AppLayoutContextValue {
  addToast: AddToastFn;
}

// Context for the app layout, providing a way for child components to add toast notifications without needing to pass down the addToast function through props. This allows for a more flexible and decoupled design, where any component within the AppLayout can trigger toast messages by using the useAppLayout hook to access the addToast function from the context.
export const AppLayoutContext = React.createContext<AppLayoutContextValue | null>(null);

// Custom hook to access the AppLayout context, which provides the addToast function for showing toast notifications. This hook ensures that it is used within the AppLayout component and throws an error if it is used outside of the context provider.
export const useAppLayout = () => {
  const context = React.useContext(AppLayoutContext);
  if (!context) {
    throw new Error('useAppLayout must be used within AppLayout');
  }
  return context;
};

interface DocumentationPanelProps {
  show: boolean;
  onClose: () => void;
  /** Top offset under the navbar. Only the desktop shell overrides the default. */
  top?: string;
}

interface ViewOnlyViewerProps {
  show: boolean;
  onClose: () => void;
  onAccept: () => void;
}

// Small presentational subcomponent that encapsulates the documentation side-panel. It lives at module scope so React keeps the same component type across AppLayout renders; declaring it inside the layout would remount the drawer (and reset its open tab) on every toast or theme change.
const DocumentationPanel: React.FC<DocumentationPanelProps> = ({ show, onClose, top }) => {
  // Escape is handled by the layout key handler, so the trap only owns Tab, focus, and background isolation.
  const { setModalRef } = useModalFocusTrap({ active: show });
  if (!show) return null;

  const offset = top ?? NAVBAR_HEIGHT;
  return (
    <>
      <div
        className="fixed inset-0 z-[900] bg-black/25"
        style={{ top: offset }}
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className={cn('fixed right-0 bottom-0 z-[901] w-[440px] max-w-[92vw] bg-background border-l border-border shadow-2xl overflow-y-auto', !top && 'top-16')}
        style={top ? { top } : undefined}
        ref={setModalRef}
        role="dialog"
        aria-label="Documentation"
        aria-modal="true"
      >
        <Documentation onClose={onClose} />
      </div>
    </>
  );
};

/** Terms viewer wrapper to keep AppLayout lean. */
const TermsViewer: React.FC<ViewOnlyViewerProps> = ({ show, onClose, onAccept }) => {
  if (!show) return null;
  return <ToSModal viewOnly onClose={onClose} onAccept={onAccept} />;
};

/** Keeps the view-only privacy policy modal wiring out of the main layout JSX. */
const PrivacyViewer: React.FC<ViewOnlyViewerProps> = ({ show, onClose, onAccept }) => {
  if (!show) return null;
  return <PrivacyPolicyModal viewOnly onClose={onClose} onAccept={onAccept} />;
};

/** Handles Escape and the configured navigation shortcuts. */
const handleLayoutKeyDown = (
  event: KeyboardEvent,
  showDocumentation: boolean,
  closeDocumentation: () => void,
  navigate: ReturnType<typeof useNavigate>,
) => {
  if (event.key === 'Escape' && showDocumentation) {
    closeDocumentation();
    return;
  }
  if (!event.ctrlKey && !event.metaKey) return;
  const key = keyboardShortcutKey(event);
  if (!key) return;
  const action = getNavigationKeyboardShortcuts(navigate)[key];
  if (action) {
    event.preventDefault();
    action();
  }
};

// Main layout component for the app, which includes the navbar, documentation panel, main content area (where different pages are rendered based on routing), and a toast manager for showing notifications. It also manages the state for showing/hiding the documentation panel and the ToS viewer modal, and it applies dark mode styling based on the Redux state. The component uses React Router's Outlet to render child routes and provides the addToast function through context for use in child components.
export const AppLayout: React.FC = () => {
  const [showDocumentation, setShowDocumentation] = useState(false);
  const [showTermsViewer, setShowTermsViewer] = useState(false);
  const [showPrivacyViewer, setShowPrivacyViewer] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [showUsageData, setShowUsageData] = useState(false);
  const [toasts, setToasts] = useState<ToastData[]>([]);
  const darkMode = useSelector((state: RootState) => state.theme.darkMode);
  const navigate = useNavigate();
  const desktop = isDesktopApp();
  const mainRef = useRef<HTMLElement>(null);
  useRouteOrientation(mainRef);
  const surveyBlocked = usePremiumSurveyBlocked({
    showFeedback,
    showDocumentation,
    showTermsViewer,
    showPrivacyViewer,
    showUsageData,
  });

  const skipToMainContent = useCallback((event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    mainRef.current?.focus();
  }, []);

  // Toast management
  const addToast = useCallback<AddToastFn>((message, type = 'info') => {
    if (isEmptyToastMessage(message)) return;
    const id = uuidv4();
    setToasts(prev => [...prev.slice(-(MAX_TOASTS - 1)), { id, message, type: normalizeToastType(type) }]);
  }, []);

  // Handler to remove a toast by ID, which is passed to the ToastManager component to allow it to dismiss individual toast notifications when they expire or when the user manually dismisses them.
  const removeToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(toast => toast.id !== id));
  }, []);

  // Handler to toggle the visibility of the documentation panel, which is triggered by a button in the navbar. It updates the showDocumentation state to show or hide the documentation side-panel when the button is clicked.
  const toggleDocumentation = useCallback(() => {
    setShowDocumentation(prev => !prev);
  }, []);

  const openFeedback = useCallback(() => {
    if (isFeedbackEnabled()) setShowFeedback(true);
  }, []);

  // Handlers for ToS modal
  const handleViewTerms = useCallback(() => {
    setShowTermsViewer(true);
  }, []);

  const handleViewPrivacyPolicy = useCallback(() => {
    setShowPrivacyViewer(true);
  }, []);

  // Note: The ToS modal in "view-only" mode does not have an accept button, so we don't need a handler for acceptance. The user can only close the modal after viewing the terms.
  const handleCloseDocumentation = useCallback(() => {
    setShowDocumentation(false);
  }, []);

  // Handler to close the ToS viewer modal
  const handleCloseTermsViewer = useCallback(() => {
    setShowTermsViewer(false);
  }, []);

  const handleClosePrivacyViewer = useCallback(() => {
    setShowPrivacyViewer(false);
  }, []);

  // Example of a file load handler that could be passed down to child components (like the forecast editor)
  const handleViewOnlyToSAccept = useCallback(() => {
    // View-only modal does not need accept behavior.
  }, []);

  const handleViewOnlyPrivacyAccept = useCallback(() => {
    // View-only modal does not need accept behavior.
  }, []);

  // Desktop: Ctrl+O and dropped files open the forecast import dialog. Other pages move to a forecast workspace first.
  const openForecastImport = useCallback((file: File | null) => {
    if (!requestDesktopImport(file)) navigate(getDefaultForecastWorkspacePath());
  }, [navigate]);

  // Desktop: native menu commands run the same actions as the browser controls they mirror.
  const runDesktopCommand = useCallback((command: DesktopCommand) => {
    switch (command) {
      case 'import':
        openForecastImport(null);
        return;
      case 'documentation':
        toggleDocumentation();
        return;
      case 'feedback':
        openFeedback();
        return;
      case 'terms':
        handleViewTerms();
        return;
      case 'privacy':
        handleViewPrivacyPolicy();
        return;
      case 'usage-data':
        setShowUsageData(true);
        return;
    }
  }, [handleViewPrivacyPolicy, handleViewTerms, openFeedback, openForecastImport, toggleDocumentation]);

  const handleDroppedFile = useCallback((file: File) => {
    if (!file.name.toLowerCase().endsWith('.json')) {
      addToast('Only forecast .json files can be dropped here.', 'error');
      return;
    }
    openForecastImport(file);
  }, [addToast, openForecastImport]);

  useDesktopCommands(runDesktopCommand);
  useDesktopTitleBarTheme(darkMode);
  useDesktopFileDrop(handleDroppedFile);

  // Apply dark mode class to document
  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark-mode');
    } else {
      document.documentElement.classList.remove('dark-mode');
    }
  }, [darkMode]);

  // Expose the navbar height to CSS so layouts using var(--app-header-height) stay in sync
  useEffect(() => {
    // The beta banner publishes its height in --beta-banner-height (0px when hidden) so workspaces keep fitting the viewport.
    const navbarHeight = desktop ? DESKTOP_NAVBAR_HEIGHT : NAVBAR_HEIGHT;
    document.documentElement.style.setProperty('--app-header-height', `calc(${navbarHeight} + var(--beta-banner-height, 0px) + var(--alert-banner-height, 0px))`);
  }, [desktop]);

  // Keyboard shortcuts for navigation
  useEffect(() => {
    /** Routes keyboard shortcuts and closes the documentation drawer on Escape. */
    const handleKeyDown = (event: KeyboardEvent) =>
      handleLayoutKeyDown(event, showDocumentation, handleCloseDocumentation, navigate);

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleCloseDocumentation, navigate, showDocumentation]);

  // Small presentational subcomponents live at module scope above so re-rendering AppLayout does not remount the docs drawer.

  return (
    <AppLayoutContext.Provider value={{ addToast }}>
      <FeedbackProvider openFeedback={openFeedback}>
      <div className={cn('flex min-h-screen flex-col bg-background text-foreground', darkMode && 'dark-mode')}>
        <a
          href="#main-content"
          onClick={skipToMainContent}
          className="skip-link"
        >
          Skip to main content
        </a>
        <Navbar 
          onToggleDocumentation={toggleDocumentation}
          showDocumentation={showDocumentation}
          onViewTerms={handleViewTerms}
          onViewPrivacyPolicy={handleViewPrivacyPolicy}
        />

        <BetaFeedbackBanner />
        <AlertBanner />
        
        {/* Documentation side-panel (right-side drawer) */}
        <DocumentationPanel show={showDocumentation} onClose={handleCloseDocumentation} top={desktop ? DESKTOP_NAVBAR_HEIGHT : undefined} />

        {/* Main content area - below navbar */}
        <main id="main-content" ref={mainRef} tabIndex={-1} className="main-content flex-1 min-h-0">
          {/* Page content via router outlet */}
          <Outlet context={{ addToast }} />
        </main>
        
        <ToastManager toasts={toasts} onDismiss={removeToast} />
        <BetaFeedbackButton />
        {isFeedbackEnabled() ? <FeedbackDialog open={showFeedback} onOpenChange={setShowFeedback} /> : null}
        <PremiumUpgradeSurveyPrompt blocked={surveyBlocked} />
        {desktop ? <TelemetrySettingsDialog open={showUsageData} onOpenChange={setShowUsageData} /> : null}

        <TermsViewer show={showTermsViewer} onClose={handleCloseTermsViewer} onAccept={handleViewOnlyToSAccept} />
        <PrivacyViewer show={showPrivacyViewer} onClose={handleClosePrivacyViewer} onAccept={handleViewOnlyPrivacyAccept} />
      </div>
      </FeedbackProvider>
    </AppLayoutContext.Provider>
  );
};

export default AppLayout;
