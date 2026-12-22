/**
 * Winter cloud save and open for both Winter layouts.
 *
 * Save and open go through the shared cloud-cycle service (`useCloudCycles`).
 * Winter makes no storage calls of its own. Save is premium-only; the server and
 * Firestore rules enforce the same rule. Opening a cloud copy consumes the handoff
 * the Cloud Library stages under the Winter workspace's session slot.
 *
 * The open copy is also recorded in the session, so a layout switch or reload
 * (which remounts this hook) keeps saving into it instead of filing a new cycle.
 */
import { useCallback, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { useEntitlement } from '../../../billing/EntitlementProvider';
import { isPremiumLapsed } from '../../../billing/premiumLapse';
import { useCloudCycles } from '../../../hooks/useCloudCycles';
import type { CloudCycleMetadata, CloudCycleContext } from '../../../types/cloudCycles';
import { trackEvent } from '../../../lib/telemetry';
import type { SavedCycleStats } from '../../../store/forecastSlice';
import { selectWinterForecast } from '../../../store/winterSlice';
import type { WinterForecast } from '../../../types/winter';
import {
  CLOUD_CYCLE_META_KEY,
  CLOUD_CYCLE_PAYLOAD_KEY,
  clearOpenCloudCopy,
  getCloudSessionStorageKey,
  readOpenCloudCopy,
  removeCloudSessionStorageValue,
  writeOpenCloudCopy,
} from '../../../utils/cloudSessionStorage';
import { deserializeWinterWorkspace, serializeWinterWorkspace } from '../../../utils/forecastWorkspacePersistenceAdapter';
import type { WinterCloudState, WinterNotify } from './winterTypes';
import { toastName } from './winterToastText';

const pad = (value: number): string => String(value).padStart(2, '0');

/** Local calendar date that files a Winter cloud copy. */
export const getWinterCycleDate = (now: Date = new Date()): string =>
  `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

/** Maps a Winter forecast onto the counts the Cloud Library shows for each save. */
export const getWinterCloudStats = (forecast: WinterForecast): SavedCycleStats => ({
  forecastDays: forecast.windows.length,
  totalOutlooks: forecast.layers.length,
  totalFeatures: forecast.areas.length,
});

/** Cloud label for a Winter forecast: its title, or a fallback when it has none. */
export const getWinterCloudLabel = (forecast: WinterForecast): string =>
  forecast.title.trim() || 'Untitled winter forecast';

const readSessionValue = (key: string): string | null => {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
};

/** Takes the staged Winter handoff for this account, removing it so it opens once. */
const takeStagedWinterCopy = (userId: string | null): { payload: string; meta: string | null } | null => {
  const scope = { userId, workspaceId: 'winter' as const };
  const payloadKey = getCloudSessionStorageKey({ baseKey: CLOUD_CYCLE_PAYLOAD_KEY, scope });
  const metaKey = getCloudSessionStorageKey({ baseKey: CLOUD_CYCLE_META_KEY, scope });
  const payload = readSessionValue(payloadKey);
  if (payload === null) return null;
  const meta = readSessionValue(metaKey);
  removeCloudSessionStorageValue({ key: payloadKey });
  removeCloudSessionStorageValue({ key: metaKey });
  return { payload, meta };
};

/** Validates a staged handoff: the Winter schema for the forecast and an id and label for the cycle. */
const parseStagedWinterCopy = ({ payload, meta }: { payload: string; meta: string | null }) => {
  const forecast = deserializeWinterWorkspace(JSON.parse(payload) as unknown);
  const parsedMeta = JSON.parse(meta ?? 'null') as { id?: unknown; label?: unknown } | null;
  if (typeof parsedMeta?.id !== 'string' || typeof parsedMeta.label !== 'string') {
    throw new Error('Winter cloud handoff is missing its cycle');
  }
  return { forecast, id: parsedMeta.id, label: parsedMeta.label };
};

/** Opens a staged Cloud Library copy in the Winter editor and marks it as the open copy. */
const openStagedWinterCopy = (
  staged: { payload: string; meta: string | null },
  { replaceStoredForecast, markAsCurrent, notify }: Pick<WinterCloudDeps, 'replaceStoredForecast' | 'notify'> & { markAsCurrent: (id: string, label: string) => void },
): void => {
  try {
    const copy = parseStagedWinterCopy(staged);
    replaceStoredForecast(copy.forecast);
    markAsCurrent(copy.id, copy.label);
    trackEvent('winter_cloud_opened');
    notify(`Opened "${toastName(copy.label)}" from the cloud`, 'success');
  } catch {
    notify('Could not open that cloud copy. Your save is still stored.', 'error');
  }
};

/**
 * Re-attaches the copy this account had open in this session, but only when the loaded cycle list still
 * holds it. A missing copy is left alone: the next save files a new copy and records it. The list can be
 * stale for a render after a user change, so it is never used to clear the record.
 */
const reattachOpenWinterCopy = ({
  userId,
  cycles,
  markAsCurrent,
}: {
  userId: string | null;
  cycles: CloudCycleMetadata[];
  markAsCurrent: (id: string, label: string) => void;
}): void => {
  const open = readOpenCloudCopy({ userId, workspaceId: 'winter' });
  if (open && cycles.some((cycle) => cycle.id === open.id)) markAsCurrent(open.id, open.label);
};

interface WinterCloudDeps {
  replaceStoredForecast: (forecast: WinterForecast) => void;
  notify: WinterNotify;
}

/**
 * Keeps the open Winter copy in step with the editor: opens a Cloud Library handoff, re-attaches the
 * copy after a remount, and records whichever copy is open so the next mount can find it.
 */
const useOpenWinterCopy = ({
  enabled,
  userId,
  currentCloud,
  cycles,
  markAsCurrent,
  replaceStoredForecast,
  notify,
}: WinterCloudDeps & {
  enabled: boolean;
  userId: string | null;
  currentCloud: CloudCycleContext | null;
  cycles: CloudCycleMetadata[];
  markAsCurrent: (id: string, label: string) => void;
}): void => {
  useEffect(() => {
    if (!enabled) return;
    const staged = takeStagedWinterCopy(userId);
    if (staged) {
      openStagedWinterCopy(staged, { replaceStoredForecast, markAsCurrent, notify });
      return;
    }
    if (!currentCloud) reattachOpenWinterCopy({ userId, cycles, markAsCurrent });
  }, [currentCloud, cycles, enabled, markAsCurrent, notify, replaceStoredForecast, userId]);

  useEffect(() => {
    if (!userId || !currentCloud) return;
    writeOpenCloudCopy({ userId, workspaceId: 'winter' }, { id: currentCloud.id, label: currentCloud.label });
  }, [currentCloud, userId]);
}

export interface WinterCloud {
  cloudState: WinterCloudState;
  saveToCloud: () => Promise<void>;
  /** Detaches the open cloud copy, so the next save files a new cycle. Call when the document is replaced. */
  forgetCloudCopy: () => void;
}

/** Shared Winter cloud state: plan from entitlement, a premium-only save, and the Cloud Library open handoff. */
export const useWinterCloud = ({
  userId,
  enabled,
  replaceStoredForecast,
  notify,
}: {
  userId?: string | null;
  enabled: boolean;
  replaceStoredForecast: (forecast: WinterForecast) => void;
  notify: WinterNotify;
}): WinterCloud => {
  const forecast = useSelector(selectWinterForecast);
  const { premiumActive, effectiveSource, hasSubscriptionHistory } = useEntitlement();
  const { saveCycle, markAsCurrent, clearCurrent, currentCloud, cycles = [] } = useCloudCycles();
  const [saving, setSaving] = useState(false);
  const [lastCloudSave, setLastCloudSave] = useState<string | null>(null);

  useOpenWinterCopy({
    enabled,
    userId: userId ?? null,
    currentCloud,
    cycles,
    markAsCurrent,
    replaceStoredForecast,
    notify,
  });

  const saveToCloud = useCallback(async () => {
    if (!premiumActive) {
      notify('Cloud save is part of Premium.', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = serializeWinterWorkspace(forecast);
      const saved = await saveCycle(
        getWinterCloudLabel(forecast),
        getWinterCycleDate(),
        getWinterCloudStats(forecast),
        payload,
        undefined,
        { workspaceId: 'winter' },
      );
      if (!saved) {
        notify('Could not save to the cloud. Your forecast is still saved on this device.', 'error');
        return;
      }
      setLastCloudSave(new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
      trackEvent('winter_cloud_saved');
      notify('Saved to the cloud', 'success');
    } catch {
      notify('Could not save to the cloud. Your forecast is still saved on this device.', 'error');
    } finally {
      setSaving(false);
    }
  }, [forecast, notify, premiumActive, saveCycle]);

  const forgetCloudCopy = useCallback(() => {
    clearOpenCloudCopy({ userId: userId ?? null, workspaceId: 'winter' });
    clearCurrent();
    setLastCloudSave(null);
  }, [clearCurrent, userId]);

  const plan: WinterCloudState['plan'] = premiumActive ? 'active' : isPremiumLapsed({ premiumActive, effectiveSource, hasSubscriptionHistory }) ? 'lapsed' : 'free';
  return { cloudState: { plan, lastCloudSave, saving }, saveToCloud, forgetCloudCopy };
};
