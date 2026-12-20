/**
 * Signed-in account settings hook.
 *
 * This hook loads and updates the authenticated user's account settings while exposing UI state. Authentication and backend transport are delegated to their service hooks.
 */
import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthProvider";
import { useWorkflowAwareness } from "../hooks/useWorkflowAwarenessSync";

/** Owns signed-in account settings state and the actions used by the account page. */
// @codescene(disable:"Complex Method")
export const useSignedInAccountSettings = () => {
  const { user, signOutUser, settingsSyncStatus, syncedSettings, updateSyncedSettings, migrationWarning } = useAuth();
  const [defaultForecasterName, setDefaultForecasterName] = useState(
    () => syncedSettings?.defaultForecasterName ?? user?.displayName ?? "",
  );
  const [forecastUiMessage, setForecastUiMessage] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [savingDefaults, setSavingDefaults] = useState(false);
  const { enabled: awarenessEnabled, setEnabled: setAwarenessEnabled } = useWorkflowAwareness();

  useEffect(() => {
    setDefaultForecasterName(syncedSettings?.defaultForecasterName ?? user?.displayName ?? "");
  }, [syncedSettings?.defaultForecasterName, user?.displayName]);

  /** Saves the discussion default byline into the synced user settings document. */
  const handleSaveDefaults = async () => {
    setSavingDefaults(true);
    setSaveMessage(null);
    try {
      await updateSyncedSettings({ defaultForecasterName: defaultForecasterName.trim() });
      setSaveMessage("Saved to your account.");
    } catch (error) {
      setSaveMessage(error instanceof Error ? error.message : "Unable to save right now.");
    } finally {
      setSavingDefaults(false);
    }
  };

  /** Wraps the async save action for a button click without leaking promise handling into JSX. */
  const handleSaveDefaultsClick = () => {
    handleSaveDefaults().catch(() => {
      // Save feedback is already surfaced by handleSaveDefaults.
    });
  };

  /** Wraps sign-out for button usage while shared auth state handles any failure messaging. */
  const handleSignOutClick = () => {
    signOutUser().catch(() => {
      // Auth failures surface through shared auth state.
    });
  };

  /** Clears any forecast UI message when opening forecast. */
  const handleOpenForecastClick = () => setForecastUiMessage(null);

  return {
    user,
    settingsSyncStatus,
    defaultForecasterName,
    setDefaultForecasterName,
    forecastUiMessage,
    awarenessEnabled,
    setAwarenessEnabled,
    savingDefaults,
    saveMessage,
    handleSaveDefaultsClick,
    handleOpenForecastClick,
    handleSignOutClick,
    migrationWarning: migrationWarning ?? null,
  };
};
