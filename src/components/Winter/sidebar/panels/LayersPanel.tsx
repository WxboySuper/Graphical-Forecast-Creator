// @codescene(disable:"Overall Code Complexity")
/** Layers rail tab: the layer stack plus the selected layer's custom categories. */
import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Plus, Trash2 } from 'lucide-react';
import { formatThresholds, parseThresholds } from '../../core/winterReduxModel';
import { kindLabel, layerSwatchColor, modeLabel, newId } from '../../core/winterModel';
import type {
  WinterCategory,
  WinterForecastDoc,
  WinterLayer,
  WinterLayerKind,
  WinterLayerMode,
  WinterNotify,
} from '../../core/winterTypes';
import { CategoriesSection } from './CategoriesSection';

export type { WinterNotify };

export interface LayersPanelProps {
  doc: WinterForecastDoc;
  updateDoc: (updater: (previous: WinterForecastDoc) => WinterForecastDoc) => WinterForecastDoc;
  onSelectLayer: (id: string) => void;
  notify: WinterNotify;
}

interface LayerFormState {
  editId: string | null;
  name: string;
  kind: WinterLayerKind;
  mode: WinterLayerMode;
  threshold: string;
  probabilities: string;
}

const emptyLayerForm = (): LayerFormState => ({
  editId: null,
  name: '',
  kind: 'snow',
  mode: 'categorical',
  threshold: '',
  probabilities: '',
});

const layerFormFromLayer = (layer: WinterLayer): LayerFormState => ({
  editId: layer.id,
  name: layer.name,
  kind: layer.kind,
  mode: layer.mode,
  threshold: layer.threshold,
  probabilities: layer.mode === 'probabilistic' ? formatThresholds(layer.thresholds ?? []) : '',
});

const starterColor = (kind: WinterLayerKind, mode: WinterLayerMode): string => {
  if (kind === 'ice') return mode === 'probabilistic' ? '#fb7185' : '#f9a8d4';
  return mode === 'probabilistic' ? '#818cf8' : '#38bdf8';
};

const applyFormToLayer = (layer: WinterLayer, form: LayerFormState, thresholds: number[] | undefined): WinterLayer => {
  const next: WinterLayer = { ...layer, name: form.name.trim() || layer.name, kind: form.kind, mode: form.mode, threshold: form.threshold.trim() };
  if (thresholds !== undefined) next.thresholds = thresholds;
  else delete next.thresholds;
  return next;
};

const findLayerById = (layers: WinterLayer[], layerId: string | null): WinterLayer | null => {
  const found = layers.find((layer) => layer.id === layerId);
  return found ?? null;
};

const editFormOpenFor = (open: boolean, editId: string | null): boolean => {
  if (!open) return false;
  return editId !== null;
};

const shouldCloseEditForm = (open: boolean, editId: string | null, activeLayerId: string | null): boolean => {
  if (!editFormOpenFor(open, editId)) return false;
  return editId !== activeLayerId;
};

const isMissingEditTarget = (editId: string | null, existing: WinterLayer | null): boolean => {
  if (editId === null) return false;
  return existing === null;
};

const buildLayerFromForm = (form: LayerFormState, existing: WinterLayer | null): WinterLayer => {
  const thresholds = form.mode === 'probabilistic' ? parseThresholds(form.probabilities) : undefined;
  if (existing) return applyFormToLayer(existing, form, thresholds);
  const name = form.name.trim() || (form.kind === 'ice' ? 'Ice layer' : 'Snow layer');
  const starter: WinterCategory = {
    id: newId('c'),
    label: form.mode === 'probabilistic' ? 'Low' : 'Trace',
    color: starterColor(form.kind, form.mode),
    min: 0,
    max: form.mode === 'probabilistic' ? 30 : 1,
  };
  return {
    id: newId('l'),
    name,
    kind: form.kind,
    mode: form.mode,
    threshold: form.threshold.trim(),
    ...(thresholds !== undefined ? { thresholds } : {}),
    visible: true,
    activeCategoryId: starter.id,
    categories: [starter],
  };
};

