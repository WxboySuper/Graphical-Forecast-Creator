/**
 * Winter dialogs built from the app's shared Dialog and Button primitives:
 * Save / JSON (local autosave, import/export, and the simulated Premium cloud
 * path) and the map image export preview. Every exported map carries the
 * unofficial forecast notice.
 */
import React, { useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, CloudUpload, Download, FileDown, RotateCcw, Upload } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../ui/dialog';
import { MAX_WINTER_TITLE_LENGTH } from '../../../utils/winterValidation';
import { Button } from '../../ui/button';
import {
  WINTER_UNOFFICIAL_NOTICE,
  buildWinterExportSvg,
  downloadBlob,
  downloadJsonExport,
  downloadSvgExport,
  renderWinterExportPng,
} from './winterExport';
import type { WinterSaveStatus } from './useWinterForecast';
import type { WinterCloudState, WinterForecastDoc, WinterNotify } from './winterTypes';

export interface WinterSaveDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  doc: WinterForecastDoc;
  updateDoc: (updater: (previous: WinterForecastDoc) => WinterForecastDoc) => WinterForecastDoc;
  saveStatus: WinterSaveStatus;
  lastSaved: Date;
  cloudState: WinterCloudState;
  onSaveToCloud: () => void;
  onExportJson: () => void;
  onImportJsonText: (text: string) => void;
  onNewBlank: () => void;
  onLoadSample: () => void;
  notify: WinterNotify;
}

// skipcq: JS-D1001
// @codescene(disable:"Complex Method", disable:"Large Method")
// skipcq: JS-D1001
export const WinterSaveDialog: React.FC<WinterSaveDialogProps> = ({
  open,
  onOpenChange,
  doc,
  updateDoc,
  saveStatus,
  lastSaved,
  cloudState,
  onSaveToCloud,
  onExportJson,
  onImportJsonText,
  onNewBlank,
  onLoadSample,
  notify,
}) => {
  const importInputRef = useRef<HTMLInputElement>(null);
  const title = doc.title.trim() || 'Untitled winter forecast';
  const savedTime = lastSaved?.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) ?? 'just now';

  // skipcq: JS-D1001
  const handleImportFile = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      onImportJsonText(String(reader.result ?? ''));
      if (importInputRef.current) importInputRef.current.value = '';
    };
    reader.onerror = () => {
      notify('Could not read that file.', 'error');
      if (importInputRef.current) importInputRef.current.value = '';
    };
    reader.readAsText(file);
  };

  // skipcq: JS-0415
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="winter-dialog">
        <DialogHeader>
          <DialogTitle className="winter-dialog__title">Save, JSON &amp; Export</DialogTitle>
          <DialogDescription>
            Local autosave runs on this device. Export JSON anytime, or manage Premium cloud saves.
          </DialogDescription>
        </DialogHeader>

        <div className="winter-dialog__body">
          <section className="winter-dialog__section" aria-label="Local autosave">
            <div className={`winter-save-state${saveStatus === 'saving' ? ' is-saving' : ''}${saveStatus === 'error' ? ' is-error' : ''}`} role="status">
              <span className="winter-save-state__dot" aria-hidden="true" />
              <span>
                {saveStatus === 'saving' && 'Saving locally…'}
                {saveStatus === 'error' && 'Local save failed — export your JSON to keep your work.'}
                {saveStatus === 'saved' && `Autosaved locally · ${savedTime}`}
              </span>
            </div>
            <div className="winter-action-row">
              <Button type="button" variant="outline" size="sm" onClick={onNewBlank}>
                <RotateCcw className="h-4 w-4" aria-hidden="true" /> New blank forecast
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={onLoadSample}>
                <Upload className="h-4 w-4" aria-hidden="true" /> Load the sample storm
              </Button>
            </div>
          </section>

          <section className="winter-dialog__section" aria-label="Forecast file">
            <label className="winter-field">
              <span>Forecast title</span>
              <input
                type="text"
                value={doc.title}
                maxLength={MAX_WINTER_TITLE_LENGTH}
                placeholder="Untitled winter forecast"
                onChange={(event) => {
                  const nextTitle = event.target.value;
                  updateDoc((previous) => ({ ...previous, title: nextTitle }));
                }}
              />
            </label>
            <div className="winter-action-row">
              <Button type="button" variant="outline" size="sm" onClick={onExportJson}>
                <FileDown className="h-4 w-4" aria-hidden="true" /> Export JSON
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => importInputRef.current?.click()}>
                <Upload className="h-4 w-4" aria-hidden="true" /> Import JSON
              </Button>
              <input
                ref={importInputRef}
                type="file"
                accept="application/json,.json"
                className="winter-sr-only"
                aria-label="Import Winter forecast JSON"
                onChange={handleImportFile}
              />
            </div>
            <p className="winter-section__hint">
              JSON exports include the notice: <strong>{WINTER_UNOFFICIAL_NOTICE}</strong>.
            </p>
          </section>

          <section className="winter-dialog__section" aria-label="Cloud save">
            <div className="winter-dialog__section-head">
              <h3 className="winter-dialog__section-title">
                Cloud save <span className="winter-premium-pill">Premium</span>
              </h3>
            </div>

            {cloudState.plan === 'active' ? (
              <>
                <div className="winter-state-card winter-state-card--success">
                  <div className="winter-state-card__title"><CheckCircle2 aria-hidden="true" /> Premium cloud save is on</div>
                  <p>Cloud copy: <strong>{title}</strong></p>
                  <p className="winter-state-card__meta">Last cloud save: {cloudState.lastCloudSave ?? 'not saved to the cloud yet'}</p>
                </div>
                <div className="winter-dialog__actions">
                  <Button type="button" size="sm" disabled={cloudState.saving} onClick={onSaveToCloud}>
                    <CloudUpload className="h-4 w-4" aria-hidden="true" /> {cloudState.saving ? 'Saving…' : 'Save now to cloud'}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <div className="winter-state-card winter-state-card--warning">
                  <div className="winter-state-card__title">
                    <AlertTriangle aria-hidden="true" /> {cloudState.plan === 'lapsed' ? 'Your Premium cloud save has lapsed' : 'Cloud save needs Premium'}
                  </div>
                  <p>
                    {cloudState.plan === 'lapsed'
                      ? 'Open, export, and delete your cloud copies from the Cloud Library. Saving to the cloud resumes if Premium is active again.'
                      : 'Upgrade to Premium to save this forecast to the cloud. It still autosaves on this device.'}
                  </p>
                </div>
                <div className="winter-dialog__actions">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onExportJson();
                      notify('Exported winter-forecast.json', 'success');
                    }}
                  >
                    <Download className="h-4 w-4" aria-hidden="true" /> Export JSON
                  </Button>
                </div>
              </>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export interface WinterExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  doc: WinterForecastDoc;
  notify: WinterNotify;
  onExported?: (format: 'svg' | 'png') => void;
}

