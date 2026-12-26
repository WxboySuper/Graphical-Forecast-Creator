/** Client contract for the free read-only share links API (#2038). */
import { flag } from '../../config/flags';
import type { MesoscaleArea } from '../../store/mesoscaleSlice';
import type { Feature } from 'geojson';
import type { DayType, DiscussionData, OutlookType } from '../../types/outlooks';

export interface SharedForecastDay {
  day: DayType;
  validDate: string;
  issueDate: string;
  issuanceTime: string;
  outlooks: Partial<Record<OutlookType, [string, Feature[]][]>>;
  lowProbabilityOutlooks?: OutlookType[];
  outlookOpacities?: Partial<Record<OutlookType, number>>;
  discussion?: Omit<DiscussionData, 'lastModified'>;
}

export interface ShareSnapshot {
  schemaVersion: 1;
  workspaceId: 'severe';
  cycleDate: string;
  days: SharedForecastDay[];
}

export type SharedArea = Pick<MesoscaleArea, 'title' | 'hazard' | 'confidence' | 'validStart' | 'validEnd' | 'geometry'>;
export interface SharedProduct {
  schemaVersion: 1;
  workspaceId: 'mesoscale';
  areas: SharedArea[];
  discussion: string;
}

export interface SharedForecast {
  displayName: string;
  createdAt: string;
  expiresAt: string;
  snapshot: ShareSnapshot | SharedProduct;
}

export type SharedForecastResult =
  | { status: 'ready'; share: SharedForecast }
  /** Expired, revoked and unknown links are deliberately indistinguishable. */
  | { status: 'unavailable' }
  /** A temporary failure: rate limit, network or server error. */
  | { status: 'error' };

const isMesoscaleShare = (snapshot: SharedForecast['snapshot'] | undefined) => snapshot?.workspaceId === 'mesoscale';

const isReadySevereShare = (snapshot: SharedForecast['snapshot'] | undefined) =>
  snapshot?.workspaceId === 'severe' && snapshot.days?.length;

function classifyShare(share?: SharedForecast): SharedForecastResult {
  if (!share) return { status: 'error' };
  const snapshot = share.snapshot;
  if (isMesoscaleShare(snapshot)) {
    return flag('mesoscaleWorkspace') ? { status: 'ready', share } : { status: 'unavailable' };
  }
  return isReadySevereShare(snapshot) ? { status: 'ready', share } : { status: 'error' };
}

/** Reads one shared forecast. No session is sent: viewers need no account. */
export const fetchSharedForecast = async (id: string, signal?: AbortSignal): Promise<SharedForecastResult> => {
  try {
    const response = await fetch(`/api/shares/${encodeURIComponent(id)}`, { signal });
    if (response.status === 404) return { status: 'unavailable' };
    if (!response.ok) return { status: 'error' };
    const body = await response.json() as { share?: SharedForecast };
    return classifyShare(body.share);
  } catch {
    return { status: 'error' };
  }
};
