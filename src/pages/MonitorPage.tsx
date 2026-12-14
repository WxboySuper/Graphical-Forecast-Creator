/**
 * Monitor route: this page coordinates live radar, satellite, reports, alerts,
 * reference layers, and the saved forecast view. It owns route-level lifecycle
 * and panel composition while upstream adapters, map synchronization, and
 * cloud settings remain in monitor hooks and service modules.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useOutletContext, useSearchParams } from 'react-router';
import type { RootState, AppDispatch } from '../store';
import {
  setAnimationEnabled,
  setAnimationSpeedMs,
  setMonitorOutlookSource,
  setMonitorOutlookType,
  setAlertsEnabled,
  setAlertsOpacity,
  setAlertsShowAdvisories,
  setAlertsShowWarnings,
  setAlertsShowWatches,
  setStormReportsEnabled,
  setStormReportsFilterHail,
  setStormReportsFilterTornado,
  setStormReportsFilterWind,
  setStormReportsMatchOutlookType,
  setRadarMode,
  setRadarOpacity,
  setRadarProduct,
  setRadarSite,
  setSatelliteOpacity,
  setSatelliteProduct,
  setReferenceLayerEnabled,
} from '../store/monitorSlice';
import { selectForecastCycle, selectSavedCyclesForActiveWorkspace } from '../store/forecastSlice';
import { useEntitlement } from '../billing/EntitlementProvider';
import { useCloudCycles } from '../hooks/useCloudCycles';
import type { AddToastFn } from '../components/Layout';
import { MonitorControls, MonitorMap } from '../monitor/components';
import { buildMonitorOutlookOptions, resolveSelectedOutlookOption, type MonitorOutlookSourceOption } from '../monitor/outlookSources';
import type { MonitorSettings } from '../monitor/types';
import { useLocalMonitorSettings } from './useLocalMonitorSettings';
import { useMonitorCloudOutlook } from './useMonitorCloudOutlook';
import { usePremiumMonitorSettingsSync } from './usePremiumMonitorSettingsSync';
import { buildRadarLayerConfig, buildSatelliteLayerConfig } from '../monitor/wms';
import { formatMonitorReferenceTime, type MonitorReferenceLayerMeta } from '../monitor/referenceLayers';
import { useMonitorReferenceLayers, type MonitorReferenceLayersState } from '../monitor/useMonitorReferenceLayers';
import { useLiveWmsLayers } from '../monitor/useLiveWmsLayers';
import { useMonitorNwsAlerts } from '../monitor/useMonitorNwsAlerts';
import { useMonitorStormReports } from '../monitor/useMonitorStormReports';
import { useRadarSiteOptions } from '../monitor/useRadarSiteOptions';
import { getLocalCalendarDate } from '../utils/localDate';
import { FeatureBoundary } from '../features/FeatureBoundary';
import { flag } from '../config/flags';
import { lazyWithReload } from '../routing/lazyWithReload';
import { trackEvent } from '../lib/telemetry';
import type { MesoscaleCatalogParameter, MesoscaleLayerSpec } from '../mesoscale';
import type { MonitorMesoscaleView } from '../monitor/components/MonitorMesoscaleIntegration';
import { setMonitorMesoscaleSettings } from '../store/monitorSlice';
import './MonitorPage.css';

const MonitorMesoscaleIntegration = lazyWithReload('monitor-mesoscale', () => import('../monitor/components/MonitorMesoscaleIntegration').then((module) => ({ default: module.MonitorMesoscaleIntegration })));

interface PageContext {
  addToast: AddToastFn;
}

/** Builds attribution text for the reference layers shown on the monitor page. */
export const buildMonitorReferenceAttributions = ({
  enabled,
  meta,
  featureCount,
}: {
  enabled: boolean;
  meta: MonitorReferenceLayerMeta;
  featureCount: number;
}): string[] => {
  if (!enabled) {
    return [];
  }
  if (featureCount === 0) {
    return [];
  }

  let freshness: string;
  switch (meta.status) {
    case 'ready':
      freshness = '';
      break;
    case 'stale':
      freshness = 'stale snapshot · ';
      break;
    default:
      return [];
  }

  return [`${meta.attribution} · SPC mesoscale discussions (MCDs) · ${freshness}valid ${formatMonitorReferenceTime(meta.validTime)}`];
};

