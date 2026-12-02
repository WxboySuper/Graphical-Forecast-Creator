import React, { useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import type { SeasonReportSummary } from '../../utils/seasonReport';
import { captureContainer, downloadDataUrl } from '../../utils/exportUtils';
import { useModalFocusTrap } from '../../hooks/useModalFocusTrap';
import './SeasonReportDialog.css';

interface SeasonReportDialogProps {
  summary: SeasonReportSummary;
  onClose: () => void;
}

const dateLabel = (value: string): string => new Date(`${value}T00:00:00Z`).toLocaleDateString('en-US', {
  month: 'short', day: 'numeric', timeZone: 'UTC',
});

const SeasonReportDialog: React.FC<SeasonReportDialogProps> = ({ summary, onClose }) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const { setModalRef } = useModalFocusTrap({ active: true, onClose });

  const handleExport = async () => {
    if (!cardRef.current || exporting) return;
    setExporting(true);
    setExportError(false);
    try {
      const dataUrl = await captureContainer(cardRef.current, { width: 360, height: 450 });
      downloadDataUrl(dataUrl, `gfc-year-in-forecasting-${summary.year}.png`);
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="season-report-overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="season-report-dialog" role="dialog" aria-modal="true" aria-labelledby="season-report-dialog-title" ref={setModalRef}>
        <header className="season-report-dialog__header">
          <div>
            <h2 id="season-report-dialog-title">Year in Forecasting</h2>
            <p>Preview your local season report before exporting.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close year report"><X size={20} /></button>
        </header>
        <div className="season-report-dialog__preview">
          <div className="season-report-card" ref={cardRef}>
            <div className="season-report-card__topline">UNOFFICIAL · YOUR SEASON</div>
            <div className="season-report-card__title">Year in<br />Forecasting</div>
            <div className="season-report-card__period">
              {dateLabel(`${summary.year}-01-01`)} – {dateLabel(summary.throughDate)}, {summary.year}
            </div>
            {summary.forecastCount > 0 ? (
              <>
                <div className="season-report-card__stats">
                  <div><strong>{summary.forecastCount}</strong><span>saved forecasts</span></div>
                  <div><strong>{summary.forecastDays}</strong><span>forecast days</span></div>
                  <div><strong>{summary.outlookCount}</strong><span>outlooks</span></div>
                </div>
                <div className="season-report-card__hazards">
                  <span className="season-report-card__eyebrow">HAZARDS COVERED</span>
                  {summary.hazards.length > 0
                    ? summary.hazards.map((hazard) => <span key={hazard.key}>{hazard.label}</span>)
                    : <span>No outlooks in saved forecasts yet</span>}
                </div>
              </>
            ) : (
              <div className="season-report-card__empty">
                <strong>Your season is just getting started.</strong>
                <span>No saved forecasts are available for this period on this device.</span>
              </div>
            )}
            <div className="season-report-card__footer">Based on saved severe cycle history on this device</div>
          </div>
        </div>
        <p className="season-report-dialog__note">The report uses saved severe cycle history available on this device. Only summary totals appear in the PNG; forecast names, locations, and other details stay private.</p>
        {exportError ? <p role="alert" className="season-report-dialog__note">Could not prepare the PNG. Please try again.</p> : null}
        <footer className="season-report-dialog__actions">
          <button type="button" className="season-report-cancel" onClick={onClose}>Close</button>
          <button type="button" className="season-report-export" onClick={handleExport} disabled={exporting || summary.forecastCount === 0}>
            <Download size={16} /> {exporting ? 'Preparing PNG…' : 'Export PNG'}
          </button>
        </footer>
      </section>
    </div>
  );
};

export default SeasonReportDialog;
