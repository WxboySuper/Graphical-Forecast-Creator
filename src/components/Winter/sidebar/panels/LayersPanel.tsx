// @codescene(disable:"Overall Code Complexity")
/** Layers rail tab: the layer stack plus the selected layer's custom categories. */
import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  formatRange,
  kindLabel,
  layerSwatchColor,
  modeLabel,
  newId,
  normalizeHex,
  unitForMode,
} from '../../core/winterModel';
import type {
  WinterCategory,
  WinterForecastDoc,
  WinterLayer,
  WinterLayerKind,
  WinterLayerMode,
  WinterNotify,
} from '../../core/winterTypes';

const CATEGORY_PALETTE = ['#38bdf8', '#2563eb', '#6d28d9', '#ec4899', '#f59e0b', '#10b981'];

export type { WinterNotify };

export interface LayersPanelProps {
  doc: WinterForecastDoc;
  updateDoc: (updater: (previous: WinterForecastDoc) => WinterForecastDoc) => WinterForecastDoc;
  onSelectLayer: (id: string) => void;
  notify: WinterNotify;
}

interface CategoryDraft {
  editId: string | null;
  label: string;
  color: string;
  min: string;
  max: string;
}

const emptyLayerForm = {
  name: '',
  kind: 'snow' as WinterLayerKind,
  mode: 'categorical' as WinterLayerMode,
  threshold: '',
};

