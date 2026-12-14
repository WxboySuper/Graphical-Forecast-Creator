/**
 * Winter dialogs built from the app's shared Dialog and Button primitives:
 * the simulated Premium cloud-save dialog (including the lapsed account
 * path) and the map image export preview.
 */
import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, CloudUpload, Download, ExternalLink, Trash2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Button } from '../ui/button';
import { buildWinterExportSvg, downloadBlob } from './winterModel';
import type { WinterCloudState, WinterForecastDoc } from './winterTypes';
import type { WinterNotify } from './panels/LayersPanel';

export interface WinterCloudDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  doc: WinterForecastDoc;
  cloudState: WinterCloudState;
  onPlanChange: (plan: WinterCloudState['plan']) => void;
  onSaveToCloud: () => void;
  onOpenCloudCopy: () => void;
  onExportJson: () => void;
  onDeleteCloudCopy: () => void;
  notify: WinterNotify;
}

export const WinterCloudDialog: React.FC<WinterCloudDialogProps> = ({
  open,
  onOpenChange,
  doc,
  cloudState,
  onPlanChange,
  onSaveToCloud,
  onOpenCloudCopy,
  onExportJson,
  onDeleteCloudCopy,
  notify,
}) => {
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    if (!open) setConfirmDelete(false);
  }, [open]);

  const isLapsed = cloudState.plan === 'lapsed';
  const title = doc.title.trim() || 'Untitled winter forecast';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="winter-dialog">
        <DialogHeader>
          <DialogTitle className="winter-dialog__title">
            Cloud save <span className="winter-premium-pill">Premium</span>
          </DialogTitle>
          <DialogDescription>
            Cloud backups are a Premium feature. Local autosave stays free.
          </DialogDescription>
        </DialogHeader>

        <div className="winter-dialog__body">
          <div className="winter-segments" role="group" aria-label="Preview account state">
            <button
              type="button"
              className="winter-segment"
              aria-pressed={!isLapsed}
              onClick={() => { setConfirmDelete(false); onPlanChange('active'); }}
            >
              Premium active
            </button>
            <button
              type="button"
              className="winter-segment"
              aria-pressed={isLapsed}
              onClick={() => { setConfirmDelete(false); onPlanChange('lapsed'); }}
            >
              Lapsed account
            </button>
          </div>
          <p className="winter-section__hint">Prototype control: preview both account states. No cloud request is sent.</p>

          {!isLapsed ? (
            <>
              <div className="winter-state-card winter-state-card--success">
                <div className="winter-state-card__title"><CheckCircle2 aria-hidden="true" /> Premium cloud save is on</div>
                <p>Cloud copy: <strong>{title}</strong></p>
                <p className="winter-state-card__meta">Last cloud save: {cloudState.lastCloudSave}{cloudState.copyExists ? '' : ' · copy deleted'}</p>
              </div>
              <div className="winter-dialog__actions">
                <Button
                  type="button"
                  onClick={() => {
                    setConfirmDelete(false);
                    onSaveToCloud();
                  }}
                >
                  <CloudUpload className="h-4 w-4" aria-hidden="true" /> Save now to cloud
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="winter-state-card winter-state-card--warning">
                <div className="winter-state-card__title"><AlertTriangle aria-hidden="true" /> Your Premium cloud save has lapsed</div>
                <p>You can still open, export, and delete this cloud forecast. Saving new edits to the cloud resumes if Premium is active again.</p>
              </div>
              <div className="winter-cloud-copy-row">
                <div>
                  <strong>{title}</strong>
                  <span>{cloudState.copyExists ? 'Cloud copy available' : 'Cloud copy deleted'}</span>
                </div>
              </div>
              {confirmDelete ? (
                <div className="winter-confirm-box">
                  <p>Delete the cloud copy? This cannot be undone. Your local forecast stays on this device.</p>
                  <div className="winter-dialog__actions">
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={() => {
                        setConfirmDelete(false);
                        onDeleteCloudCopy();
                      }}
                    >
                      Delete permanently
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => setConfirmDelete(false)}>
                      Keep copy
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="winter-dialog__actions winter-dialog__actions--wrap">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!cloudState.copyExists}
                    onClick={() => {
                      onOpenCloudCopy();
                      onOpenChange(false);
                    }}
                  >
                    <ExternalLink className="h-4 w-4" aria-hidden="true" /> Open cloud copy
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      onExportJson();
                      notify('Exported winter-forecast.json', 'success');
                    }}
                  >
                    <Download className="h-4 w-4" aria-hidden="true" /> Export JSON
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="winter-btn-danger-outline"
                    disabled={!cloudState.copyExists}
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete cloud copy
                  </Button>
                </div>
              )}
            </>
          )}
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
}

export const WinterExportDialog: React.FC<WinterExportDialogProps> = ({ open, onOpenChange, doc, notify }) => {
  const [exporting, setExporting] = useState(false);
  const svg = open ? buildWinterExportSvg(doc) : '';

  const downloadSvg = (): void => {
    const markup = buildWinterExportSvg(doc);
    downloadBlob('winter-forecast-map.svg', new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }));
    notify('Downloaded winter-forecast-map.svg', 'success');
  };

  const downloadPng = (): void => {
    if (exporting) return;
    setExporting(true);
    const markup = buildWinterExportSvg(doc);
    const image = new Image();
    image.onload = () => {
      try {
        const scale = 2;
        const canvas = document.createElement('canvas');
        canvas.width = 1000 * scale;
        canvas.height = 700 * scale;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas unavailable');
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => {
          setExporting(false);
          if (blob) {
            downloadBlob('winter-forecast-map.png', blob);
            notify('Downloaded winter-forecast-map.png', 'success');
          } else {
            notify('PNG export failed. Try downloading SVG instead.', 'error');
          }
        }, 'image/png');
      } catch {
        setExporting(false);
        notify('PNG export failed. Try downloading SVG instead.', 'error');
      }
    };
    image.onerror = () => {
      setExporting(false);
      notify('PNG export failed. Try downloading SVG instead.', 'error');
    };
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="winter-dialog winter-dialog--wide">
        <DialogHeader>
          <DialogTitle className="winter-dialog__title">Export map image</DialogTitle>
          <DialogDescription>
            PNG or SVG of the active window, with a legend built from your categories.
          </DialogDescription>
        </DialogHeader>
        <div className="winter-export-preview" dangerouslySetInnerHTML={{ __html: svg }} />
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
