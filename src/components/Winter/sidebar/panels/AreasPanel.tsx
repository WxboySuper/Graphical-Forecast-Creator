/** Areas rail tab: areas in the active window, notices, and the selected area editor. */
import React from 'react';
import { Pentagon, Trash2 } from 'lucide-react';
import {
  areaLabel,
  categoryColorForArea,
  findCategory,
  formatWindowTime,
  getActiveLayer,
  getActiveWindow,
  getLayerById,
  getWindowById,
} from '../../core/winterModel';
import type { WinterArea, WinterForecastDoc, WinterLayer, WinterTool, WinterWindow } from '../../core/winterTypes';
import type { WinterLayout } from '../../../../pages/WinterPage';
import { layersPlace, windowsPlace } from '../../winterPlaceNames';

export interface AreasPanelProps {
  doc: WinterForecastDoc;
  /** Which layout hosts the panel, so notices name where windows and layers live. */
  layout: WinterLayout;
  tool: WinterTool;
  selectedAreaId: string | null;
  onSelectArea: (id: string | null) => void;
  onSetTool: (tool: WinterTool) => void;
  onDeleteSelected: () => void;
  onUpdateAreaCategory: (areaId: string, categoryId: string | null) => void;
  onUpdateAreaThreshold: (areaId: string, threshold: number | null) => void;
}

interface AreaListProps {
  doc: WinterForecastDoc;
  areas: WinterArea[];
  selectedAreaId: string | null;
  onSelectArea: (id: string | null) => void;
}

interface AreaListItemProps {
  doc: WinterForecastDoc;
  area: WinterArea;
  selected: boolean;
  onSelectArea: (id: string | null) => void;
}

interface SelectedAreaEditorProps {
  doc: WinterForecastDoc;
  selectedAreaId: string | null;
  onUpdateAreaCategory: (areaId: string, categoryId: string | null) => void;
  onUpdateAreaThreshold: (areaId: string, threshold: number | null) => void;
  onDeleteSelected: () => void;
}

interface AreaProbabilityFieldProps {
  areaId: string;
  threshold: number | null | undefined;
  onUpdateAreaThreshold: (areaId: string, threshold: number | null) => void;
}

interface AreasHeaderProps {
  activeWindow: WinterWindow | null;
  activeLayer: WinterLayer | null;
  areaCount: number;
}

const readThresholdInput = (raw: string): number | null => {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
};

const getAreasInWindow = (doc: WinterForecastDoc, windowId: string | null): WinterArea[] =>
  (windowId ? doc.areas.filter((area) => area.windowId === windowId) : []);

const getUnlinkedAreas = (doc: WinterForecastDoc): WinterArea[] =>
  doc.areas.filter((area) => area.windowId === null);

const getListedAreas = (
  activeWindow: WinterWindow | null,
  areasInWindow: WinterArea[],
  unlinkedAreas: WinterArea[],
): WinterArea[] => {
  if (!activeWindow) return unlinkedAreas;
  return [...areasInWindow, ...unlinkedAreas];
};

const getAreasNotice = (
  tool: WinterTool,
  activeWindow: WinterWindow | null,
  activeLayer: WinterLayer | null,
  layout: WinterLayout,
): string | null => {
  if (tool === 'draw') {
    return 'Click to place points, double-click to finish. Backspace removes the last point and Escape cancels.';
  }
  if (!activeWindow) return `Create a time window in ${windowsPlace(layout)} to draw areas.`;
  if (!activeLayer) return `Add a layer in ${layersPlace(layout)} before drawing.`;
  return null;
};

const getAreaMeta = (doc: WinterForecastDoc, area: WinterArea): string => {
  const layer = getLayerById(doc, area.layerId);
  if (!layer) return 'Missing layer';
  const category = findCategory(layer, area.categoryId);
  const categoryText = category ? `${category.label}` : 'no category';
  const hiddenText = layer.visible ? '' : ' · hidden layer';
  const windowText = area.windowId === null ? ' · any window' : '';
  return `${layer.name} · ${categoryText}${hiddenText}${windowText}`;
};

const AreaProbabilityField: React.FC<AreaProbabilityFieldProps> = ({ areaId, threshold, onUpdateAreaThreshold }) => (
  <label className="winter-field">
    <span>Probability <em>%</em></span>
    <input
      type="number"
      step="any"
      inputMode="decimal"
      value={threshold ?? ''}
      placeholder="Any"
      onChange={(event) => onUpdateAreaThreshold(areaId, readThresholdInput(event.target.value))}
    />
  </label>
);

const AreasHeader: React.FC<AreasHeaderProps> = ({ activeWindow, activeLayer, areaCount }) => (
  <div className="winter-section__head">
    <div>
      <h2 className="winter-section__title">
        {activeWindow ? `Areas in ${activeWindow.name} (${areaCount})` : 'Areas'}
      </h2>
      <p className="winter-section__hint">
        {activeWindow ? `Draw with ${activeLayer ? activeLayer.name : 'a layer'} selected. Click an area to edit it.` : 'Areas belong to a time window.'}
      </p>
    </div>
  </div>
);

const AreaListItem: React.FC<AreaListItemProps> = ({ doc, area, selected, onSelectArea }) => (
  <li>
    <button
      type="button"
      className="winter-area-row"
      aria-pressed={selected}
      onClick={() => onSelectArea(area.id)}
    >
      <span className="winter-area-row__swatch" style={{ background: categoryColorForArea(doc, area) }} aria-hidden="true" />
      <span className="winter-area-row__text">
        <span className="winter-area-row__title">{areaLabel(doc, area)}</span>
        <span className="winter-area-row__meta">{getAreaMeta(doc, area)}</span>
      </span>
    </button>
  </li>
);

