/** Layers rail tab: the layer stack plus the selected layer's custom categories. */
import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Plus, Trash2 } from 'lucide-react';
import { formatThresholds, parseThresholds } from '../../core/winterReduxModel';
import { convertDocAmounts, kindLabel, layerSwatchColor, modeLabel, newId } from '../../core/winterModel';
import type {
  WinterCategory,
  WinterForecastDoc,
  WinterLayer,
  WinterLayerKind,
  WinterLayerMode,
  WinterNotify,
} from '../../core/winterTypes';
import type { WinterAmountUnit } from '../../../../types/winter';
import { CategoriesSection } from './CategoriesSection';
import { toastName } from '../../core/winterToastText';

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

interface LayerUnitsFieldProps {
  amountUnit: WinterAmountUnit;
  onChange: (value: string) => void;
}

interface LayerActionsProps {
  layer: WinterLayer | null;
  onEdit: (layer: WinterLayer) => void;
  onRemove: (layer: WinterLayer) => void;
}

interface LayerListProps {
  layers: WinterLayer[];
  activeLayerId: string | null;
  onToggleVisible: (layerId: string) => void;
  onSelectLayer: (id: string) => void;
  onMoveLayer: (layerId: string, direction: -1 | 1) => void;
}

interface LayerRowProps {
  layer: WinterLayer;
  index: number;
  total: number;
  selected: boolean;
  onToggleVisible: (layerId: string) => void;
  onSelectLayer: (id: string) => void;
  onMoveLayer: (layerId: string, direction: -1 | 1) => void;
}

interface LayerFormProps {
  open: boolean;
  form: LayerFormState;
  nameRef: React.RefObject<HTMLInputElement | null>;
  onChange: (updater: (previous: LayerFormState) => LayerFormState) => void;
  onSubmit: (event: React.FormEvent) => void;
  onCancel: () => void;
  error: string | null;
}

