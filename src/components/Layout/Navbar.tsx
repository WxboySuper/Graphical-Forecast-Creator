/**
 * GFC navigation bar component.
 *
 * This component renders the primary application navigation and account actions. Route authorization and data loading come from the supplied hooks and context.
 */
import React from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { toggleDarkMode } from '../../store/themeSlice';
import { RootState } from '../../store';
import { TooltipProvider } from '../ui/tooltip';
import { cn } from '../../lib/utils';
import { isDesktopApp } from '../../desktop/desktopBridge';
import { BrandSection, MainTabs, RightActions } from './NavbarSections';
import './Navbar.css';

interface NavbarProps {
  onToggleDocumentation?: () => void;
  showDocumentation?: boolean;
  onViewTerms?: () => void;
  onViewPrivacyPolicy?: () => void;
}

// The Navbar component provides a consistent navigation interface across the application.
export const Navbar: React.FC<NavbarProps> = ({
  onToggleDocumentation,
  showDocumentation,
  onViewTerms,
  onViewPrivacyPolicy,
}) => {
  const dispatch = useDispatch();
  const darkMode = useSelector((state: RootState) => state.theme.darkMode);
  // On desktop the navbar is also the window's title bar, so it gets drag-region styling.
  const desktop = isDesktopApp();

  /** Dispatches the toggleDarkMode action to switch between light and dark themes. */
  const handleToggleDarkMode = () => {
    dispatch(toggleDarkMode());
  };

  return (
    <TooltipProvider>
      <header className={cn('app-navbar sticky top-0 z-panel', desktop && 'app-navbar--desktop')}>
        <div className="app-navbar__shine" />
        <nav className="app-navbar__inner" aria-label="Main navigation">
          <div className="app-navbar__left">
            <BrandSection />
          </div>

          <div className="app-navbar__center">
            <MainTabs />
          </div>

          <div className="app-navbar__right">
            <RightActions
              darkMode={darkMode}
              showDocumentation={showDocumentation}
              onViewTerms={onViewTerms}
              onViewPrivacyPolicy={onViewPrivacyPolicy}
              onToggleDocumentation={onToggleDocumentation}
              onToggleDarkMode={handleToggleDarkMode}
            />
          </div>
        </nav>
      </header>
    </TooltipProvider>
  );
};

export default Navbar;