const AreaList: React.FC<AreaListProps> = ({ doc, areas, selectedAreaId, onSelectArea }) => {
  if (areas.length === 0) return null;
  return (
    <ul className="winter-area-list">
      {areas.map((area) => (
        <AreaListItem
          key={area.id}
          doc={doc}
          area={area}
          selected={area.id === selectedAreaId}
          onSelectArea={onSelectArea}
        />
      ))}
    </ul>
  );
};

const getSelectedAreaHint = (selectedCategory: ReturnType<typeof findCategory>): string =>
  (selectedCategory
    ? 'Drag the white vertex handles on the map to reshape this area, or pick a different category above.'
    : 'Drag the white vertex handles on the map to reshape this area.');

// @codescene(disable:"Complex Method", disable:"Large Method")
const SelectedAreaEditor: React.FC<SelectedAreaEditorProps> = ({
  doc,
  selectedAreaId,
  onUpdateAreaCategory,
  onUpdateAreaThreshold,
  onDeleteSelected,
}) => {
  const selected = doc.areas.find((area) => area.id === selectedAreaId) ?? null;
  if (!selected) return null;
  const selectedLayer = getLayerById(doc, selected.layerId);
  const selectedWindow = getWindowById(doc, selected.windowId);
  const selectedCategory = findCategory(selectedLayer, selected.categoryId);
  const hasSelectedCategoryOption = selectedLayer?.categories.some((category) => category.id === selected?.categoryId) ?? false;
  return (
    <div className="winter-form winter-area-editor" aria-label="Selected area">
      <h3 className="winter-area-editor__title">Selected area</h3>
      <dl className="winter-facts">
        <dt>Window</dt>
        <dd>{selectedWindow ? `${selectedWindow.name} · ${formatWindowTime(selectedWindow)}` : 'None'}</dd>
        <dt>Layer</dt>
        <dd>{selectedLayer ? selectedLayer.name : 'Missing layer'}</dd>
      </dl>
      {selectedLayer ? (
        <>
          {selectedLayer.mode === 'probabilistic' ? (
            <AreaProbabilityField
              areaId={selected.id}
              threshold={selected.threshold}
              onUpdateAreaThreshold={onUpdateAreaThreshold}
            />
          ) : null}
          <label className="winter-field">
            <span>Category</span>
            <select
              value={hasSelectedCategoryOption ? selected.categoryId ?? '' : ''}
              onChange={(event) => onUpdateAreaCategory(selected.id, event.target.value || null)}
            >
              <option value="">No category</option>
              {selectedLayer.categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.label} ({category.color})
                </option>
              ))}
            </select>
          </label>
        </>
      ) : null}
      <p className="winter-section__hint">{getSelectedAreaHint(selectedCategory)}</p>
      <button type="button" className="winter-btn winter-btn--small winter-btn--danger" onClick={onDeleteSelected}>
        <Trash2 aria-hidden="true" /> Delete area
      </button>
    </div>
  );
};

export const AreasPanel: React.FC<AreasPanelProps> = ({
  doc,
  layout,
  tool,
  selectedAreaId,
  onSelectArea,
  onSetTool,
  onDeleteSelected,
  onUpdateAreaCategory,
  onUpdateAreaThreshold,
}) => {
  const activeWindow = getActiveWindow(doc);
  const activeLayer = getActiveLayer(doc);
  const areasInActiveWindow = getAreasInWindow(doc, activeWindow?.id ?? null);
  const unlinkedAreas = getUnlinkedAreas(doc);
  const listedAreas = getListedAreas(activeWindow, areasInActiveWindow, unlinkedAreas);
  const notice = getAreasNotice(tool, activeWindow, activeLayer, layout);
  const canDraw = Boolean(activeWindow && activeLayer);

  return (
    <div className="winter-rail__sections">
      <section className="winter-section" aria-label="Areas">
        <AreasHeader activeWindow={activeWindow} activeLayer={activeLayer} areaCount={areasInActiveWindow.length} />

        {notice ? <p className="winter-notice" role="status">{notice}</p> : null}

        {activeWindow && areasInActiveWindow.length === 0 ? (
          <div className="winter-empty">
            <p>No areas in this window yet. Draw one around the feature you want to call out, then pick its category.</p>
            <button
              type="button"
              className="winter-state-action winter-state-action--compact"
              disabled={!canDraw}
              onClick={() => onSetTool('draw')}
            >
              <Pentagon aria-hidden="true" /> Draw an area
            </button>
          </div>
        ) : null}
        {!activeWindow && unlinkedAreas.length === 0 ? (
          <p className="winter-empty">No active time window. Pick or create one in {windowsPlace(layout)}.</p>
        ) : null}
        <AreaList doc={doc} areas={listedAreas} selectedAreaId={selectedAreaId} onSelectArea={onSelectArea} />
        <SelectedAreaEditor
          doc={doc}
          selectedAreaId={selectedAreaId}
          onUpdateAreaCategory={onUpdateAreaCategory}
          onUpdateAreaThreshold={onUpdateAreaThreshold}
          onDeleteSelected={onDeleteSelected}
        />
      </section>
    </div>
  );
};

export default AreasPanel;
