/**
 * Modals for Winter: Save/JSON/Cloud (including lapsed-account behavior) and
 * Map Image Export with a legend built from the user's custom categories.
 */
import React, { useEffect, useState } from 'react';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { getWinterUnitSuffix } from './winterPersistence';
import type {
  WinterForecastState,
  WinterLayer,
  WinterSubscriptionState,
  WinterWindow,
} from './winterTypes';

export interface WinterSaveModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: WinterForecastState;
  autosaveLabel: string;
  onDownloadJson: () => void;
  onImportJson: (file: File) => void;
  onResetEmpty: () => void;
  onLoadSample: () => void;
  onChangeSubscription: (sub: WinterSubscriptionState) => void;
  onSaveToCloud: (name: string) => void;
  onOpenCloudForecast: (id: string) => void;
  onDeleteCloudForecast: (id: string) => void;
}

export const WinterSaveModal: React.FC<WinterSaveModalProps> = ({
  open,
  onOpenChange,
  state,
  autosaveLabel,
  onDownloadJson,
  onImportJson,
  onResetEmpty,
  onLoadSample,
  onChangeSubscription,
  onSaveToCloud,
  onOpenCloudForecast,
  onDeleteCloudForecast,
}) => {
  const [cloudTitle, setCloudTitle] = useState('Midwest–Northeast Winter Storm');
  const isLapsed = state.subscriptionState === 'lapsed';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Save, JSON &amp; Cloud</DialogTitle>
          <DialogDescription>
            Local autosave runs automatically ({autosaveLabel}). Export JSON anytime, or manage cloud saves.
          </DialogDescription>
        </DialogHeader>

        <div className="winter-modal-stack">
          <section className="winter-modal-card">
            <h3>JSON &amp; Session</h3>
            <div className="winter-modal-row">
              <Button type="button" size="sm" onClick={onDownloadJson}>Download .json</Button>
              <label className="winter-file-btn">
                <span>Import .json</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) onImportJson(file);
                  }}
                />
              </label>
              <Button type="button" variant="outline" size="sm" onClick={onLoadSample}>Load sample storm</Button>
              <Button type="button" variant="outline" size="sm" onClick={onResetEmpty}>Empty first-visit</Button>
            </div>
          </section>

          <section className="winter-modal-card">
            <div className="winter-modal-card__head">
              <h3>Cloud library (Premium)</h3>
              <div className="winter-segments" role="group" aria-label="Account status">
                <button
                  type="button"
                  className="winter-segment"
                  aria-pressed={!isLapsed}
                  onClick={() => onChangeSubscription('active')}
                >
                  Active
                </button>
                <button
                  type="button"
                  className="winter-segment"
                  aria-pressed={isLapsed}
                  onClick={() => onChangeSubscription('lapsed')}
                >
                  Lapsed
                </button>
              </div>
            </div>

            <p className={`winter-cloud-banner${isLapsed ? ' is-lapsed' : ''}`} role="status">
              {isLapsed
                ? 'Premium lapsed: new cloud saves are paused, but you can still open, export JSON, and delete your saved forecasts.'
                : 'Premium active: cloud saves sync across devices (prototype local state).'}
            </p>

            <div className="winter-modal-row">
              <input
                type="text"
                className="winter-modal-input"
                value={cloudTitle}
                aria-label="Cloud forecast title"
                onChange={(e) => setCloudTitle(e.target.value)}
              />
              <Button
                type="button"
                size="sm"
                disabled={isLapsed || !cloudTitle.trim()}
                onClick={() => onSaveToCloud(cloudTitle.trim())}
              >
                Save to cloud
              </Button>
            </div>

            <ul className="winter-cloud-list">
              {state.cloudLibrary.length === 0 ? (
                <li className="winter-empty">No cloud forecasts saved.</li>
              ) : state.cloudLibrary.map((item) => (
                <li key={item.id} className="winter-cloud-item">
                  <div className="winter-cloud-item__meta">
                    <strong>{item.name}</strong>
                    <span>{item.updatedAt}</span>
                  </div>
                  <div className="winter-cloud-item__actions">
                    <Button type="button" variant="outline" size="sm" onClick={() => onOpenCloudForecast(item.id)}>
                      Open
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={onDownloadJson}>
                      Export
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => onDeleteCloudForecast(item.id)}>
                      Delete
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export interface WinterExportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeWindow: WinterWindow | null;
  activeLayer: WinterLayer | null;
  units: WinterForecastState['units'];
  captureMapCanvas: () => HTMLCanvasElement | null;
}

const buildCompositedExportCanvas = (
  mapCanvas: HTMLCanvasElement,
  title: string,
  activeWindow: WinterWindow | null,
  activeLayer: WinterLayer | null,
  units: WinterForecastState['units'],
): HTMLCanvasElement => {
  const out = document.createElement('canvas');
  const w = Math.max(800, mapCanvas.width);
  const h = Math.max(520, mapCanvas.height);
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d');
  if (!ctx) return out;

  ctx.drawImage(mapCanvas, 0, 0, w, h);

  // Top title bar
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.fillRect(0, 0, w, 46);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 17px system-ui, sans-serif';
  ctx.fillText(title || 'Winter Forecast', 16, 29);

  if (activeWindow) {
    ctx.fillStyle = '#93c5fd';
    ctx.font = '600 12px monospace';
    const meta = `${activeWindow.kind.toUpperCase()} · ${activeWindow.span}`;
    const width = ctx.measureText(meta).width;
    ctx.fillText(meta, w - width - 16, 28);
  }

  // Custom category legend card
  if (activeLayer && activeLayer.categories.length > 0) {
    const suffix = getWinterUnitSuffix(activeLayer, units);
    const boxW = 240;
    const boxH = 42 + activeLayer.categories.length * 24;
    const boxX = 16;
    const boxY = h - boxH - 40;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText(activeLayer.name, boxX + 12, boxY + 23);

    activeLayer.categories.forEach((cat, idx) => {
      const rowY = boxY + 34 + idx * 24;
      ctx.fillStyle = cat.color;
      ctx.fillRect(boxX + 12, rowY, 16, 14);
      ctx.strokeStyle = 'rgba(15,23,42,0.25)';
      ctx.strokeRect(boxX + 12, rowY, 16, 14);

      ctx.fillStyle = '#0f172a';
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.fillText(cat.label, boxX + 36, rowY + 11);

      const rangeText = `${cat.min || '–'}–${cat.max || '–'} ${suffix}`;
      ctx.fillStyle = '#475569';
      ctx.font = '500 11px monospace';
      const rw = ctx.measureText(rangeText).width;
      ctx.fillText(rangeText, boxX + boxW - rw - 12, rowY + 11);
    });
  }

  // Footer
  ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
  ctx.fillRect(0, h - 26, w, 26);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 11px system-ui, sans-serif';
  const footer = 'GFC WINTER · UNOFFICIAL FORECAST — NOT FOR SAFETY DECISIONS';
  const fw = ctx.measureText(footer).width;
  ctx.fillText(footer, (w - fw) / 2, h - 9);

  return out;
};

export const WinterExportModal: React.FC<WinterExportModalProps> = ({
  open,
  onOpenChange,
  activeWindow,
  activeLayer,
  units,
  captureMapCanvas,
}) => {
  const [title, setTitle] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle(activeWindow ? `Winter Forecast — ${activeWindow.name}` : 'Winter Forecast');
  }, [open, activeWindow]);

  useEffect(() => {
    if (!open) return;
    const raw = captureMapCanvas();
    if (!raw) {
      setPreviewUrl(null);
      return;
    }
    const composited = buildCompositedExportCanvas(raw, title, activeWindow, activeLayer, units);
    try {
      setPreviewUrl(composited.toDataURL('image/png'));
    } catch {
      setPreviewUrl(null);
    }
  }, [open, title, activeWindow, activeLayer, units, captureMapCanvas]);

  const downloadPng = (): void => {
    const raw = captureMapCanvas();
    if (!raw) return;
    const composited = buildCompositedExportCanvas(raw, title, activeWindow, activeLayer, units);
    composited.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'gfc-winter-forecast.png';
      link.click();
      URL.revokeObjectURL(url);
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Export Map Image</DialogTitle>
          <DialogDescription>
            Exports the current map view with a legend built from your custom categories.
          </DialogDescription>
        </DialogHeader>

        <div className="winter-modal-stack">
          <label className="winter-field">
            <span>Graphic title</span>
            <input
              type="text"
              className="winter-modal-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>

          <div className="winter-export-preview">
            {previewUrl ? (
              <img src={previewUrl} alt="Exported Winter forecast preview" />
            ) : (
              <div className="winter-export-fallback">
                <strong>{title || 'Winter Forecast'}</strong>
                <span>{activeWindow ? `${activeWindow.name} (${activeWindow.span})` : 'No window selected'}</span>
                {activeLayer ? (
                  <div className="winter-export-fallback__legend">
                    {activeLayer.categories.map((cat) => (
                      <span key={cat.id} className="winter-compare-chip">
                        <i style={{ backgroundColor: cat.color }} aria-hidden="true" />
                        {cat.label} ({cat.min || '–'}–{cat.max || '–'} {getWinterUnitSuffix(activeLayer, units)})
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            )}
          </div>

          <div className="winter-inline-form__foot">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
            <Button type="button" onClick={downloadPng}>Download PNG</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
