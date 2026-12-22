/** Categories section for the selected Winter layer: custom labels, colors, and ranges. */
import React, { useEffect, useRef, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { amountUnitLabel, formatRange, newId, normalizeHex, unitForMode } from '../../core/winterModel';
import type { WinterCategory, WinterForecastDoc, WinterNotify } from '../../core/winterTypes';

const CATEGORY_PALETTE = ['#38bdf8', '#2563eb', '#6d28d9', '#ec4899', '#f59e0b', '#10b981'];

interface CategoryDraft {
  editId: string | null;
  label: string;
  color: string;
  min: string;
  max: string;
}

const emptyCategoryDraft: CategoryDraft = { editId: null, label: '', color: '#38bdf8', min: '0', max: '' };

export interface CategoriesSectionProps {
  doc: WinterForecastDoc;
  updateDoc: (updater: (previous: WinterForecastDoc) => WinterForecastDoc) => WinterForecastDoc;
  notify: WinterNotify;
}

/** Renders the selected layer's categories and its inline add/edit form. */
/** True when a probability bound is set and falls outside 0-100. */
const isOutsidePercent = (bound: number | null): boolean => bound !== null && (bound < 0 || bound > 100);

/** True when both bounds are set and min is above max. */
const isInverted = (min: number | null, max: number | null): boolean => min !== null && max !== null && min > max;

/** Returns the message for a category range that cannot be saved, or null when it is valid. */
const validateCategoryRange = (mode: string, min: number | null, max: number | null): string | null => {
  if (mode === 'probabilistic' && [min, max].some(isOutsidePercent)) return 'Probabilities must be between 0 and 100%.';
  return isInverted(min, max) ? 'Min cannot be above Max.' : null;
};

export const CategoriesSection: React.FC<CategoriesSectionProps> = ({ doc, updateDoc, notify }) => {
  const activeLayer = doc.layers.find((layer) => layer.id === doc.activeLayerId) ?? null;
  const [catFormOpen, setCatFormOpen] = useState(false);
  const [catDraft, setCatDraft] = useState<CategoryDraft>(emptyCategoryDraft);
  const [catError, setCatError] = useState('');
  const catLabelRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (catFormOpen) catLabelRef.current?.focus();
  }, [catFormOpen]);

  // Close the category form when the selected layer changes so edits never land on the wrong layer.
  useEffect(() => {
    setCatFormOpen(false);
    setCatError('');
  }, [activeLayer?.id]);

  // skipcq: JS-D1001
  const selectCategory = (layerId: string, categoryId: string): void => {
    updateDoc((previous) => ({
      ...previous,
      layers: previous.layers.map((layer) => (layer.id === layerId ? { ...layer, activeCategoryId: categoryId } : layer)),
    }));
  };

  // skipcq: JS-D1001
  const openCategoryForm = (category: WinterCategory | null): void => {
    if (!activeLayer) return;
    setCatError('');
    if (category) {
      setCatDraft({
        editId: category.id,
        label: category.label,
        color: normalizeHex(category.color, '#38bdf8'),
        min: category.min === null ? '' : String(category.min),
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
  // skipcq: JS-D1001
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
    if (minRaw !== '' && !Number.isFinite(Number(minRaw))) {
      setCatError('Enter a number for Min, or leave it blank for no lower limit.');
      return;
    }
    if (maxRaw !== '' && !Number.isFinite(Number(maxRaw))) {
      setCatError('Enter a number for Max, or leave it blank for no upper limit.');
      return;
    }
    const min = minRaw === '' ? null : Number(minRaw);
    const max = maxRaw === '' ? null : Number(maxRaw);
    const rangeError = validateCategoryRange(activeLayer.mode, min, max);
    if (rangeError) {
      setCatError(rangeError);
      return;
    }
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

  // skipcq: JS-D1001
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
      setCatDraft(emptyCategoryDraft);
    }
    notify(`Removed category "${category.label}"`, 'info');
  };

  const activeCategory = activeLayer?.categories.find((category) => category.id === activeLayer.activeCategoryId) ?? null;
  const unit = activeLayer ? unitForMode(activeLayer.mode, doc.amountUnit) : 'in';

  return (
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
                        <span className="winter-cat__range">{formatRange(category, activeLayer.mode, doc.amountUnit)}</span>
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
                    placeholder="No min"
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
                <span>Ranges are in {activeLayer.mode === 'probabilistic' ? 'percent' : amountUnitLabel(doc.amountUnit)}. Overlaps and gaps are allowed.</span>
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
  );
};

export default CategoriesSection;
