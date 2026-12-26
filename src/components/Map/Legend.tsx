/**
 * File: src/components/Map/Legend.tsx
 * Purpose: Renders the forecast map legend and translates layer metadata into user-facing labels.
 */

// skipcq: JS-W1028
/**
 * Forecast-map legend boundary: this component translates active outlook,
 * custom-layer, and storm-report selections into the visual legend shown
 * beside the map. It owns legend presentation and filters, not map geometry.
 */
import React from 'react';
import { useSelector } from 'react-redux';
import { RootState } from '../../store';
import { colorMappings, getCategoricalRiskDisplayName } from '../../utils/outlookUtils';
import { CategoricalRiskLevel } from '../../types/outlooks';
import './Legend.css';
import type { ReportType } from '../../types/stormReports';
import { STORM_REPORT_COLORS } from '../../utils/stormReportColors';
import CustomLegend, { useCustomLegendMode } from './CustomLegend';

type LegendOutlookType = 'categorical' | 'tornado' | 'wind' | 'hail' | 'totalSevere' | 'day4-8';

const DEFAULT_REPORT_FILTERS = { tornado: true, wind: true, hail: true };

interface LegendProps {
  activeOutlookType?: LegendOutlookType;
  desktopOpen?: boolean;
  mobileOpen?: boolean;
  showReportLegend?: boolean;
}

