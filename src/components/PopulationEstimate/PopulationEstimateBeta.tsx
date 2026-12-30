/**
 * Beta population-estimate panel. It reads the active forecast geometry and
 * renders the estimate controls and result states for the beta workflow.
 */
import React from 'react';
import { Calculator, Loader2, Users } from 'lucide-react';
import { useSelector } from 'react-redux';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import type { RootState } from '../../store';
import type { DayType, OutlookData, OutlookType } from '../../types/outlooks';
import type { Feature } from 'geojson';
import { outlookLabels } from '../ForecastWorkspace/workspaceMeta';
import { estimatePopulation, unionForecastPolygons, type WorldPopEstimate } from '../../utils/worldpop';
import { findPlacesInGeometry, loadPlaces, type Place } from '../../utils/citiesAffected';

const formatPopulation = (value: number): string => new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 0,
}).format(Math.round(value));

type EstimateContext = {
  currentDay: DayType;
  activeOutlookType: OutlookType;
  currentDayData: OutlookData | undefined;
};

type EstimateRequestContext = Pick<EstimateContext, 'currentDay' | 'activeOutlookType'>;

const getPolygonCount = (features: Feature[]): number => features.filter(
  (feature) => feature.geometry?.type === 'Polygon' || feature.geometry?.type === 'MultiPolygon',
).length;

const getGeometryError = (
  polygonCount: number,
  context: EstimateRequestContext,
): string => polygonCount > 0
  ? 'The outlook polygons could not be combined into a valid request.'
  : `Draw at least one ${outlookLabels[context.activeOutlookType]} polygon on Day ${context.currentDay} first.`;

const usePopulationEstimate = ({ currentDay, activeOutlookType, currentDayData }: EstimateContext) => {
  const [open, setOpen] = React.useState(false);
  const [isLoading, setIsLoading] = React.useState(false);
  const [estimate, setEstimate] = React.useState<WorldPopEstimate | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [cities, setCities] = React.useState<Place[] | null>(null);
  const [requestContext, setRequestContext] = React.useState<EstimateRequestContext | null>(null);
  const [citiesFailed, setCitiesFailed] = React.useState(false);
  const requestController = React.useRef<AbortController | null>(null);
  const cityRequestId = React.useRef(0);

  const cancelActiveRequest = React.useCallback((message?: string) => {
    const controller = requestController.current;
    if (!controller) return;
    requestController.current = null;
    cityRequestId.current += 1;
    controller.abort();
    setIsLoading(false);
    if (message) {
      setError(message);
    }
  }, []);

  React.useEffect(() => () => {
    cityRequestId.current += 1;
    requestController.current?.abort();
    requestController.current = null;
  }, []);

  React.useEffect(() => {
    if (!isLoading || !requestContext) return;
    const contextChanged = requestContext.currentDay !== currentDay
      || requestContext.activeOutlookType !== activeOutlookType;
    if (contextChanged) {
      cancelActiveRequest('Estimate cancelled because the forecast day or outlook changed.');
    }
  }, [activeOutlookType, cancelActiveRequest, currentDay, isLoading, requestContext]);

  const runEstimate = async (geometry: NonNullable<ReturnType<typeof unionForecastPolygons>>, controller: AbortController) => {
    try {
      const result = await estimatePopulation(geometry, { signal: controller.signal });
      if (requestController.current !== controller) return;
      setEstimate(result);
    } catch (caught) {
      if (requestController.current !== controller) return;
      setError(caught instanceof Error ? caught.message : 'WorldPop could not calculate this estimate.');
    } finally {
      if (requestController.current === controller) {
        requestController.current = null;
        setIsLoading(false);
      }
    }
  };

  const handleEstimate = async () => {
    const capturedContext = { currentDay, activeOutlookType };
    const outlookMap = currentDayData?.[activeOutlookType];
    const features: Feature[] = outlookMap ? Array.from(outlookMap.values()).flat() : [];
    const polygonCount = getPolygonCount(features);
    const geometry = unionForecastPolygons(features);
    const controller = new AbortController();

    cancelActiveRequest();
    requestController.current = controller;
    setRequestContext(capturedContext);
    setOpen(true);
    setEstimate(null);
    setCities(null);
    setCitiesFailed(false);
    setError(null);
    if (!geometry) {
      setError(getGeometryError(polygonCount, capturedContext));
      requestController.current = null;
      return;
    }

    const cityRequest = cityRequestId.current;
    loadPlaces()
      .then((places) => {
        if (cityRequestId.current === cityRequest) setCities(findPlacesInGeometry(geometry, places));
      })
      .catch(() => {
        if (cityRequestId.current === cityRequest) setCitiesFailed(true);
      });
    setIsLoading(true);
    await runEstimate(geometry, controller);
  };

  const handleOpenChange = React.useCallback((nextOpen: boolean) => {
    if (!nextOpen) {
      cancelActiveRequest();
    }
    setOpen(nextOpen);
  }, [cancelActiveRequest]);

  const handleCancel = React.useCallback(() => {
    handleOpenChange(false);
  }, [handleOpenChange]);

  return { open, setOpen, isLoading, estimate, error, cities, citiesFailed, requestContext, handleEstimate, handleOpenChange, handleCancel };
};

const MAX_CITIES_SHOWN = 15;