// @codescene(disable:"Overall Code Complexity")
export const LayersPanel: React.FC<LayersPanelProps> = ({ doc, updateDoc, onSelectLayer, notify }) => {
  const activeLayer = doc.layers.find((layer) => layer.id === doc.activeLayerId) ?? null;

  const [layerFormOpen, setLayerFormOpen] = useState(false);
  const [layerForm, setLayerForm] = useState(emptyLayerForm);
  const layerNameRef = useRef<HTMLInputElement>(null);

  const [catFormOpen, setCatFormOpen] = useState(false);
  const [catDraft, setCatDraft] = useState<CategoryDraft>({ editId: null, label: '', color: '#38bdf8', min: '0', max: '' });
  const [catError, setCatError] = useState('');
  const catLabelRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (layerFormOpen) layerNameRef.current?.focus();
  }, [layerFormOpen]);

  useEffect(() => {
    if (catFormOpen) catLabelRef.current?.focus();
  }, [catFormOpen]);

  // Close the category form when the selected layer changes so edits never land on the wrong layer.
  useEffect(() => {
    setCatFormOpen(false);
    setCatError('');
  }, [activeLayer?.id]);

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

  const toggleVisible = (layerId: string): void => {
    updateDoc((previous) => ({
      ...previous,
      layers: previous.layers.map((layer) => (layer.id === layerId ? { ...layer, visible: !layer.visible } : layer)),
    }));
  };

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

  const selectCategory = (layerId: string, categoryId: string): void => {
    updateDoc((previous) => ({
      ...previous,
      layers: previous.layers.map((layer) => (layer.id === layerId ? { ...layer, activeCategoryId: categoryId } : layer)),
    }));
  };

  const openCategoryForm = (category: WinterCategory | null): void => {
    if (!activeLayer) return;
    setCatError('');
    if (category) {
      setCatDraft({
        editId: category.id,
        label: category.label,
        color: normalizeHex(category.color, '#38bdf8'),
        min: String(category.min),
        max: category.max === null ? '' : String(category.max),
      });
    } else {
      setCatDraft({
        editId: null,
        label: '',
        color: CATEGORY_PALETTE[activeLayer.categories.length % CATEGORY_PALETTE.length],
        min: '0',
        max: '',
      });
    }
    setCatFormOpen(true);
  };

  // @codescene(disable:"Complex Method")
  const submitCategory = (event: React.FormEvent): void => {
    event.preventDefault();
    if (!activeLayer) return;
    const label = catDraft.label.trim();
    const minRaw = catDraft.min.trim();
    const maxRaw = catDraft.max.trim();
    if (!label) {
      setCatError('Give the category a label.');
      return;
    }
    if (minRaw === '' || !Number.isFinite(Number(minRaw))) {
      setCatError('Enter a number for Min.');
      return;
    }
    if (maxRaw !== '' && !Number.isFinite(Number(maxRaw))) {
      setCatError('Enter a number for Max, or leave it blank for no upper limit.');
      return;
    }
    const min = Number(minRaw);
    const max = maxRaw === '' ? null : Number(maxRaw);
    const color = normalizeHex(catDraft.color, '#38bdf8');
    const editId = catDraft.editId;
    updateDoc((previous) => ({
      ...previous,
      layers: previous.layers.map((layer) => {
        if (layer.id !== activeLayer.id) return layer;
        if (editId) {
          return {
            ...layer,
            categories: layer.categories.map((category) => (
              category.id === editId ? { ...category, label, color, min, max } : category
            )),
          };
        }
        const created: WinterCategory = { id: newId('c'), label, color, min, max };
        return {
          ...layer,
          categories: [...layer.categories, created],
          activeCategoryId: layer.activeCategoryId ?? created.id,
        };
      }),
    }));
    setCatFormOpen(false);
    setCatError('');
    notify(editId ? `Updated category "${label}"` : `Added category "${label}"`, 'success');
  };

  const removeCategory = (category: WinterCategory): void => {
    if (!activeLayer) return;
    const usedBy = doc.areas.filter((area) => area.layerId === activeLayer.id && area.categoryId === category.id).length;
    if (usedBy > 0) {
      notify(`"${category.label}" is used by ${usedBy} area${usedBy === 1 ? '' : 's'}. Move or delete those areas first.`, 'warning');
      return;
    }
    updateDoc((previous) => ({
      ...previous,
      layers: previous.layers.map((layer) => {
        if (layer.id !== activeLayer.id) return layer;
        const categories = layer.categories.filter((item) => item.id !== category.id);
        return {
          ...layer,
          categories,
          activeCategoryId: layer.activeCategoryId === category.id ? (categories[0]?.id ?? null) : layer.activeCategoryId,
        };
      }),
    }));
    if (catDraft.editId === category.id) {
      setCatFormOpen(false);
      setCatDraft({ editId: null, label: '', color: '#38bdf8', min: '0', max: '' });
    }
    notify(`Removed category "${category.label}"`, 'info');
  };

  const activeCategory = activeLayer?.categories.find((category) => category.id === activeLayer.activeCategoryId) ?? null;
  const unit = activeLayer ? unitForMode(activeLayer.mode) : 'in';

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

      <section className="winter-section" aria-label="Categories">
        <div className="winter-section__head">
          <div>
            <h2 className="winter-section__title">Categories</h2>
            <p className="winter-section__hint">
              {activeLayer ? activeLayer.name : 'No layer selected'}
            </p>
          </div>
          <button
            type="button"
            className="winter-btn winter-btn--small winter-btn--primary-soft"
            disabled={!activeLayer}
            onClick={() => openCategoryForm(null)}
          >
            <Plus aria-hidden="true" />
            <span>Add category</span>
          </button>
        </div>

        {!activeLayer ? (
          <p className="winter-empty">Add or select a layer to edit its categories.</p>
        ) : (
          <>
            <p className="winter-section__hint">
              Click a category to use it for new areas.
              {activeCategory ? <> New areas use <strong>{activeCategory.label}</strong>.</> : null}
              {' '}Ranges can overlap or leave gaps.
            </p>
            {activeLayer.categories.length === 0 ? (
              <p className="winter-empty">No categories yet. Add your first label, color, and range.</p>
            ) : (
              <ul className="winter-cat-list">
                {activeLayer.categories.map((category) => {
                  const isActive = category.id === activeLayer.activeCategoryId;
                  return (
                    <li key={category.id} className={`winter-cat${isActive ? ' is-active' : ''}`}>
                      <button
                        type="button"
                        className="winter-cat__select"
                        aria-pressed={isActive}
                        onClick={() => selectCategory(activeLayer.id, category.id)}
                      >
                        <span className="winter-cat__swatch" style={{ background: normalizeHex(category.color, '#38bdf8') }} aria-hidden="true" />
                        <span className="winter-cat__text">
                          <span className="winter-cat__label">{category.label}</span>
                          <span className="winter-cat__range">{formatRange(category, activeLayer.mode)}</span>
                        </span>
                      </button>
                      <button
                        type="button"
                        className="winter-icon"
                        aria-label={`Edit ${category.label}`}
                        title="Edit category"
                        onClick={() => openCategoryForm(category)}
                      >
                        <Pencil aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="winter-icon"
                        aria-label={`Remove ${category.label}`}
                        title="Remove category"
                        onClick={() => removeCategory(category)}
                      >
                        <Trash2 aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {catFormOpen ? (
              <form className="winter-form" onSubmit={submitCategory} aria-label={catDraft.editId ? 'Edit category' : 'Add category'} noValidate>
                <label className="winter-field">
                  <span>Label</span>
                  <input
                    ref={catLabelRef}
                    type="text"
                    value={catDraft.label}
                    placeholder="e.g. Heavy"
                    onChange={(event) => setCatDraft((draft) => ({ ...draft, label: event.target.value }))}
                  />
                </label>
                <div className="winter-field-row winter-field-row--category">
                  <label className="winter-field">
                    <span>Color</span>
                    <input
                      type="color"
                      value={normalizeHex(catDraft.color, '#38bdf8')}
                      onChange={(event) => setCatDraft((draft) => ({ ...draft, color: event.target.value }))}
                    />
                  </label>
                  <label className="winter-field">
                    <span>Min <em>{unit}</em></span>
                    <input
                      type="number"
                      step="any"
                      inputMode="decimal"
                      value={catDraft.min}
                      placeholder="0"
                      onChange={(event) => setCatDraft((draft) => ({ ...draft, min: event.target.value }))}
                    />
                  </label>
                  <label className="winter-field">
                    <span>Max <em>{unit}</em></span>
                    <input
                      type="number"
                      step="any"
                      inputMode="decimal"
                      value={catDraft.max}
                      placeholder="No max"
                      onChange={(event) => setCatDraft((draft) => ({ ...draft, max: event.target.value }))}
                    />
                  </label>
                </div>
                <div className="winter-form__hint">
                  <span className="winter-color-readout">{normalizeHex(catDraft.color, '#38bdf8')}</span>
                  <span>Ranges are in {activeLayer.mode === 'probabilistic' ? 'percent' : 'inches'}. Overlaps and gaps are allowed.</span>
                </div>
                {catError ? <p className="winter-form__error" role="alert">{catError}</p> : null}
                <div className="winter-form__actions">
                  <button type="submit" className="winter-btn winter-btn--small winter-btn--primary">
                    {catDraft.editId ? 'Save changes' : 'Add category'}
                  </button>
                  <button type="button" className="winter-btn winter-btn--small" onClick={() => { setCatFormOpen(false); setCatError(''); }}>Cancel</button>
                </div>
              </form>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
};

export default LayersPanel;
