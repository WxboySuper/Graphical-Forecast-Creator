/**
 * Autosave conflict notice. Shown only while another tab has changed this
 * workspace's saved forecast and this tab's autosave is paused. It stays until
 * the user chooses which version to keep, and reports the choice to telemetry.
 */
import React, { useEffect, useSyncExternalStore } from 'react';
import { useDispatch } from 'react-redux';
import type { ForecastWorkspaceId } from '../../config/forecastWorkspaces';
import { getAutoSaveStorageKey, keepThisTabAutoSave } from '../../hooks/useAutoSave';
import { getAutoSaveConflictStatus, subscribeAutoSaveConflicts } from '../../hooks/autoSaveVersionGuard';
import { trackEvent } from '../../lib/telemetry/events';
import { reloadAutoSaveFromOtherTab, type ShortcutDispatch } from '../../pages/forecastPageController';
import type { AddToastFn } from '../Layout';
import { Button } from '../ui/button';

export interface AutoSaveConflictNoticeProps {
  userId?: string | null;
  workspaceId: ForecastWorkspaceId;
  addToast: AddToastFn;
  /** Called after loading the other tab's version replaces the editor, so open discussion fields reset. */
  onDiscussionReplaced?: () => void;
  /** Called after loading the other tab's version, so this tab's cloud selection cannot take the loaded version. */
  onCloudSelectionCleared?: () => void;
}

/** Renders the persistent cross-tab conflict notice for the mounted workspace. */
export const AutoSaveConflictNotice: React.FC<AutoSaveConflictNoticeProps> = ({
  userId,
  workspaceId,
  addToast,
  onDiscussionReplaced,
  onCloudSelectionCleared,
}) => {
  const storageKey = getAutoSaveStorageKey(userId, workspaceId);
  const status = useSyncExternalStore(
    subscribeAutoSaveConflicts,
    () => getAutoSaveConflictStatus(storageKey),
  );
  const conflicted = status !== 'none';
  const dispatch: ShortcutDispatch = useDispatch();

  useEffect(() => {
    if (conflicted) trackEvent('autosave_conflict_shown', workspaceId);
  }, [conflicted, workspaceId]);

  if (!conflicted) return null;

  // Another tab removed the saved forecast (for example by starting a fresh one), so there is no version to load.
  const otherTabCleared = status === 'cleared';

  const handleLoadOther = () => {
    if (reloadAutoSaveFromOtherTab({ dispatch, addToast, userId, workspaceId })) {
      onDiscussionReplaced?.();
      onCloudSelectionCleared?.();
      trackEvent('autosave_conflict_resolved', `${workspaceId}:load_other`);
    }
  };

  const handleKeepThis = () => {
    if (!keepThisTabAutoSave(userId, workspaceId)) {
      addToast("This tab's version could not be saved. Free up browser storage, then try again.", 'error');
      return;
    }
    trackEvent('autosave_conflict_resolved', `${workspaceId}:keep_this`);
    addToast("Kept this tab's version. It is now the saved forecast.", 'success');
  };

  return (
    <div
      role="alert"
      data-testid="autosave-conflict-notice"
      className="flex flex-col gap-3 border-b border-amber-500/50 bg-amber-500/15 px-4 py-3 text-sm text-foreground sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex min-w-0 flex-col gap-1">
        <p className="font-semibold">
          {otherTabCleared ? 'Another tab cleared this forecast' : 'Another tab changed this forecast'}
        </p>
        <p className="text-muted-foreground">
          Autosave is paused in this tab so neither version is overwritten without a choice.
          {otherTabCleared
            ? " Keeping this tab's version saves it again in place of the cleared forecast."
            : " Loading the other tab's version replaces this tab's unsaved edits. Keeping this tab's version replaces the other tab's saved work."}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {otherTabCleared ? null : (
          <Button type="button" variant="outline" size="sm" className="min-h-11 sm:min-h-9" onClick={handleLoadOther}>
            Load other tab&apos;s version
          </Button>
        )}
        <Button type="button" size="sm" className="min-h-11 sm:min-h-9" onClick={handleKeepThis}>
          Keep this tab&apos;s version
        </Button>
      </div>
    </div>
  );
};

export default AutoSaveConflictNotice;