// skipcq: JS-D1001
export const WinterExportDialog: React.FC<WinterExportDialogProps> = ({ open, onOpenChange, doc, notify, onExported }) => {
  const [exporting, setExporting] = useState(false);
  const svg = open ? buildWinterExportSvg(doc) : '';
  const previewSrc = svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : '';

  // skipcq: JS-D1001
  const downloadSvg = (): void => {
    try {
      downloadSvgExport(doc);
      onExported?.('svg');
      notify('Downloaded winter-forecast-map.svg (unofficial forecast notice included)', 'success');
    } catch {
      notify('SVG export failed. Try again or export JSON to keep your work.', 'error');
    }
  };

  // skipcq: JS-D1001
  const downloadPng = (): void => {
    if (exporting) return;
    setExporting(true);
    try {
      const markup = buildWinterExportSvg(doc);
      renderWinterExportPng(markup)
        .then((blob) => {
          downloadBlob('winter-forecast-map.png', blob);
          onExported?.('png');
          notify('Downloaded winter-forecast-map.png (unofficial forecast notice included)', 'success');
        })
        .catch(() => {
          notify('PNG export failed. Try downloading SVG instead.', 'error');
        })
        .finally(() => setExporting(false));
    } catch {
      setExporting(false);
      notify('PNG export failed. Try downloading SVG instead.', 'error');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="winter-dialog winter-dialog--wide">
        <DialogHeader>
          <DialogTitle className="winter-dialog__title">Export map image</DialogTitle>
          <DialogDescription>
            PNG or SVG of the active window, with a legend built from your categories and the unofficial forecast notice.
          </DialogDescription>
        </DialogHeader>
        {/* skipcq: JS-0415 */}
        <p className="winter-export-notice" role="note">{WINTER_UNOFFICIAL_NOTICE}</p>
        <div className="winter-export-preview">
          {previewSrc ? <img className="winter-export-preview__image" src={previewSrc} alt="Exported winter forecast map" /> : null}
        </div>
        <p className="winter-section__hint">
          The legend lists every visible layer and its categories, including your labels, colors, and ranges. Hidden layers are left out.
        </p>
        <div className="winter-dialog__actions">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
          <Button type="button" variant="outline" onClick={downloadSvg}>Download SVG</Button>
          <Button type="button" onClick={downloadPng} disabled={exporting}>{exporting ? 'Rendering PNG…' : 'Download PNG'}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

/** Re-export helper for callers that only need a JSON download. */
export { downloadJsonExport };