interface LayerFormInputsProps {
  form: LayerFormState;
  nameRef: React.RefObject<HTMLInputElement | null>;
  onChange: (updater: (previous: LayerFormState) => LayerFormState) => void;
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

const applyLayerEdit = (previous: WinterForecastDoc, layer: WinterLayer, existing: WinterLayer | null): WinterForecastDoc => ({
  ...previous,
  layers: existing
    ? previous.layers.map((item) => (item.id === existing.id ? layer : item))
    : [layer, ...previous.layers],
  activeLayerId: layer.id,
});

// Layer names must identify one layer in the list, area labels and legend, so compare ignoring case and outer spaces.
const layerNameKey = (name: string): string => name.trim().replace(/\s+/g, ' ').toLowerCase();
const sameLayerName = (a: string, b: string): boolean => layerNameKey(a) === layerNameKey(b);

const unusedLayerName = (base: string, layers: WinterLayer[]): string => {
  let name = base;
  for (let suffix = 2; layers.some((layer) => sameLayerName(layer.name, name)); suffix += 1) name = `${base} ${suffix}`;
  return name;
};

const duplicateLayerNameMessage = (name: string): string =>
  `A layer named "${name.trim()}" already exists. Choose a different name.`;

const layerSavedMessage = (layer: WinterLayer, existing: WinterLayer | null): string =>
  (existing ? `Updated layer "${layer.name}"` : `Added layer "${layer.name}" with one starter category`);

const removeLayerFromDoc = (doc: WinterForecastDoc, layerId: string): WinterForecastDoc => {
  const layers = doc.layers.filter((item) => item.id !== layerId);
  if (layers.length === doc.layers.length) return doc;
  const activeLayerId = doc.activeLayerId === layerId ? (layers[0]?.id ?? null) : doc.activeLayerId;
  return { ...doc, layers, activeLayerId };
};

const nextAmountUnit = (value: string): WinterAmountUnit =>
  (value === 'centimeters' ? 'centimeters' : 'inches');

const withAmountUnit = (doc: WinterForecastDoc, amountUnit: WinterAmountUnit): WinterForecastDoc => convertDocAmounts(doc, amountUnit);

const withLayerVisibility = (doc: WinterForecastDoc, layerId: string): WinterForecastDoc => ({
  ...doc,
  layers: doc.layers.map((layer) => (layer.id === layerId ? { ...layer, visible: !layer.visible } : layer)),
});

const moveLayerInDoc = (doc: WinterForecastDoc, layerId: string, direction: -1 | 1): WinterForecastDoc => {
  const index = doc.layers.findIndex((layer) => layer.id === layerId);
  if (index < 0) return doc;
  const target = index + direction;
  if (target < 0) return doc;
  if (target >= doc.layers.length) return doc;
  const layers = [...doc.layers];
  const [moved] = layers.splice(index, 1);
  layers.splice(target, 0, moved);
  return { ...doc, layers };
};

const visibilityLabel = (layer: WinterLayer): string => (layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`);
const visibilityTitle = (layer: WinterLayer): string => (layer.visible ? 'Hide layer' : 'Show layer');
const layerMeta = (layer: WinterLayer): string =>
  `${kindLabel(layer)} · ${modeLabel(layer)}${layer.threshold ? ` · ≥ ${layer.threshold}` : ''}`;

const LayerUnitsField: React.FC<LayerUnitsFieldProps> = ({ amountUnit, onChange }) => (
  <label className="winter-field winter-units-field">
    <span>Amount units</span>
    <select value={amountUnit} onChange={(event) => onChange(event.target.value)}>
      <option value="inches">Inches (in)</option>
      <option value="centimeters">Centimeters (cm)</option>
    </select>
  </label>
);

const LayerActions: React.FC<LayerActionsProps> = ({ layer, onEdit, onRemove }) => {
  if (!layer) return null;
  return (
    <div className="winter-layer-actions">
      <button type="button" className="winter-btn winter-btn--small" onClick={() => onEdit(layer)}>
        <Pencil aria-hidden="true" />
        <span>Edit layer</span>
      </button>
      <button type="button" className="winter-btn winter-btn--small winter-btn--danger" onClick={() => onRemove(layer)}>
        <Trash2 aria-hidden="true" />
        <span>Delete layer</span>
      </button>
    </div>
  );
};

const LayerRow: React.FC<LayerRowProps> = ({
  layer,
  index,
  total,
  selected,
  onToggleVisible,
  onSelectLayer,
  onMoveLayer,
}) => (
  <li className={`winter-layer${selected ? ' is-selected' : ''}`}>
    <button
      type="button"
      className="winter-icon"
      aria-label={visibilityLabel(layer)}
      title={visibilityTitle(layer)}
      aria-pressed={layer.visible}
      onClick={() => onToggleVisible(layer.id)}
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
        <span className="winter-layer__meta">{layerMeta(layer)}</span>
      </span>
    </button>
    <span className="winter-layer__tools">
      <button
        type="button"
        className="winter-icon"
        aria-label={`Move ${layer.name} up`}
        disabled={index === 0}
        onClick={() => onMoveLayer(layer.id, -1)}
      >
        <ArrowUp aria-hidden="true" />
      </button>
      <button
        type="button"
        className="winter-icon"
        aria-label={`Move ${layer.name} down`}
        disabled={index === total - 1}
        onClick={() => onMoveLayer(layer.id, 1)}
      >
        <ArrowDown aria-hidden="true" />
      </button>
    </span>
  </li>
);

const LayerList: React.FC<LayerListProps> = ({
  layers,
  activeLayerId,
  onToggleVisible,
  onSelectLayer,
  onMoveLayer,
}) => {
  if (layers.length === 0) {
    return <p className="winter-empty">No layers yet. Add a snow or ice layer, then give it your own categories.</p>;
  }
  return (
    <ol className="winter-layer-list" aria-label="Layers, top first">
      {layers.map((layer, index) => (
        <LayerRow
          key={layer.id}
          layer={layer}
          index={index}
          total={layers.length}
          selected={layer.id === activeLayerId}
          onToggleVisible={onToggleVisible}
          onSelectLayer={onSelectLayer}
          onMoveLayer={onMoveLayer}
        />
      ))}
    </ol>
  );
};

const LayerFormInputs: React.FC<LayerFormInputsProps> = ({ form, nameRef, onChange }) => (
  <>
    <label className="winter-field">
      <span>Layer name</span>
      <input
        ref={nameRef}
        type="text"
        value={form.name}
        placeholder="e.g. Snow at least 3 in"
        onChange={(event) => onChange((previous) => ({ ...previous, name: event.target.value }))}
      />
    </label>
    <div className="winter-field-row">
      <label className="winter-field">
        <span>Type</span>
        <select
          value={form.kind}
          onChange={(event) => onChange((previous) => ({ ...previous, kind: event.target.value === 'ice' ? 'ice' : 'snow' }))}
        >
          <option value="snow">Snow</option>
          <option value="ice">Ice</option>
        </select>
      </label>
      <label className="winter-field">
        <span>Mode</span>
        <select
          value={form.mode}
          onChange={(event) => onChange((previous) => ({ ...previous, mode: event.target.value === 'probabilistic' ? 'probabilistic' : 'categorical' }))}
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
        value={form.threshold}
        placeholder="e.g. 6 in or 0.25 in"
        onChange={(event) => onChange((previous) => ({ ...previous, threshold: event.target.value }))}
      />
    </label>
    {form.mode === 'probabilistic' ? (
      <label className="winter-field">
        <span>Probability values <em>%, any values</em></span>
        <input
          type="text"
          value={form.probabilities}
          placeholder="e.g. 10, 30, 50, 70"
          onChange={(event) => onChange((previous) => ({ ...previous, probabilities: event.target.value }))}
        />
      </label>
    ) : null}
  </>
);

const LayerForm: React.FC<LayerFormProps> = ({ open, form, nameRef, onChange, onSubmit, onCancel, error }) => {
  if (!open) return null;
  return (
    <form className="winter-form" onSubmit={onSubmit} aria-label={form.editId ? 'Edit layer' : 'Add layer'}>
      <LayerFormInputs form={form} nameRef={nameRef} onChange={onChange} />
      {error ? <p className="winter-form__error" role="alert">{error}</p> : null}
      <div className="winter-form__actions">
        <button type="submit" className="winter-btn winter-btn--small winter-btn--primary">
          {form.editId ? 'Save changes' : 'Add layer'}
        </button>
        <button type="button" className="winter-btn winter-btn--small" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
};

/** Renders the layer stack and the selected layer's categories. */
// @codescene(disable:"Complex Method", disable:"Large Method")
export const LayersPanel: React.FC<LayersPanelProps> = ({ doc, updateDoc, onSelectLayer, notify }) => {
  const [layerFormOpen, setLayerFormOpen] = useState(false);
  const [layerForm, setLayerForm] = useState<LayerFormState>(emptyLayerForm);
  const [layerNameError, setLayerNameError] = useState<string | null>(null);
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
    setLayerNameError(null);
  }, [doc.activeLayerId, layerForm.editId, layerFormOpen]);

  // skipcq: JS-D1001
  const openAddForm = (): void => {
    setLayerForm(emptyLayerForm());
    setLayerNameError(null);
    setLayerFormOpen(true);
  };

  // skipcq: JS-D1001
  const openEditForm = (layer: WinterLayer): void => {
    setLayerForm(layerFormFromLayer(layer));
    setLayerNameError(null);
    setLayerFormOpen(true);
  };

  // skipcq: JS-D1001
  const closeLayerForm = (): void => {
    setLayerFormOpen(false);
    setLayerForm(emptyLayerForm());
    setLayerNameError(null);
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
    // An unnamed new layer gets a numbered default, so a name the forecaster never typed cannot block it.
    if (!existing && !layerForm.name.trim()) layer.name = unusedLayerName(layer.name, doc.layers);
    const clash = doc.layers.some((item) => item.id !== layer.id && sameLayerName(item.name, layer.name));
    if (clash) {
      // Keep the form open with the typed values so the forecaster can pick another name.
      setLayerNameError(duplicateLayerNameMessage(layer.name));
      return;
    }
    updateDoc((previous) => applyLayerEdit(previous, layer, existing));
    closeLayerForm();
    notify(layerSavedMessage(layer, existing), 'success');
  };

  // skipcq: JS-D1001
  const removeLayer = (layer: WinterLayer): void => {
    updateDoc((previous) => removeLayerFromDoc(previous, layer.id));
    if (layerForm.editId === layer.id) closeLayerForm();
    notify(`Removed layer "${toastName(layer.name)}". Undo is available.`, 'info');
  };

  // skipcq: JS-D1001
  const changeAmountUnit = (value: string): void => {
    updateDoc((previous) => withAmountUnit(previous, nextAmountUnit(value)));
  };

  // skipcq: JS-D1001
  const toggleVisible = (layerId: string): void => {
    updateDoc((previous) => withLayerVisibility(previous, layerId));
  };

  // skipcq: JS-D1001
  const moveLayer = (layerId: string, direction: -1 | 1): void => {
    updateDoc((previous) => moveLayerInDoc(previous, layerId, direction));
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

        <LayerUnitsField amountUnit={doc.amountUnit} onChange={changeAmountUnit} />
        <LayerList
          layers={doc.layers}
          activeLayerId={doc.activeLayerId}
          onToggleVisible={toggleVisible}
          onSelectLayer={onSelectLayer}
          onMoveLayer={moveLayer}
        />
        <LayerActions layer={activeLayer} onEdit={openEditForm} onRemove={removeLayer} />
        <LayerForm
          open={layerFormOpen}
          form={layerForm}
          nameRef={layerNameRef}
          onChange={setLayerForm}
          onSubmit={submitLayer}
          onCancel={closeLayerForm}
          error={layerNameError}
        />
      </section>

      {/* A unit change converts the saved bounds; remounting drops any open category form that holds the old numbers. */}
      <CategoriesSection key={doc.amountUnit} doc={doc} updateDoc={updateDoc} notify={notify} />
    </div>
  );
};

export default LayersPanel;