/** Resolves a handoff source only when its kind and ID match a real Monitor option. */
const resolveHandoffSource = (
  searchParams: URLSearchParams,
  options: MonitorOutlookSourceOption[],
): MonitorOutlookSourceOption | undefined => {
  const sourceKind = searchParams.get('sourceKind');
  const sourceId = searchParams.get('sourceId');
  if (sourceKind && sourceId) {
    return options.find((option) => option.kind === sourceKind && option.id === sourceId);
  }
  if (searchParams.get('workflowId')) {
    return options.find((option) => option.kind === 'current' && option.id === 'current');
  }
  return undefined;
};

/** Loads and selects the forecast sources used by the monitor page. */
const useMonitorPageSources = ({
  dispatch,
  searchParams,
  addToast,
}: {
  dispatch: AppDispatch;
  searchParams: URLSearchParams;
  addToast: AddToastFn;
}) => {
  const didApplyHandoffSource = useRef(false);
  const settings = useSelector((state: RootState) => state.monitor);
  const activeWorkspaceId = useSelector((state: RootState) => state.forecast.workspaceId);
  const requestedWorkspaceId = searchParams.get('workspace');
  const handoffWorkspaceReady = !requestedWorkspaceId || activeWorkspaceId === requestedWorkspaceId;
  const currentCycle = useSelector(selectForecastCycle);
  const savedCycles = useSelector(selectSavedCyclesForActiveWorkspace);
  const { cycles: cloudCycles, loading: cloudCyclesLoading } = useCloudCycles();
  const { premiumActive } = useEntitlement();
  const { sites: radarSiteOptions, loading: radarSitesLoading, error: radarSitesError } = useRadarSiteOptions();
  const today = useMemo(() => getLocalCalendarDate(), []);

  useLocalMonitorSettings(settings);
  usePremiumMonitorSettingsSync(settings);

  const outlookOptions = useMemo(() => buildMonitorOutlookOptions({
    currentCycle,
    savedCycles,
    cloudCycles: premiumActive ? cloudCycles : [],
    today,
  }), [cloudCycles, currentCycle, premiumActive, savedCycles, today]);
  const selectedOption = useMemo(
    () => resolveSelectedOutlookOption(outlookOptions, settings.outlookSource),
    [outlookOptions, settings.outlookSource],
  );

  useEffect(() => {
    if (didApplyHandoffSource.current || !handoffWorkspaceReady) return;
    const matchingSource = resolveHandoffSource(searchParams, outlookOptions);
    if (!matchingSource) return;
    dispatch(setMonitorOutlookSource({ kind: matchingSource.kind, id: matchingSource.id }));
    didApplyHandoffSource.current = true;
  }, [dispatch, handoffWorkspaceReady, outlookOptions, searchParams]);

  const selectedOutlook = useMonitorCloudOutlook({ selectedOption, today, addToast });
  return {
    settings,
    premiumActive,
    cloudCyclesLoading,
    outlookOptions,
    selectedOutlook,
    radarSiteOptions,
    radarSitesLoading,
    radarSitesError,
  };
};

/** Connects monitor settings to live radar, satellite, and reference layers. */
const useMonitorPageLayers = ({ settings, addToast }: {
  settings: MonitorSettings;
  addToast: AddToastFn;
}) => {
  // Only the radar mode, product, and site feed the layer config. Depending on
  // the whole settings object rebuilt the config on every map pan (mapView
  // lives in the same slice) and made the WMS frame loader reset playback.
  const radarConfig = useMemo(
    () => buildRadarLayerConfig({
      radarMode: settings.radarMode,
      radarProduct: settings.radarProduct,
      radarSite: settings.radarSite,
    }),
    [settings.radarMode, settings.radarProduct, settings.radarSite],
  );
  const satelliteConfig = useMemo(() => buildSatelliteLayerConfig(settings.satelliteProduct), [settings.satelliteProduct]);
  const [refreshToken, setRefreshToken] = useState(0);
  const liveWmsLayers = useLiveWmsLayers({
    radarConfig,
    satelliteConfig,
    animationEnabled: settings.animationEnabled,
    animationSpeedMs: settings.animationSpeedMs,
    refreshToken,
    addToast,
  });
  const stormReportState = useMonitorStormReports({
    enabled: settings.stormReportsEnabled,
    filterTornado: settings.stormReportsFilterTornado,
    filterWind: settings.stormReportsFilterWind,
    filterHail: settings.stormReportsFilterHail,
    matchOutlookType: settings.stormReportsMatchOutlookType,
    outlookType: settings.outlookType,
    refreshToken,
    addToast,
  });
  const alertState = useMonitorNwsAlerts({
    enabled: settings.alertsEnabled,
    showWatches: settings.alertsShowWatches,
    showWarnings: settings.alertsShowWarnings,
    showAdvisories: settings.alertsShowAdvisories,
    animationEnabled: settings.animationEnabled,
    animationSpeedMs: settings.animationSpeedMs,
    refreshToken,
    addToast,
  });
  const referenceLayers = useMonitorReferenceLayers({
    spcEnabled: settings.referenceLayers.spcMesoscaleDiscussionEnabled,
    refreshToken,
    addToast,
  });
  const onRefresh = useCallback(() => setRefreshToken((value) => value + 1), []);

  return {
    radarConfig,
    satelliteConfig,
    radarDisplayTime: liveWmsLayers.radarDisplayTime,
    satelliteDisplayTime: liveWmsLayers.satelliteDisplayTime,
    stormReportState,
    alertState,
    referenceLayers,
    onRefresh,
  };
};

