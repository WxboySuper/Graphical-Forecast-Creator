/** File rail tab: local autosave state, JSON import/export, simulated cloud, and image export. */
import React, { useRef } from 'react';
import {
  Cloud,
  Crown,
  Download,
  FileDown,
  Image as ImageIcon,
  RotateCcw,
  Upload,
} from 'lucide-react';
import {
  buildJsonExport,
  downloadBlob,
  sanitizeWinterDoc,
} from '../winterModel';
import type { WinterCloudState, WinterForecastDoc } from '../winterTypes';
import type { WinterNotify } from './LayersPanel';

export interface FilePanelProps {
  doc: WinterForecastDoc;
  updateDoc: (updater: (previous: WinterForecastDoc) => WinterForecastDoc) => WinterForecastDoc;
  replaceDoc: (next: WinterForecastDoc) => void;
  saveStatus: 'saved' | 'saving';
  lastSaved: Date;
  cloudState: WinterCloudState;
  notify: WinterNotify;
  onOpenCloud: () => void;
  onOpenExport: () => void;
  onNewBlank: () => void;
  onLoadExample: () => void;
}

export const FilePanel: React.FC<FilePanelProps> = ({
  doc,
  updateDoc,
  replaceDoc,
  saveStatus,
  lastSaved,
  cloudState,
  notify,
  onOpenCloud,
  onOpenExport,
  onNewBlank,
  onLoadExample,
}) => {
  const importInputRef = useRef<HTMLInputElement>(null);

  const exportJson = (): void => {
    const payload = buildJsonExport(doc);
    downloadBlob('winter-forecast.json', new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    notify('Exported winter-forecast.json', 'success');
  };

  const handleImportFile = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as unknown;
        const sanitized = sanitizeWinterDoc(parsed);
        if (!sanitized) {
          notify('Could not import that file. Choose a Winter forecast JSON export.', 'error');
        } else {
          replaceDoc(sanitized);
          notify('Imported forecast JSON', 'success');
        }
      } catch {
        notify('Could not import that file. Choose a Winter forecast JSON export.', 'error');
      }
      if (importInputRef.current) importInputRef.current.value = '';
    };
    reader.onerror = () => {
      notify('Could not read that file.', 'error');
      if (importInputRef.current) importInputRef.current.value = '';
    };
    reader.readAsText(file);
  };

  const savedTime = lastSaved.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  return (
    <div className="winter-rail__sections">
      <section className="winter-section" aria-label="Local autosave">
        <h2 className="winter-section__title">Local autosave</h2>
        <div className={`winter-save-state${saveStatus === 'saving' ? ' is-saving' : ''}`} role="status">
          <span className="winter-save-state__dot" aria-hidden="true" />
          <span>{saveStatus === 'saving' ? 'Saving locally…' : `Autosaved locally · ${savedTime}`}</span>
        </div>
        <p className="winter-section__hint">Your forecast stays in this browser. Nothing is sent to a server.</p>
        <div className="winter-action-row">
          <button type="button" className="winter-btn winter-btn--small" onClick={onNewBlank}>
            <RotateCcw aria-hidden="true" /> New blank forecast
          </button>
          <button type="button" className="winter-btn winter-btn--small" onClick={onLoadExample}>
            <Upload aria-hidden="true" /> Load example forecast
          </button>
        </div>
      </section>

      <section className="winter-section" aria-label="Forecast file">
        <h2 className="winter-section__title">Forecast file</h2>
        <label className="winter-field">
          <span>Forecast title</span>
          <input
            type="text"
            value={doc.title}
            placeholder="Untitled winter forecast"
            onChange={(event) => {
              const title = event.target.value;
              updateDoc((previous) => ({ ...previous, title }));
            }}
          />
        </label>
        <div className="winter-action-row">
          <button type="button" className="winter-btn winter-btn--small" onClick={exportJson}>
            <FileDown aria-hidden="true" /> Export JSON
          </button>
          <button type="button" className="winter-btn winter-btn--small" onClick={() => importInputRef.current?.click()}>
            <Upload aria-hidden="true" /> Import JSON
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            className="winter-sr-only"
            aria-label="Import Winter forecast JSON"
            onChange={handleImportFile}
          />
        </div>
      </section>

      <section className="winter-section" aria-label="Cloud save">
        <div className="winter-section__head">
          <div>
            <h2 className="winter-section__title">Cloud save</h2>
            <p className="winter-section__hint">Optional Premium backup. Local autosave stays free.</p>
          </div>
          <span className="winter-premium-pill"><Crown aria-hidden="true" /> Premium</span>
        </div>
        <div className="winter-cloud-card">
          <div className="winter-cloud-card__head">
            <Cloud aria-hidden="true" />
            <span>
              {cloudState.plan === 'lapsed'
                ? (cloudState.copyExists ? 'Premium lapsed · cloud copy still available' : 'Premium lapsed · cloud copy deleted')
                : 'Premium cloud save is on'}
            </span>
          </div>
          <p className="winter-section__hint">
            {cloudState.plan === 'lapsed'
              ? 'A lapsed account can still open, export, and delete its cloud forecast.'
              : `Last cloud save: ${cloudState.lastCloudSave}`}
          </p>
          <button type="button" className="winter-btn winter-btn--small winter-btn--primary-soft" onClick={onOpenCloud}>
            <Cloud aria-hidden="true" /> Manage cloud save
          </button>
        </div>
        <p className="winter-section__hint">Prototype note: cloud backup is simulated locally in this build.</p>
      </section>

      <section className="winter-section" aria-label="Export map image">
        <h2 className="winter-section__title">Export map image</h2>
        <p className="winter-section__hint">PNG or SVG of the active window, with a legend built from your categories.</p>
        <button type="button" className="winter-btn winter-btn--small winter-btn--primary-soft" onClick={onOpenExport}>
          <ImageIcon aria-hidden="true" /> Preview and export image
        </button>
        <p className="winter-section__hint"><Download aria-hidden="true" className="winter-inline-icon" /> Downloads work offline from the browser.</p>
      </section>
    </div>
  );
};

export default FilePanel;
