/**
 * Pure derivations for the Year in Forecasting prototype.
 * Every number on screen comes from here, so the title rules and the scene
 * list stay testable apart from rendering.
 */
import { CONVECTIVE_WINDOW, type Hazard, type YearInForecastingData } from './fixture';

export type SceneId = 'cover' | 'volume' | 'guess' | 'rhythm' | 'map' | 'best-day' | 'title' | 'card';

/**
 * Scenes in playing order. A scene exists only when the data behind it
 * exists, so sparse records drop the guess, map, and best-day scenes
 * instead of showing zeroes in their place.
 */
export const buildSceneIds = (data: YearInForecastingData): SceneId[] => {
  const scenes: SceneId[] = ['cover', 'volume'];
  if (data.hazardMix && data.hazardMix.length > 0) {
    scenes.push('guess');
  }
  scenes.push('rhythm');
  if (data.focusCentres && data.focusCentres.length >= 2) {
    scenes.push('map');
  }
  if (data.gradedCount > 0 && data.bestGradedDay) {
    scenes.push('best-day');
  }
  scenes.push('title', 'card');
  return scenes;
};

/** Count of months with at least one forecast. */
export const countActiveMonths = (data: YearInForecastingData): number =>
  data.forecastsByMonth.filter((count) => count > 0).length;

/** Top hazard by share, or null when no mix was recorded. */
export const topHazard = (data: YearInForecastingData): { hazard: Hazard; share: number } | null => {
  if (!data.hazardMix || data.hazardMix.length === 0) {
    return null;
  }
  return data.hazardMix.reduce((best, entry) => (entry.share > best.share ? entry : best));
};

export interface ConvectiveBreakdown {
  windowLabel: string;
  windowForecasts: number;
  totalForecasts: number;
  /** Share of the year inside the window, or null when there are no forecasts. */
  share: number | null;
}

/** Forecasts inside the placeholder convective window (March to June). */
export const convectiveBreakdown = (data: YearInForecastingData): ConvectiveBreakdown => {
  const { startMonthIndex, endMonthIndex, label } = CONVECTIVE_WINDOW;
  const windowForecasts = data.forecastsByMonth
    .slice(startMonthIndex, endMonthIndex + 1)
    .reduce((sum, count) => sum + count, 0);
  return {
    windowLabel: label,
    windowForecasts,
    totalForecasts: data.forecasts,
    share: data.forecasts > 0 ? windowForecasts / data.forecasts : null,
  };
};

export interface FocusDrift {
  latRange: number;
  lonRange: number;
  /** Index into focusCentres of the northernmost monthly centre. */
  northmostIndex: number;
  /** Index into focusCentres of the southernmost monthly centre. */
  southmostIndex: number;
}

export const focusDrift = (data: YearInForecastingData): FocusDrift | null => {
  if (!data.focusCentres || data.focusCentres.length < 2) {
    return null;
  }
  const lats = data.focusCentres.map((centre) => centre.lat);
  const lons = data.focusCentres.map((centre) => centre.lon);
  return {
    latRange: Math.max(...lats) - Math.min(...lats),
    lonRange: Math.max(...lons) - Math.min(...lons),
    northmostIndex: lats.indexOf(Math.max(...lats)),
    southmostIndex: lats.indexOf(Math.min(...lats)),
  };
};

export interface ForecasterTitle {
  title: string;
  /** Plain-language record of the rules that fired, shown with the title. */
  rulesApplied: string[];
}

/**
 * Forecaster title rules, in the order they apply:
 * 1. Fewer than 5 forecasts reads as "First Plate". A sample that small says
 *    nothing about habit or skill, so the title claims neither.
 * 2. When one hazard makes up at least 40% of the mix, the title names that
 *    hazard. Otherwise it reads "Mixed-Hazard Plate".
 * 3. Forecasts in at least 10 months earn a "Full-Year" prefix.
 * 4. When the monthly focus centres span at least 8 degrees of latitude and
 *    the northernmost centre comes after the southernmost one, the title
 *    gains "Northbound". The reverse order gains "Southbound".
 * Nothing here claims skill. Grades are never averaged into a title, and a
 * missing grade is never treated as zero.
 */
export const pickForecasterTitle = (data: YearInForecastingData): ForecasterTitle => {
  if (data.forecasts < 5) {
    return {
      title: 'First Plate',
      rulesApplied: ['Fewer than 5 forecasts, so the title stays about starting out. Nothing here guesses at skill.'],
    };
  }

  const rulesApplied: string[] = [];
  const top = topHazard(data);
  let base = 'Mixed-Hazard Plate';
  if (top && top.share >= 0.4) {
    base = `${top.hazard[0].toUpperCase()}${top.hazard.slice(1)} Plate`;
    rulesApplied.push(
      `${top.hazard[0].toUpperCase()}${top.hazard.slice(1)} was at least 40% of the hazard mix (${Math.round(top.share * 100)}%), so the title names it.`
    );
  } else {
    rulesApplied.push('No single hazard reached 40% of the mix, so the title stays mixed.');
  }

  const activeMonths = countActiveMonths(data);
  if (activeMonths >= 10) {
    base = `Full-Year ${base}`;
    rulesApplied.push(`Forecasts landed in ${activeMonths} months, so the title says full-year.`);
  }

  let title = base;
  const drift = focusDrift(data);
  if (drift && drift.latRange >= 8) {
    if (drift.northmostIndex > drift.southmostIndex) {
      title = `${base}, Northbound`;
      rulesApplied.push(
        `Monthly focus centres spanned ${drift.latRange} degrees of latitude, reaching furthest north after the southernmost centre.`
      );
    } else if (drift.northmostIndex < drift.southmostIndex) {
      title = `${base}, Southbound`;
      rulesApplied.push(
        `Monthly focus centres spanned ${drift.latRange} degrees of latitude, reaching furthest south after the northernmost centre.`
      );
    }
  }

  return { title, rulesApplied };
};