// Optimized: Memoized to prevent re-renders when parent re-renders
const Legend: React.FC<LegendProps> = React.memo(({
  activeOutlookType: activeOutlookTypeOverride,
  desktopOpen = true,
  mobileOpen = false,
  showReportLegend = false,
}) => {
  // Optimized: Select only activeOutlookType to avoid re-rendering on other drawing state changes (like activeProbability)
  const storeActiveOutlookType = useSelector((state: RootState) => state.forecast.drawingState.activeOutlookType);
  const darkMode = useSelector((state: RootState) => state.theme.darkMode);
  const reportsVisible = useSelector((state: RootState) => showReportLegend && (state.stormReports?.visible ?? false));
  const reportFilters = useSelector((state: RootState) => showReportLegend
    ? state.stormReports?.filterByType ?? DEFAULT_REPORT_FILTERS
    : DEFAULT_REPORT_FILTERS);
  const activeOutlookType = activeOutlookTypeOverride || storeActiveOutlookType;
  const customMode = useCustomLegendMode(activeOutlookTypeOverride);

  /** Renders the categorical legend swatches using the released opaque map treatment. */
  const renderCategoricalLegend = () => (
    <>
      <h4 id="legend-title">Categorical Risk Levels</h4>
      <div className="legend-items" role="list" aria-labelledby="legend-title">
        {(['HIGH', 'MDT', 'ENH', 'SLGT', 'MRGL', 'TSTM'] as const).map(risk => (
          <div key={risk} className="legend-item" role="listitem">
            <div 
              className="legend-color" 
              style={{ backgroundColor: colorMappings.categorical[risk], opacity: 1 }}
              role="img"
              aria-label={`Color for ${getCategoricalRiskDisplayName(risk as CategoricalRiskLevel)}`}
            />
            <span>{getCategoricalRiskDisplayName(risk as CategoricalRiskLevel)}</span>
          </div>
        ))}
      </div>
    </>
  );

  /** Renders probabilistic legend entries, including inline SVG hatch previews for CIG layers. */
  // @codescene(disable:"Complex Method")
  const renderProbabilisticLegend = () => {
    let probabilities: string[] = [];
    let colorMap: Record<string, string> = {};

    if (activeOutlookType === 'tornado') {
      probabilities = ['2%', '5%', '10%', '15%', '30%', '45%', '60%', 'CIG1', 'CIG2', 'CIG3'];
      colorMap = colorMappings.tornado;
    } else if (activeOutlookType === 'wind') {
      probabilities = ['5%', '15%', '30%', '45%', '60%', '75%', '90%', 'CIG1', 'CIG2', 'CIG3'];
      colorMap = colorMappings.wind;
    } else if (activeOutlookType === 'hail') {
      probabilities = ['5%', '15%', '30%', '45%', '60%', 'CIG1', 'CIG2'];
      colorMap = colorMappings.hail;
    } else if (activeOutlookType === 'totalSevere') {
      probabilities = ['5%', '15%', '30%', '45%', '60%', 'CIG1', 'CIG2'];
      colorMap = colorMappings.totalSevere;
    } else if (activeOutlookType === 'day4-8') {
      probabilities = ['15%', '30%'];
      colorMap = colorMappings['day4-8'];
    }

    return (
      <>
        <h4 id="legend-title">
          {activeOutlookType === 'totalSevere' ? 'TotalSevere' : 
           activeOutlookType === 'day4-8' ? 'Day4-8' :
           activeOutlookType.charAt(0).toUpperCase() + activeOutlookType.slice(1)} Probabilities
        </h4>
        <div className="legend-items" role="list" aria-labelledby="legend-title">
          {probabilities.map(prob => {
            const isCig = prob.startsWith('CIG');
            const label = isCig ? `${prob} (Hatching)` : prob;

            return (
              <div key={prob} className="legend-item" role="listitem">
                {isCig ? (
                  <div
                    className="legend-color legend-hatch-color"
                    role="img"
                    aria-label={`Legend for ${label}`}
                    style={{
                      border: darkMode ? '1px solid rgba(255,255,255,0.55)' : '1px solid rgba(0,0,0,0.4)',
                      backgroundColor: darkMode ? '#3a3a3a' : '#d9d9d9',
                      backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect width="24" height="24" fill="${darkMode ? '#3a3a3a' : '#d9d9d9'}"/><g fill="none" stroke="${darkMode ? '#f5f5f5' : '#111'}" stroke-width="1.2">${(prob === 'CIG1' ? [-20, -10, 0, 10, 20].flatMap((offset) => [0, 8, 16, 24].map((y) => `<path d="M${offset + y} ${y}l4 4"/>`)) : [-20, -10, 0, 10, 20].flatMap((offset) => [`<path d="M${offset} 0l24 24"/>`, ...(prob === 'CIG3' ? [`<path d="M${offset} 24l24-24"/>`] : [])])).join('')}</g></svg>`) }")`,
                    }}
                  />
                ) : (
                  <div
                    className="legend-color"
                    style={{ backgroundColor: colorMap[prob] }}
                    role="img"
                    aria-label={`Legend for ${label}`}
                  />
                )}
                <span>{label}</span>
              </div>
            );
          })}
        </div>
      </>
    );
  };

  /** Renders the visible SPC report types in the map legend. */
  const renderReportLegend = () => {
    if (!reportsVisible) {
      return null;
    }
    const reports: ReadonlyArray<readonly [ReportType, string]> = [
      ['tornado', 'Tornado'],
      ['wind', 'Wind'],
      ['hail', 'Hail'],
    ];
    return (
      <div className="legend-reports" aria-labelledby="reports-legend-title">
        <h4 id="reports-legend-title">Reports visible</h4>
        <div className="legend-items" role="list">
          {reports.filter(([type]) => reportFilters[type]).map(([type, label]) => (
            <div key={type} className="legend-item" role="listitem">
              <span
                className="legend-report-dot"
                role="img"
                aria-label={`${label} report color`}
                style={{ backgroundColor: STORM_REPORT_COLORS[type] }}
              />
              <span>{label}</span>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div
      id="map-legend"
      className={`map-legend ${desktopOpen ? '' : 'map-legend--desktop-hidden'} ${mobileOpen ? 'map-legend--mobile-open' : ''}`}
      role="complementary"
      aria-label="Map Legend"
      translate="no"
    >
      {customMode ? <CustomLegend /> : activeOutlookType === 'categorical' ? renderCategoricalLegend() : renderProbabilisticLegend()}
      {renderReportLegend()}
    </div>
  );
});

Legend.displayName = 'Legend';

export default Legend;