/** Renders the layer stack and the selected layer's categories. */
// @codescene(disable:"Complex Method", disable:"Large Method")
export const LayersPanel: React.FC<LayersPanelProps> = ({ doc, updateDoc, onSelectLayer, notify }) => {
  const [layerFormOpen, setLayerFormOpen] = useState(false);
  const [layerForm, setLayerForm] = useState<LayerFormState>(emptyLayerForm);
  const layerNameRef = useRef<HTMLInputElement>(null);
  const activeLayer = doc.layers.find((layer) => layer.id === doc.activeLayerId) ?? null;

  useEffect(() => {
    if (layerFormOpen) layerNameRef.current?.focus();
  }, [layerFormOpen]);

  // Editing targets one layer, so close the form when another layer becomes active.
  useEffect(() => {
    if (!shouldCloseEditForm(layerFormOpen, layerForm.editId, doc.activeLayerId)) return;
    setLayerFormOpen(false);
    setLayerForm(emptyLayerForm());
  }, [doc.activeLayerId, layerForm.editId, layerFormOpen]);

  // skipcq: JS-D1001
  const openAddForm = (): void => {
    setLayerForm(emptyLayerForm());
    setLayerFormOpen(true);
  };

  // skipcq: JS-D1001
  const openEditForm = (layer: WinterLayer): void => {
    setLayerForm(layerFormFromLayer(layer));
    setLayerFormOpen(true);
  };

  // skipcq: JS-D1001
  const closeLayerForm = (): void => {
    setLayerFormOpen(false);
    setLayerForm(emptyLayerForm());
  };

  // skipcq: JS-D1001
  const submitLayer = (event: React.FormEvent): void => {
    event.preventDefault();
    const existing = findLayerById(doc.layers, layerForm.editId);
    if (isMissingEditTarget(layerForm.editId, existing)) {
      closeLayerForm();
      return;
    }
    const layer = buildLayerFromForm(layerForm, existing);
    updateDoc((previous) => ({
      ...previous,
      layers: existing
        ? previous.layers.map((item) => (item.id === existing.id ? layer : item))
        : [layer, ...previous.layers],
      activeLayerId: layer.id,
    }));
    closeLayerForm();
    notify(existing ? `Updated layer "${layer.name}"` : `Added layer "${layer.name}" with one starter category`, 'success');
  };

  // skipcq: JS-D1001
  const removeLayer = (layer: WinterLayer): void => {
    updateDoc((previous) => {
      const layers = previous.layers.filter((item) => item.id !== layer.id);
      if (layers.length === previous.layers.length) return previous;
      const activeLayerId = previous.activeLayerId === layer.id ? (layers[0]?.id ?? null) : previous.activeLayerId;
      return { ...previous, layers, activeLayerId };
    });
    if (layerForm.editId === layer.id) closeLayerForm();
    notify(`Removed layer "${layer.name}". Undo is available.`, 'info');
  };

  // skipcq: JS-D1001
  const changeAmountUnit = (value: string): void => {
    const amountUnit = value === 'centimeters' ? 'centimeters' : 'inches';
    updateDoc((previous) => (previous.amountUnit === amountUnit ? previous : { ...previous, amountUnit }));
  };

  // skipcq: JS-D1001
  const toggleVisible = (layerId: string): void => {
    updateDoc((previous) => ({
      ...previous,
      layers: previous.layers.map((layer) => (layer.id === layerId ? { ...layer, visible: !layer.visible } : layer)),
    }));
  };

  // skipcq: JS-D1001
  const moveLayer = (layerId: string, direction: -1 | 1): void => {
    updateDoc((previous) => {
      const index = previous.layers.findIndex((layer) => layer.id === layerId);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= previous.layers.length) return previous;
      const layers = [...previous.layers];
      const [moved] = layers.splice(index, 1);
      layers.splice(target, 0, moved);
      return { ...previous, layers };
    });
  };

  return (
    <div className="winter-rail__sections">
      <section className="winter-section" aria-label="Layers">
        <div className="winter-section__head">
          <div>
            <h2 className="winter-section__title">Layers</h2>
            <p className="winter-section__hint">Any number of snow or ice layers, probabilistic or categorical. Top draws on top.</p>
          </div>
          <button type="button" className="winter-btn winter-btn--small winter-btn--primary-soft" onClick={openAddForm}>
            <Plus aria-hidden="true" />
            <span>Add layer</span>
          </button>
        </div>

        <label className="winter-field winter-units-field">
          <span>Amount units</span>
          <select value={doc.amountUnit} onChange={(event) => changeAmountUnit(event.target.value)}>
            <option value="inches">Inches (in)</option>
            <option value="centimeters">Centimeters (cm)</option>
          </select>
        </label>

        {doc.layers.length === 0 ? (
          <p className="winter-empty">No layers yet. Add a snow or ice layer, then give it your own categories.</p>
        ) : (
          <ol className="winter-layer-list" aria-label="Layers, top first">
            {doc.layers.map((layer, index) => {
              const selected = layer.id === doc.activeLayerId;
              return (
                <li key={layer.id} className={`winter-layer${selected ? ' is-selected' : ''}`}>
                  <button
                    type="button"
                    className="winter-icon"
                    aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.name}`}
                    title={layer.visible ? 'Hide layer' : 'Show layer'}
                    aria-pressed={layer.visible}
                    onClick={() => toggleVisible(layer.id)}
                  >
                    {layer.visible ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
                  </button>
                  <button
                    type="button"
                    className="winter-layer__main"
                    aria-pressed={selected}
                    onClick={() => onSelectLayer(layer.id)}
                  >
                    <span className="winter-layer__swatch" style={{ background: layerSwatchColor(layer) }} aria-hidden="true" />
                    <span className="winter-layer__text">
                      <span className="winter-layer__name">{layer.name}</span>
                      <span className="winter-layer__meta">
                        {kindLabel(layer)} · {modeLabel(layer)}{layer.threshold ? ` · ≥ ${layer.threshold}` : ''}
                      </span>
                    </span>
                  </button>
                  <span className="winter-layer__tools">
                    <button
                      type="button"
                      className="winter-icon"
                      aria-label={`Move ${layer.name} up`}
                      disabled={index === 0}
                      onClick={() => moveLayer(layer.id, -1)}
                    >
                      <ArrowUp aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="winter-icon"
                      aria-label={`Move ${layer.name} down`}
                      disabled={index === doc.layers.length - 1}
                      onClick={() => moveLayer(layer.id, 1)}
                    >
                      <ArrowDown aria-hidden="true" />
                    </button>
                  </span>
                </li>
              );
            })}
          </ol>
        )}

        {activeLayer ? (
          <div className="winter-layer-actions">
            <button type="button" className="winter-btn winter-btn--small" onClick={() => openEditForm(activeLayer)}>
              <Pencil aria-hidden="true" />
              <span>Edit layer</span>
            </button>
            <button type="button" className="winter-btn winter-btn--small winter-btn--danger" onClick={() => removeLayer(activeLayer)}>
              <Trash2 aria-hidden="true" />
              <span>Delete layer</span>
            </button>
          </div>
        ) : null}

        {layerFormOpen ? (
          <form className="winter-form" onSubmit={submitLayer} aria-label={layerForm.editId ? 'Edit layer' : 'Add layer'}>
            <label className="winter-field">
              <span>Layer name</span>
              <input
                ref={layerNameRef}
                type="text"
                value={layerForm.name}
                placeholder="e.g. Snow at least 3 in"
                onChange={(event) => setLayerForm((form) => ({ ...form, name: event.target.value }))}
              />
            </label>
            <div className="winter-field-row">
              <label className="winter-field">
                <span>Type</span>
                <select
                  value={layerForm.kind}
                  onChange={(event) => setLayerForm((form) => ({ ...form, kind: event.target.value === 'ice' ? 'ice' : 'snow' }))}
                >
                  <option value="snow">Snow</option>
                  <option value="ice">Ice</option>
                </select>
              </label>
              <label className="winter-field">
                <span>Mode</span>
                <select
                  value={layerForm.mode}
                  onChange={(event) => setLayerForm((form) => ({ ...form, mode: event.target.value === 'probabilistic' ? 'probabilistic' : 'categorical' }))}
                >
                  <option value="categorical">Categorical</option>
                  <option value="probabilistic">Probabilistic</option>
                </select>
              </label>
            </div>
            <label className="winter-field">
              <span>Threshold <em>optional, any value</em></span>
              <input
                type="text"
                value={layerForm.threshold}
                placeholder="e.g. 6 in or 0.25 in"
                onChange={(event) => setLayerForm((form) => ({ ...form, threshold: event.target.value }))}
              />
            </label>
            {layerForm.mode === 'probabilistic' ? (
              <label className="winter-field">
                <span>Probability values <em>%, any values</em></span>
                <input
                  type="text"
                  value={layerForm.probabilities}
                  placeholder="e.g. 10, 30, 50, 70"
                  onChange={(event) => setLayerForm((form) => ({ ...form, probabilities: event.target.value }))}
                />
              </label>
            ) : null}
            <div className="winter-form__actions">
              <button type="submit" className="winter-btn winter-btn--small winter-btn--primary">
                {layerForm.editId ? 'Save changes' : 'Add layer'}
              </button>
              <button type="button" className="winter-btn winter-btn--small" onClick={closeLayerForm}>Cancel</button>
            </div>
          </form>
        ) : null}
      </section>

      <CategoriesSection doc={doc} updateDoc={updateDoc} notify={notify} />
    </div>
  );
};

export default LayersPanel;
