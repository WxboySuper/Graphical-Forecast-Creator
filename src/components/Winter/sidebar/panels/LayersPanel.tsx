/** Layers rail tab: the layer stack plus the selected layer's custom categories. */
import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, Plus } from 'lucide-react';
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

const emptyLayerForm = {
  name: '',
  kind: 'snow' as WinterLayerKind,
  mode: 'categorical' as WinterLayerMode,
  threshold: '',
};

/** Renders the layer stack and the selected layer's categories. */
export const LayersPanel: React.FC<LayersPanelProps> = ({ doc, updateDoc, onSelectLayer, notify }) => {
  const [layerFormOpen, setLayerFormOpen] = useState(false);
  const [layerForm, setLayerForm] = useState(emptyLayerForm);
  const layerNameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (layerFormOpen) layerNameRef.current?.focus();
  }, [layerFormOpen]);

  // skipcq: JS-D1001
  const submitLayer = (event: React.FormEvent): void => {
    event.preventDefault();
    const kind = layerForm.kind;
    const mode = layerForm.mode;
    const name = layerForm.name.trim() || (kind === 'ice' ? 'Ice layer' : 'Snow layer');
    const color = kind === 'ice'
      ? (mode === 'probabilistic' ? '#fb7185' : '#f9a8d4')
      : (mode === 'probabilistic' ? '#818cf8' : '#38bdf8');
    const starter: WinterCategory = {
      id: newId('c'),
      label: mode === 'probabilistic' ? 'Low' : 'Trace',
      color,
      min: 0,
      max: mode === 'probabilistic' ? 30 : 1,
    };
    const layer: WinterLayer = {
      id: newId('l'),
      name,
      kind,
      mode,
      threshold: layerForm.threshold.trim(),
      visible: true,
      activeCategoryId: starter.id,
      categories: [starter],
    };
    updateDoc((previous) => ({
      ...previous,
      layers: [layer, ...previous.layers],
      activeLayerId: layer.id,
    }));
    setLayerForm(emptyLayerForm);
    setLayerFormOpen(false);
    notify(`Added layer "${name}" with one starter category`, 'success');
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
          <button type="button" className="winter-btn winter-btn--small winter-btn--primary-soft" onClick={() => setLayerFormOpen(true)}>
            <Plus aria-hidden="true" />
            <span>Add layer</span>
          </button>
        </div>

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

        {layerFormOpen ? (
          <form className="winter-form" onSubmit={submitLayer} aria-label="Add layer">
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
            <div className="winter-form__actions">
              <button type="submit" className="winter-btn winter-btn--small winter-btn--primary">Add layer</button>
              <button type="button" className="winter-btn winter-btn--small" onClick={() => setLayerFormOpen(false)}>Cancel</button>
            </div>
          </form>
        ) : null}
      </section>

      <CategoriesSection doc={doc} updateDoc={updateDoc} notify={notify} />
    </div>
  );
};

export default LayersPanel;