const CitiesList: React.FC<{ cities: Place[] | null; failed: boolean }> = ({ cities, failed }) => {
  if (failed) return <p className="text-sm text-muted-foreground">Cities could not be loaded. Re-run the estimate to try again.</p>;
  if (!cities) return null;
  if (cities.length === 0) return <p className="text-sm text-muted-foreground">No tracked cities (5,000+ residents) fall inside the outlook.</p>;
  const shown = cities.slice(0, MAX_CITIES_SHOWN);
  const extra = cities.length - shown.length;
  return (
    <div className="rounded border border-border p-3 text-sm">
      <p className="font-medium">Cities inside the outlook ({cities.length})</p>
      <ul className="mt-1 grid grid-cols-2 gap-x-3 text-muted-foreground">
        {shown.map((city) => <li key={`${city.name}-${city.state}-${city.lon}`}>{city.name}, {city.state}</li>)}
      </ul>
      <p className="mt-1 text-xs text-muted-foreground">
        {extra > 0 ? `+${extra} more. ` : ''}Place points come from Natural Earth (public domain) and are approximate.
      </p>
    </div>
  );
};

const EstimateContent: React.FC<Pick<ReturnType<typeof usePopulationEstimate>, 'isLoading' | 'estimate' | 'error' | 'cities' | 'citiesFailed'>> = ({
  isLoading,
  estimate,
  error,
  cities,
  citiesFailed,
}) => {
  if (isLoading) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/30 p-4 text-sm">
        <Loader2 className="h-5 w-5 animate-spin" />
        WorldPop is calculating the population inside your outlook...
      </div>
    );
  }

  if (error) {
    return <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">{error}</p>;
  }

  if (!estimate) return null;

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-violet-500/40 bg-violet-500/10 p-5 text-center">
        <p className="text-sm text-muted-foreground">Estimated residents inside the outlook</p>
        <p className="mt-1 text-4xl font-bold tracking-tight">{formatPopulation(estimate.totalPopulation)}</p>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <div className="rounded border border-border p-2"><dt className="text-muted-foreground">Population grid</dt><dd className="font-medium">{estimate.resolution}</dd></div>
        <div className="rounded border border-border p-2"><dt className="text-muted-foreground">Data year</dt><dd className="font-medium">{estimate.dataYear}</dd></div>
        {estimate.areaKm2 !== undefined ? <div className="rounded border border-border p-2"><dt className="text-muted-foreground">Outlook area</dt><dd className="font-medium">{estimate.areaKm2.toFixed(1)} km²</dd></div> : null}
      </dl>
      <CitiesList cities={cities} failed={citiesFailed} />
      <p className="text-xs text-muted-foreground">
        WorldPop is a modeled estimate, not an official impact or warning product. This beta uses the public WorldPop API at {estimate.resolution} resolution.{' '}
        <a href="https://www.worldpop.org/" target="_blank" rel="noreferrer" className="underline hover:text-foreground">Source and attribution</a>.
      </p>
    </div>
  );
};

/** Beta-only on-demand population estimate for the active day's active hazard. */
const PopulationEstimateBeta: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const currentDay = useSelector((state: RootState) => state.forecast.forecastCycle.currentDay);
  const activeOutlookType = useSelector((state: RootState) => state.forecast.drawingState.activeOutlookType);
  const currentDayData = useSelector((state: RootState) => state.forecast.forecastCycle.days[currentDay]?.data);
  const { open, isLoading, estimate, error, cities, citiesFailed, requestContext, handleEstimate, handleOpenChange, handleCancel } = usePopulationEstimate({
    currentDay,
    activeOutlookType,
    currentDayData,
  });
  const dialogContext = requestContext ?? { currentDay, activeOutlookType };

  return (
    <>
      {compact ? (
        <Button type="button" variant="outline" size="sm" className="h-9 shrink-0 gap-1.5 rounded-lg border-violet-500/40 px-2 text-xs font-semibold" onClick={handleEstimate} disabled={isLoading} title={`Population beta: Day ${currentDay} ${outlookLabels[activeOutlookType]}`}>
          <Users className="h-4 w-4" />
          Estimate population
        </Button>
      ) : (
      <div className="flex min-w-[250px] shrink-0 flex-col justify-between rounded-xl border border-violet-500/30 bg-violet-500/5 px-3 py-1">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-violet-700 dark:text-violet-300" />
          <div>
            <p className="text-xs font-bold uppercase tracking-wide">Population beta</p>
            <p className="text-[11px] text-muted-foreground">Day {currentDay} {outlookLabels[activeOutlookType]}</p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-1 h-7 justify-start gap-2 border-violet-500/40 bg-background"
          onClick={handleEstimate}
          disabled={isLoading}
        >
          <Calculator className="h-4 w-4" />
          Estimate affected population
        </Button>
      </div>
      )}

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Affected population estimate</DialogTitle>
            <DialogDescription>
              Day {dialogContext.currentDay} {outlookLabels[dialogContext.activeOutlookType]} polygons, merged before the request.
            </DialogDescription>
          </DialogHeader>

          <EstimateContent isLoading={isLoading} estimate={estimate} error={error} cities={cities} citiesFailed={citiesFailed} />
          {isLoading ? (
            <DialogFooter>
              <Button type="button" variant="outline" onClick={handleCancel}>
                Cancel request
              </Button>
            </DialogFooter>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
};

export default PopulationEstimateBeta;
