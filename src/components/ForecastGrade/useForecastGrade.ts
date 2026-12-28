/**
 * Forecast-grade orchestration hook: this module loads verification evidence,
 * computes grade results, tracks source and account state, and exposes the
 * loading/error lifecycle to grade surfaces. Scoring contracts live under
 * `src/utils/verificationV2`; this hook coordinates them without owning map UI.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDispatch } from 'react-redux';
import { useAuth } from '../../auth/AuthProvider';
import { useEntitlement } from '../../billing/EntitlementProvider';
import { loadVerificationForecast, clearVerificationForecast } from '../../store/verificationSlice';
import { setReports, clearReports, setDate, setVisibility } from '../../store/stormReportsSlice';
import type { ForecastCycle, DayType } from '../../types/outlooks';
import type { StormReport } from '../../types/stormReports';
import type { DatEvidence } from '../../utils/dat';
import type { GradeAccountTier, GradeCard, GradeSnapshot, PackageSourceKind } from '../../types/forecastGrade';
import { serializeForecast } from '../../utils/fileUtils';
import { resolveNativeFileContent } from '../../utils/forecastTransfer/nativeImportUtils';
import {
  FORECAST_GRADE_FORMULA_VERSION,
  isReachedArchiveDate,
  runForecastGrade,
  validateGradeInputs,
  type MapOutlookLayer,
  type PackageGrade,
  type ProductKind,
  type GradeProgress,
} from '../../utils/verificationV2';
import {
  buildGradeCard,
  loadForecastFromFile,
  loadReportsForDate,
  loadDatEvidenceForDate,
  DAT_EVIDENCE_TIMEOUT_MS,
  resolveAccountTier,
  SourceLoadError,
  tierHasSnapshots,
} from '../../utils/verificationV2/sources';
import {
  accountScope,
  loadGradeCards,
  GRADE_HISTORY_LIMIT,
  loadGradeSnapshot,
  recordGradeResult,
} from '../../utils/verificationV2/gradeHistory';

/**
 * Central state for the Forecast Grade dashboard (PR 06/07).
 *
 * Owns explicit source selection, the staged run lifecycle, redux sync so the
 * shared verification map renders the evidence, and capability-aware history.
 */

type RunPhase = 'idle' | 'running' | 'complete';

/** Returns whether the selected report date is valid for grading. */
const hasReachedReportDate = (useToday: boolean, reportDate: string): boolean =>
  useToday || isReachedArchiveDate(reportDate);

/** Returns the available forecast days in ascending order. */
const daysWithData = (forecast: ForecastCycle | null): DayType[] => {
  if (!forecast?.days) {
    return [];
  }
  return (Object.keys(forecast.days) as unknown as DayType[])
    .filter((day) => Boolean(forecast.days[day]))
    .sort((a, b) => a - b);
};

/** Parses a valid ISO calendar date prefix from an outlook metadata value. */
const parseReportDate = (candidate?: string): string | null => {
  const match = candidate?.match(/^\d{4}-\d{2}-\d{2}(?=T|$)/);
  if (!match) {
    return null;
  }

  const value = match[0];
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== value ? null : value;
};