interface MonitorPageWorkspaceProps {
  settings: MonitorSettings;
  outlookOptions: MonitorOutlookSourceOption[];
  selectedOutlook: MonitorOutlookSourceOption;
  radarSiteOptions: ReturnType<typeof useRadarSiteOptions>['sites'];
  radarSitesLoading?: boolean;
  radarSitesError?: string;
  radarDisplayTime?: string;
  satelliteDisplayTime?: string;
  radarLayer: ReturnType<typeof buildRadarLayerConfig> | null;
  satelliteLayer: ReturnType<typeof buildSatelliteLayerConfig> | null;
  statusMessage: string;
  syncLabel: string;
  stormReportState: ReturnType<typeof useMonitorStormReports>;
  alertState: ReturnType<typeof useMonitorNwsAlerts>;
  referenceLayers: MonitorReferenceLayersState;
  referenceAttributions: string[];
  onRefresh: () => void;
  onOutlookSourceChange: (source: MonitorSettings['outlookSource']) => void;
  onOutlookTypeChange: (type: MonitorSettings['outlookType']) => void;
  dispatch: AppDispatch;
}

interface MonitorPageWorkspaceViewProps extends MonitorPageWorkspaceProps {
  mesoscalePanel?: React.ReactNode;
  mesoscaleLayers?: MesoscaleLayerSpec[];
  mesoscaleLegend?: MesoscaleCatalogParameter[];
}

const EMPTY_MESOSCALE_LAYERS: MesoscaleLayerSpec[] = [];
const EMPTY_MESOSCALE_LEGEND: MesoscaleCatalogParameter[] = [];
const EMPTY_MESOSCALE_DISPLAY = {
  layers: EMPTY_MESOSCALE_LAYERS,
  legend: EMPTY_MESOSCALE_LEGEND,
};

const MonitorMesoscaleViewBridge: React.FC<{
  view: MonitorMesoscaleView;
  onViewChange: (view: Pick<MonitorMesoscaleView, 'layers' | 'legend'>) => void;
}> = ({ view, onViewChange }) => {
  useEffect(() => onViewChange({ layers: view.layers, legend: view.legend }), [onViewChange, view.layers, view.legend]);
  return <>{view.panel}</>;
};

interface MonitorMesoscaleErrorBoundaryProps {
  children: React.ReactNode;
  onError: () => void;
}

interface MonitorMesoscaleErrorBoundaryState {
  hasError: boolean;
}

class MonitorMesoscaleErrorBoundary extends React.Component<
  MonitorMesoscaleErrorBoundaryProps,
  MonitorMesoscaleErrorBoundaryState
> {
  state: MonitorMesoscaleErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): MonitorMesoscaleErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(): void {
    this.props.onError();
  }

  render(): React.ReactNode {
    return this.state.hasError ? null : this.props.children;
  }
}

