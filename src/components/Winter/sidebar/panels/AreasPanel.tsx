// @codescene(disable:"Overall Code Complexity")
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
import type { WinterForecastDoc, WinterTool } from '../../core/winterTypes';

export interface AreasPanelProps {
  doc: WinterForecastDoc;
  tool: WinterTool;
  selectedAreaId: string | null;
  onSelectArea: (id: string | null) => void;
  onSetTool: (tool: WinterTool) => void;
  onDeleteSelected: () => void;
  onUpdateAreaCategory: (areaId: string, categoryId: string | null) => void;
  onUpdateAreaThreshold: (areaId: string, threshold: number | null) => void;
}

const readThresholdInput = (raw: string): number | null => {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
};

// @codescene(disable:"Complex Method", disable:"Large Method")
export const AreasPanel: React.FC<AreasPanelProps> = ({
  doc,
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
  const areasInActiveWindow = activeWindow ? doc.areas.filter((area) => area.windowId === activeWindow.id) : [];
  const unlinkedAreas = doc.areas.filter((area) => area.windowId === null);
  const listedAreas = activeWindow ? [...areasInActiveWindow, ...unlinkedAreas] : unlinkedAreas;
  const selected = doc.areas.find((area) => area.id === selectedAreaId) ?? null;
  const selectedLayer = selected ? getLayerById(doc, selected.layerId) : null;
  const selectedWindow = selected ? getWindowById(doc, selected.windowId) : null;
  const selectedCategory = selected ? findCategory(selectedLayer, selected.categoryId) : null;
  const hasSelectedCategoryOption = selectedLayer?.categories.some((category) => category.id === selected?.categoryId) ?? false;
  const canDraw = Boolean(activeWindow && activeLayer);

  const notice = (() => {
    if (tool === 'draw') {
      return 'Click to place points, double-click to finish. Backspace removes the last point and Escape cancels.';
    }
    if (!activeWindow) return 'Create a time window in the Windows tab to draw areas.';
    if (!activeLayer) return 'Add a layer in the Layers tab before drawing.';
    return null;
  })();

  return (
    <div className="winter-rail__sections">
      <section className="winter-section" aria-label="Areas">
        <div className="winter-section__head">
          <div>
            <h2 className="winter-section__title">
              {activeWindow ? `Areas in ${activeWindow.name} (${areasInActiveWindow.length})` : 'Areas'}
            </h2>
            <p className="winter-section__hint">
              {activeWindow ? `Draw with ${activeLayer ? activeLayer.name : 'a layer'} selected. Click an area to edit it.` : 'Areas belong to a time window.'}
            </p>
          </div>
        </div>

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
          <p className="winter-empty">No active time window. Pick or create one in the Windows tab.</p>
        ) : null}
        {listedAreas.length > 0 ? (
          <ul className="winter-area-list">
            {listedAreas.map((area) => {
              const layer = getLayerById(doc, area.layerId);
              const category = findCategory(layer, area.categoryId);
              const isSelected = area.id === selectedAreaId;
              const meta = layer
                ? `${layer.name}${category ? ` · ${category.label}` : ' · no category'}${layer.visible ? '' : ' · hidden layer'}${area.windowId === null ? ' · any window' : ''}`
                : 'Missing layer';
              return (
                <li key={area.id}>
                  <button
                    type="button"
                    className="winter-area-row"
                    aria-pressed={isSelected}
                    onClick={() => onSelectArea(area.id)}
                  >
                    <span className="winter-area-row__swatch" style={{ background: categoryColorForArea(doc, area) }} aria-hidden="true" />
                    <span className="winter-area-row__text">
                      <span className="winter-area-row__title">{areaLabel(doc, area)}</span>
                      <span className="winter-area-row__meta">{meta}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}

        {selected ? (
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
                  <label className="winter-field">
                    <span>Probability <em>%</em></span>
                    <input
                      type="number"
                      step="any"
                      inputMode="decimal"
                      value={selected.threshold ?? ''}
                      placeholder="Any"
                      onChange={(event) => onUpdateAreaThreshold(selected.id, readThresholdInput(event.target.value))}
                    />
                  </label>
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
            <p className="winter-section__hint">
              {selectedCategory
                ? 'Drag the white vertex handles on the map to reshape this area, or pick a different category above.'
                : 'Drag the white vertex handles on the map to reshape this area.'}
            </p>
            <button type="button" className="winter-btn winter-btn--small winter-btn--danger" onClick={onDeleteSelected}>
              <Trash2 aria-hidden="true" /> Delete area
            </button>
          </div>
        ) : null}
      </section>
    </div>
  );
};

export default AreasPanel;