/** Adds whole days to an ISO calendar date, computed in UTC. */
const addUtcDays = (isoDate: string, days: number): string => {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

/**
 * The package cycle date is the Day 1 report date. A Day N outlook forecasts
 * N - 1 days after the cycle, so its default report date is the cycle date
 * plus N - 1 (#2558). A day's `validDate` is the instant the outlook was
 * created (set by the app and carried through saved files), so its UTC date
 * can land a day late for evening local work. It is only a fallback for a
 * package whose cycle date cannot be parsed.
 */
export const resolvePackageReportDate = (forecast: ForecastCycle, day: DayType): string | null => {
  const cycleDate = parseReportDate(forecast.cycleDate);
  if (cycleDate) {
    return addUtcDays(cycleDate, Math.max(0, day - 1));
  }
  return parseReportDate(forecast.days[day]?.metadata?.validDate);
};

export interface ForecastGradeState {
  tier: GradeAccountTier;
  forecast: ForecastCycle | null;
  packageSource: PackageSourceKind | null;
  sourceLabel: string;
  availableDays: DayType[];
  selectedDay: DayType;
  reportDate: string;
  useToday: boolean;
  activeMapLayer: MapOutlookLayer;
  activeProduct: ProductKind;
  phase: RunPhase;
  progress: GradeProgress | null;
  result: PackageGrade | null;
  error: string | null;
  cards: GradeCard[];
  reports: StormReport[];
  datEvidence: DatEvidence | null;
  datError: string | null;
}

export interface UseForecastGrade extends ForecastGradeState {
  setForecastPackage: (forecast: ForecastCycle, source: PackageSourceKind, label: string) => void;
  loadFromFile: (file: File) => Promise<void>;
  setReportDate: (value: string) => void;
  setUseToday: (value: boolean) => void;
  setSelectedDay: (day: DayType) => void;
  setActiveMapLayer: (layer: MapOutlookLayer) => void;
  setActiveProduct: (product: ProductKind) => void;
  run: () => Promise<void>;
  reset: () => void;
  restoreCard: (card: GradeCard) => GradeSnapshot | null;
  applyGradeSnapshot: (snapshot: GradeSnapshot) => void;
  canRun: boolean;
}

/** Provides state and actions for the Forecast Grade verification workflow. */
export const useForecastGrade = (addToast: (message: string, type?: 'info' | 'success' | 'error') => void): UseForecastGrade => {
  const dispatch = useDispatch();
  const { user } = useAuth();
  const { premiumActive } = useEntitlement();

  const tier = resolveAccountTier(Boolean(user), premiumActive);
  const scope = useMemo(() => accountScope(tier, user?.uid), [tier, user?.uid]);

  const [forecast, setForecast] = useState<ForecastCycle | null>(null);
  const [packageSource, setPackageSource] = useState<PackageSourceKind | null>(null);
  const [sourceLabel, setSourceLabel] = useState('');
  const [availableDays, setAvailableDays] = useState<DayType[]>([]);
  const [selectedDay, setSelectedDayState] = useState<DayType>(1);
  const [reportDate, setReportDateState] = useState('');
  const [useToday, setUseTodayState] = useState(true);
  const [activeMapLayer, setActiveMapLayer] = useState<MapOutlookLayer>('categorical');
  const [activeProduct, setActiveProduct] = useState<ProductKind>('tornado');
  const [phase, setPhase] = useState<RunPhase>('idle');
  const [progress, setProgress] = useState<GradeProgress | null>(null);
  const [result, setResult] = useState<PackageGrade | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cards, setCards] = useState<GradeCard[]>([]);
  const [reports, setReportsState] = useState<StormReport[]>([]);
  const [datEvidence, setDatEvidence] = useState<DatEvidence | null>(null);
  const [datError, setDatError] = useState<string | null>(null);
  const restoreSeqRef = useRef(0);
  const reportDateWasEditedRef = useRef(false);
  const datAbortRef = useRef<AbortController | null>(null);

  const runGeneration = useRef(0);
  // Bumped when a day switch makes a restored snapshot's pending DAT evidence stale.
  const restoreDatSeqRef = useRef(0);

  const abortDatLoad = useCallback(() => {
    datAbortRef.current?.abort();
  }, []);

  const loadDatEvidenceWithTimeout = useCallback(async (date: string | null): Promise<DatEvidence> => {
    abortDatLoad();
    const controller = new AbortController();
    datAbortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), DAT_EVIDENCE_TIMEOUT_MS);
    try {
      return await loadDatEvidenceForDate(date, controller.signal);
    } finally {
      window.clearTimeout(timeoutId);
      if (datAbortRef.current === controller) {
        datAbortRef.current = null;
      }
    }
  }, [abortDatLoad]);

  useEffect(() => {
    // Storage holds about a year of cards; the dashboard shows the latest ones.
    setCards(loadGradeCards(scope).slice(0, GRADE_HISTORY_LIMIT));
  }, [scope]);

  useEffect(() => () => abortDatLoad(), [abortDatLoad]);

  const setForecastPackage = useCallback(
    (nextForecast: ForecastCycle, source: PackageSourceKind, label: string) => {
      runGeneration.current += 1;
      restoreSeqRef.current += 1; // invalidate any in-flight snapshot restore
      abortDatLoad();
      const days = daysWithData(nextForecast);
      setForecast(nextForecast);
      setPackageSource(source);
      setSourceLabel(label);
      setAvailableDays(days);
      const initialDay = days[0] ?? 1;
      const packageDate = resolvePackageReportDate(nextForecast, initialDay);
      reportDateWasEditedRef.current = false;
      setSelectedDayState(initialDay);
      setReportDateState(packageDate ?? '');
      setUseTodayState(!packageDate);
      setResult(null);
      setPhase('idle');
      setError(null);
      setDatEvidence(null);
      setDatError(null);
      dispatch(loadVerificationForecast(nextForecast));
    },
    [abortDatLoad, dispatch]
  );

  const loadFromFile = useCallback(
    async (file: File) => {
      try {
        const loaded = await loadForecastFromFile(file);
        setForecastPackage(loaded, 'file', file.name);
        addToast('Forecast package loaded. Its outlook date is ready for grading.', 'success');
      } catch (loadError) {
        const message = loadError instanceof SourceLoadError ? loadError.message : 'Failed to load that file.';
        setError(message);
        addToast(message, 'error');
      }
    },
    [addToast, setForecastPackage]
  );

  /**
   * Drops a grade run that is still loading. Its day, report date and source
   * were captured when it started, so its late result would not match the
   * inputs the user now sees. This does not abort DAT loads: the shared
   * controller may belong to a restored snapshot, and the stale run already
   * returns at its generation checks when its load settles.
   */
  const discardInFlightRun = useCallback(() => {
    runGeneration.current += 1;
    setPhase('idle');
    setProgress(null);
  }, []);

  const setReportDate = useCallback((value: string) => {
    reportDateWasEditedRef.current = true;
    discardInFlightRun();
    setReportDateState(value);
  }, [discardInFlightRun]);
  const setUseToday = useCallback((value: boolean) => {
    reportDateWasEditedRef.current = true;
    discardInFlightRun();
    setUseTodayState(value);
  }, [discardInFlightRun]);
  const setSelectedDay = useCallback((day: DayType) => {
    discardInFlightRun();
    // The switch clears the DAT evidence below, so a load still pending for the old day must not refill it.
    restoreDatSeqRef.current += 1;
    abortDatLoad();
    setSelectedDayState(day);
    if (forecast && !reportDateWasEditedRef.current) {
      const packageDate = resolvePackageReportDate(forecast, day);
      setReportDateState(packageDate ?? '');
      setUseTodayState(!packageDate);
    }
    setResult(null);
    setPhase('idle');
    setDatEvidence(null);
    setDatError(null);
  }, [abortDatLoad, discardInFlightRun, forecast]);

  const canRun =
    Boolean(forecast) &&
    phase !== 'running' &&
    hasReachedReportDate(useToday, reportDate);

  const run = useCallback(async () => {
    if (!forecast) {
      addToast('Load a forecast package first.', 'error');
      return;
    }
    if (!hasReachedReportDate(useToday, reportDate)) {
      const message = useToday
        ? 'Choose a report date or enable "use today" before grading.'
        : 'Choose a real, reached report date before grading.';
      setError(message);
      addToast(message, 'error');
      return;
    }
    const day = forecast.days[selectedDay];
    const outlooks = day?.data ?? { tornado: new Map(), wind: new Map(), hail: new Map(), categorical: new Map() };
    const effectiveDate = useToday ? null : reportDate;

    const generation = ++runGeneration.current;
    restoreSeqRef.current += 1; // invalidate any in-flight snapshot restore
    abortDatLoad();
    setPhase('running');
    setError(null);
    setDatError(null);
    setProgress({ fraction: 0, label: 'Loading SPC reports and NOAA DAT surveys…' });

    let loadedReports: StormReport[] = [];
    let loadedDatEvidence: DatEvidence | null = null;
    try {
      loadedReports = await loadReportsForDate(effectiveDate);
    } catch (loadError) {
      if (generation !== runGeneration.current) {
        return;
      }
      const message = loadError instanceof SourceLoadError ? loadError.message : 'Reports could not be loaded.';
      setError(message);
      setPhase('idle');
      setProgress(null);
      addToast(message, 'error');
      return;
    }

    // A discarded run must stop before DAT work: its abort would cancel the newer run's DAT request.
    if (generation !== runGeneration.current) {
      return;
    }

    try {
      loadedDatEvidence = await loadDatEvidenceWithTimeout(effectiveDate);
    } catch (loadError) {
      if (generation !== runGeneration.current) {
        return;
      }
      const message = loadError instanceof SourceLoadError
        ? loadError.message
        : 'NOAA DAT surveys could not be loaded.';
      setDatError(message);
      addToast('SPC grading is available; NOAA DAT surveys were unavailable.', 'info');
    }

    if (generation !== runGeneration.current) {
      return;
    }

    setReportsState(loadedReports);
    setDatEvidence(loadedDatEvidence);
    dispatch(setReports(loadedReports));
    dispatch(setVisibility(true));
    dispatch(setDate(effectiveDate ?? 'today'));

    const validation = validateGradeInputs({ outlooks, reports: loadedReports });
    if (!validation.valid) {
      if (generation !== runGeneration.current) {
        return;
      }
      setError(validation.reason ?? 'Inputs are invalid.');
      setPhase('idle');
      setProgress(null);
      addToast(validation.reason ?? 'Inputs are invalid for grading.', 'error');
      return;
    }

    const pkg = await runForecastGrade(
      { outlooks, reports: loadedReports, datEvidence: loadedDatEvidence ?? undefined },
      (nextProgress) => {
        if (generation === runGeneration.current) {
          setProgress(nextProgress);
        }
      },
    );
    if (generation !== runGeneration.current) {
      return;
    }
    setResult(pkg);
    setPhase('complete');

    const firstProduct = pkg.products.find((product) => product.applicable)?.product ?? 'tornado';
    setActiveProduct(firstProduct);
    setActiveMapLayer('categorical');

    if (scope) {
      const hasSnapshot = tierHasSnapshots(tier);
      const sourceSuffix = loadedDatEvidence ? ' + DAT' : '';
      const card = buildGradeCard(pkg, {
        reportDate: effectiveDate,
        sourceLabel: sourceLabel || `${packageSource === 'cloud' ? 'Cloud + SPC' : 'File + SPC'}${sourceSuffix}`,
        hasSnapshot,
      });
      let snapshot: GradeSnapshot | undefined;
      if (hasSnapshot) {
        try {
          snapshot = {
            card,
            package: pkg,
            forecast: serializeForecast(forecast, { center: [-98, 39], zoom: 4 }),
            reportDate: effectiveDate,
          };
        } catch {
          snapshot = undefined;
        }
      }
      setCards(recordGradeResult({ scope, card, snapshot }));
    }
  }, [abortDatLoad, addToast, dispatch, forecast, loadDatEvidenceWithTimeout, packageSource, reportDate, scope, selectedDay, sourceLabel, tier, useToday]);

  const reset = useCallback(() => {
    restoreSeqRef.current += 1;
    runGeneration.current += 1;
    abortDatLoad();
    setForecast(null);
    setPackageSource(null);
    setSourceLabel('');
    setAvailableDays([]);
    setSelectedDayState(1);
    setResult(null);
    setPhase('idle');
    setProgress(null);
    setError(null);
    setReportsState([]);
    setDatEvidence(null);
    setDatError(null);
    dispatch(clearVerificationForecast());
    dispatch(clearReports());
  }, [abortDatLoad, dispatch]);

  const restoreCard = useCallback(
    (card: GradeCard): GradeSnapshot | null => {
      const snapshot = loadGradeSnapshot({ scope, cardId: card.id });
      if (!snapshot) {
        addToast('This grade card is trend-only and cannot reopen a full package.', 'info');
      }
      return snapshot;
    },
    [addToast, scope]
  );

  const applyGradeSnapshot = useCallback(
    (snapshot: GradeSnapshot) => {
      let restoredForecast: ForecastCycle;
      try {
        restoredForecast = resolveNativeFileContent(snapshot.forecast).forecastCycle;
      } catch {
        addToast('That grade snapshot could not be parsed.', 'error');
        return;
      }
      const restoreSeq = ++restoreSeqRef.current;
      runGeneration.current += 1; // invalidate any in-flight run()
      abortDatLoad();
      const days = daysWithData(restoredForecast);
      setForecast(restoredForecast);
      setPackageSource('file');
      setSourceLabel(snapshot.card.sourceLabel);
      setAvailableDays(days);
      setSelectedDayState(days[0] ?? 1);
      setResult(snapshot.package);
      setPhase('complete');
      setError(null);
      setProgress(null);
      setDatEvidence(null);
      setDatError(null);
      if (snapshot.reportDate) {
        setUseTodayState(false);
        setReportDateState(snapshot.reportDate);
      } else {
        setUseTodayState(true);
        setReportDateState('');
      }
      const firstProduct =
        snapshot.package.products.find((product) => product.applicable)?.product ?? 'tornado';
      setActiveProduct(firstProduct);
      setActiveMapLayer('categorical');
      dispatch(loadVerificationForecast(restoredForecast));
      loadReportsForDate(snapshot.reportDate)
        .then((loadedReports) => {
          if (restoreSeq !== restoreSeqRef.current) {
            return;
          }
          setReportsState(loadedReports);
          dispatch(setReports(loadedReports));
          // Restoring a snapshot reopens a past package with its verification evidence, so the
          // evidence must be shown even if the user hid it earlier in the session. This mirrors
          // the fresh-run path, which forces visibility on right after the reports load.
          dispatch(setVisibility(true));
          dispatch(setDate(snapshot.reportDate ?? 'today'));
        })
        .catch(() => {
          if (restoreSeq !== restoreSeqRef.current) {
            return;
          }
          setReportsState([]);
          dispatch(clearReports());
        });
      const restoreDatSeq = restoreDatSeqRef.current;
      loadDatEvidenceWithTimeout(snapshot.reportDate)
        .then((loadedDatEvidence) => {
          if (restoreSeq !== restoreSeqRef.current || restoreDatSeq !== restoreDatSeqRef.current) {
            return;
          }
          setDatEvidence(loadedDatEvidence);
        })
        .catch((loadError) => {
          if (restoreSeq !== restoreSeqRef.current || restoreDatSeq !== restoreDatSeqRef.current) {
            return;
          }
          setDatEvidence(null);
          setDatError(loadError instanceof SourceLoadError ? loadError.message : 'NOAA DAT surveys could not be loaded.');
        });
    },
    [abortDatLoad, addToast, dispatch, loadDatEvidenceWithTimeout]
  );

  return useMemo<UseForecastGrade>(() => ({
    tier,
    forecast,
    packageSource,
    sourceLabel,
    availableDays,
    selectedDay,
    reportDate,
    useToday,
    activeMapLayer,
    activeProduct,
    phase,
    progress,
    result,
    error,
    cards,
    reports,
    datEvidence,
    datError,
    setForecastPackage,
    loadFromFile,
    setReportDate,
    setUseToday,
    setSelectedDay,
    setActiveMapLayer,
    setActiveProduct,
    run,
    reset,
    restoreCard,
    applyGradeSnapshot,
    canRun,
  }), [
    tier,
    forecast,
    packageSource,
    sourceLabel,
    availableDays,
    selectedDay,
    reportDate,
    useToday,
    activeMapLayer,
    activeProduct,
    phase,
    progress,
    result,
    error,
    cards,
    reports,
    datEvidence,
    datError,
    setForecastPackage,
    loadFromFile,
    setReportDate,
    setUseToday,
    setSelectedDay,
    setActiveMapLayer,
    setActiveProduct,
    run,
    reset,
    restoreCard,
    applyGradeSnapshot,
    canRun,
  ]);
};

export { FORECAST_GRADE_FORMULA_VERSION };