/** Renders the monitor workspace after page-level data has been assembled. */
const MonitorPageWorkspaceView: React.FC<MonitorPageWorkspaceViewProps> = ({
  settings,
  outlookOptions,
  selectedOutlook,
  radarSiteOptions,
  radarSitesLoading,
  radarSitesError,
  radarDisplayTime,
  satelliteDisplayTime,
  radarLayer,
  satelliteLayer,
  statusMessage,
  syncLabel,
  stormReportState,
  alertState,
  referenceLayers,
  referenceAttributions,
  onRefresh,
  onOutlookSourceChange,
  onOutlookTypeChange,
  dispatch,
  mesoscalePanel,
  mesoscaleLayers,
  mesoscaleLegend,
}) => (
    <div className="monitor-page">
      <MonitorControls
        settings={settings}
        outlookOptions={outlookOptions}
        selectedOutlook={selectedOutlook}
        radarSiteOptions={radarSiteOptions}
        radarSitesLoading={radarSitesLoading}
        radarSitesError={radarSitesError}
        radarLatestTime={radarDisplayTime}
        satelliteLatestTime={satelliteDisplayTime}
        statusMessage={statusMessage}
        syncLabel={syncLabel}
        onRadarModeChange={(mode) => dispatch(setRadarMode(mode))}
        onRadarProductChange={(product) => { trackEvent('map_layer_changed', 'radar'); dispatch(setRadarProduct(product)); }}
        onRadarSiteChange={(site) => dispatch(setRadarSite(site))}
        onRadarOpacityChange={(opacity) => dispatch(setRadarOpacity(opacity))}
        onSatelliteProductChange={(product) => { trackEvent('map_layer_changed', 'satellite'); dispatch(setSatelliteProduct(product)); }}
        onSatelliteOpacityChange={(opacity) => dispatch(setSatelliteOpacity(opacity))}
        onOutlookSourceChange={onOutlookSourceChange}
        onOutlookTypeChange={(type) => { trackEvent('map_layer_changed', 'outlook'); onOutlookTypeChange(type); }}
        stormReportsMeta={stormReportState}
        onStormReportsEnabledChange={(enabled) => dispatch(setStormReportsEnabled(enabled))}
        onStormReportsFilterTornadoChange={(enabled) => dispatch(setStormReportsFilterTornado(enabled))}
        onStormReportsFilterWindChange={(enabled) => dispatch(setStormReportsFilterWind(enabled))}
        onStormReportsFilterHailChange={(enabled) => dispatch(setStormReportsFilterHail(enabled))}
        onStormReportsMatchOutlookTypeChange={(enabled) => dispatch(setStormReportsMatchOutlookType(enabled))}
        alertsMeta={alertState}
        onAlertsEnabledChange={(enabled) => dispatch(setAlertsEnabled(enabled))}
        onAlertsOpacityChange={(opacity) => dispatch(setAlertsOpacity(opacity))}
        onAlertsShowWatchesChange={(enabled) => dispatch(setAlertsShowWatches(enabled))}
        onAlertsShowWarningsChange={(enabled) => dispatch(setAlertsShowWarnings(enabled))}
        onAlertsShowAdvisoriesChange={(enabled) => dispatch(setAlertsShowAdvisories(enabled))}
        onAnimationEnabledChange={(enabled) => dispatch(setAnimationEnabled(enabled))}
        onAnimationSpeedChange={(speed) => dispatch(setAnimationSpeedMs(speed))}
        referenceLayerMeta={{
          spcMesoscaleDiscussion: referenceLayers.spcMesoscaleDiscussion,
        }}
        onSpcReferenceLayerEnabledChange={(enabled) => dispatch(setReferenceLayerEnabled({ layer: 'spcMesoscaleDiscussionEnabled', enabled }))}
        onRefresh={onRefresh}
        mesoscalePanel={mesoscalePanel}
      />

      <MonitorMap
        mapView={settings.mapView}
        radarLayer={radarLayer}
        radarOpacity={settings.radarOpacity}
        satelliteLayer={satelliteLayer}
        satelliteOpacity={settings.satelliteOpacity}
        outlookData={selectedOutlook.data}
        outlookType={settings.outlookType}
        stormReports={stormReportState.reports}
        alertsCollection={alertState.alertCollection}
        alertsOpacity={settings.alertsOpacity}
        mesoscaleDiscussions={referenceLayers.mesoscaleDiscussions}
        referenceAttributions={referenceAttributions}
        mesoscaleLayers={mesoscaleLayers}
        mesoscaleLegend={mesoscaleLegend}
      />
    </div>
);

const MonitorPageWorkspace: React.FC<MonitorPageWorkspaceProps> = (props) => {
  const [mesoscaleDisplay, setMesoscaleDisplay] = useState({
    model: props.settings.mesoscale.model,
    layers: EMPTY_MESOSCALE_LAYERS,
    legend: EMPTY_MESOSCALE_LEGEND,
  });
  const onMesoscaleViewChange = useCallback((view: Pick<MonitorMesoscaleView, 'layers' | 'legend'>) => {
    setMesoscaleDisplay((current) => current.model === props.settings.mesoscale.model
      && current.layers === view.layers && current.legend === view.legend
      ? current
      : { ...view, model: props.settings.mesoscale.model });
  }, [props.settings.mesoscale.model]);
  const clearMesoscaleDisplay = useCallback(() => {
    setMesoscaleDisplay({ ...EMPTY_MESOSCALE_DISPLAY, model: props.settings.mesoscale.model });
  }, [props.settings.mesoscale.model]);
  const mesoscalePanel = flag('mesoscaleWorkspace') ? (
    <FeatureBoundary feature="mesoscaleWorkspace">
      <MonitorMesoscaleErrorBoundary key={props.settings.mesoscale.model} onError={clearMesoscaleDisplay}>
        <React.Suspense fallback={<div className="monitor-mesoscale__loading" role="status">Loading mesoscale parameters…</div>}>
          <MonitorMesoscaleIntegration
            settings={props.settings.mesoscale}
            onSettingsChange={(settings) => props.dispatch(setMonitorMesoscaleSettings(settings))}
          >
            {(view) => <MonitorMesoscaleViewBridge view={view} onViewChange={onMesoscaleViewChange} />}
          </MonitorMesoscaleIntegration>
        </React.Suspense>
      </MonitorMesoscaleErrorBoundary>
    </FeatureBoundary>
  ) : undefined;
  return (
    <MonitorPageWorkspaceView
      {...props}
      mesoscalePanel={mesoscalePanel}
      mesoscaleLayers={mesoscaleDisplay.model === props.settings.mesoscale.model ? mesoscaleDisplay.layers : EMPTY_MESOSCALE_LAYERS}
      mesoscaleLegend={mesoscaleDisplay.model === props.settings.mesoscale.model ? mesoscaleDisplay.legend : EMPTY_MESOSCALE_LEGEND}
    />
  );
};

/** Real-time monitor page for radar, satellite, and read-only personal outlook overlays. */
export const MonitorPage: React.FC = () => {
  const dispatch = useDispatch<AppDispatch>();
  const { addToast } = useOutletContext<PageContext>();
  const [searchParams] = useSearchParams();
  const sources = useMonitorPageSources({ dispatch, searchParams, addToast });
  const layers = useMonitorPageLayers({ settings: sources.settings, addToast });

  const radarLayer = useMemo(
    () => layers.radarConfig ? { ...layers.radarConfig, latestTime: layers.radarDisplayTime } : null,
    [layers.radarConfig, layers.radarDisplayTime],
  );
  const satelliteLayer = useMemo(
    () => layers.satelliteConfig ? { ...layers.satelliteConfig, latestTime: layers.satelliteDisplayTime } : null,
    [layers.satelliteConfig, layers.satelliteDisplayTime],
  );
  const referenceAttributions = useMemo(() => buildMonitorReferenceAttributions({
    enabled: sources.settings.referenceLayers.spcMesoscaleDiscussionEnabled,
    meta: layers.referenceLayers.spcMesoscaleDiscussion,
    featureCount: layers.referenceLayers.mesoscaleDiscussions.features.length,
  }), [
    layers.referenceLayers.spcMesoscaleDiscussion,
    layers.referenceLayers.mesoscaleDiscussions.features.length,
    sources.settings.referenceLayers.spcMesoscaleDiscussionEnabled,
  ]);

  const handleOutlookSourceChange = useCallback((source: MonitorSettings['outlookSource']) => {
    dispatch(setMonitorOutlookSource(source));
  }, [dispatch]);

  const handleOutlookTypeChange = useCallback((type: MonitorSettings['outlookType']) => {
    dispatch(setMonitorOutlookType(type));
  }, [dispatch]);

  const syncLabel = sources.premiumActive ? 'Cloud sync eligible' : 'Local settings';
  const statusMessage = sources.cloudCyclesLoading
    ? 'Loading saved outlook sources.'
    : 'Live radar, satellite, SPC reports, and NWS alerts refresh with Playback or Refresh.';

  return (
    <MonitorPageWorkspace
      settings={sources.settings}
      outlookOptions={sources.outlookOptions}
      selectedOutlook={sources.selectedOutlook}
      radarSiteOptions={sources.radarSiteOptions}
      radarSitesLoading={sources.radarSitesLoading}
      radarSitesError={sources.radarSitesError}
      radarDisplayTime={layers.radarDisplayTime}
      satelliteDisplayTime={layers.satelliteDisplayTime}
      radarLayer={radarLayer}
      satelliteLayer={satelliteLayer}
      statusMessage={statusMessage}
      syncLabel={syncLabel}
      stormReportState={layers.stormReportState}
      alertState={layers.alertState}
      referenceLayers={layers.referenceLayers}
      referenceAttributions={referenceAttributions}
      onRefresh={layers.onRefresh}
      onOutlookSourceChange={handleOutlookSourceChange}
      onOutlookTypeChange={handleOutlookTypeChange}
      dispatch={dispatch}
    />
  );
};

export default MonitorPage;
