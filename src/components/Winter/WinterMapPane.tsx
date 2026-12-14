/**
 * One Winter map pane: the shared OpenLayers map with this window's polygons,
 * a legend built from the selected layer categories, and, on the active pane,
 * the floating polygon tools the other workspaces use.
 */
import React, { useState } from 'react';
import { Hand, List, Pentagon, PenTool, Trash2, Undo2, Redo2 } from 'lucide-react';
import type { Polygon } from 'geojson';
import { MesoscaleMap } from '../Mesoscale/MesoscaleMap';
import UnofficialBadge from '../Map/UnofficialBadge';
import { WinterPolygonLayer, type WinterMapTool } from './WinterPolygonLayer';
import {
  formatCategoryRange, formatWindowTime,
  type WinterLayer, type WinterState, type WinterTool, type WinterWindow,
} from './winterModel';

const DOMAIN_BOUNDS: [number, number, number, number] = [-125, 24, -66, 50];

interface ToolButtonProps {
  label: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}

/** One floating map toolbar button with an accessible label. */
const ToolButton: React.FC<ToolButtonProps> = ({ label, pressed, disabled, onClick, children }) => (
  <button
    type="button"
    className="mesoscale-tool"
    aria-label={label}
    title={label}
    aria-pressed={pressed}
    disabled={disabled}
    onClick={onClick}
  >
    {children}
  </button>
);

interface WinterLegendProps {
  layer: WinterLayer | undefined;
  window: WinterWindow;
  units: WinterState['units'];
}

/** Legend for the selected layer, using the same frosted treatment as the forecast legend. */
const WinterLegend: React.FC<WinterLegendProps & { mobileOpen: boolean }> = ({ layer, window: win, units, mobileOpen }) => (
  <div className={`winter-map-legend${mobileOpen ? ' is-mobile-open' : ''}`} aria-label={`Legend for ${layer?.name ?? 'no layer'}`}>
    <h3>{layer ? layer.name : 'No layer'}</h3>
    {layer ? (
      <div className="legend-items" role="list">
        {layer.categories.map((category) => (
          <div key={category.id} className="legend-item" role="listitem">
            <span
              className={`legend-color winter-swatch${layer.style === 'Probabilistic' ? ' winter-swatch--prob' : ''}`}
              style={{ backgroundColor: category.color }}
              aria-hidden="true"
            />
            <span>{category.label} · {formatCategoryRange(layer, category, units)}</span>
          </div>
        ))}
      </div>
    ) : (
      <p className="winter-legend-empty">Add a layer to build the legend.</p>
    )}
    <p className="winter-legend-window">{win.name}</p>
  </div>
);

export interface WinterMapPaneProps {
  state: WinterState;
  window: WinterWindow;
  /** True on the active window pane, which owns the drawing interactions. */
  interactive: boolean;
  showLabel: boolean;
  tool: WinterTool;
  selectedPolygonId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  onToolChange: (tool: WinterTool) => void;
  onDrawn: (polygon: Polygon) => void;
  onModified: (id: string, polygon: Polygon) => void;
  onSelectPolygon: (id: string | null) => void;
  onDeletePolygon: (id: string) => void;
  onDeleteSelected: () => void;
  onUndo: () => void;
  onRedo: () => void;
  resolved: ReturnType<typeof import('./winterModel').resolveWindowPolygons>;
}

/** Renders one window map pane with its legend and, when active, polygon tools. */
export const WinterMapPane: React.FC<WinterMapPaneProps> = ({
  state, window: win, interactive, showLabel, tool, selectedPolygonId,
  canUndo, canRedo, onToolChange, onDrawn, onModified, onSelectPolygon,
  onDeletePolygon, onDeleteSelected, onUndo, onRedo, resolved,
}) => {
  const [legendMobileOpen, setLegendMobileOpen] = useState(false);
  const legendLayer = state.layers.find((l) => l.id === state.selectedLayerId) ?? state.layers[0];
  const mapTool: WinterMapTool = interactive ? tool : 'view';
  const toolHint = {
    select: 'Select mode: click a polygon to select its layer and category.',
    draw: 'Draw mode: click the map to place points, double click to finish.',
    edit: 'Edit mode: drag a vertex of the selected polygon.',
    delete: 'Delete mode: click a polygon to remove it.',
  }[tool];

  return (
    <div className="winter-map-pane">
      <MesoscaleMap layers={[]} domainBounds={DOMAIN_BOUNDS}>
        {(map) => (
          <WinterPolygonLayer
            map={map}
            resolved={resolved}
            tool={mapTool}
            selectedId={interactive ? selectedPolygonId : null}
            selectedLayerId={state.selectedLayerId}
            onDrawn={onDrawn}
            onModified={onModified}
            onSelect={interactive ? onSelectPolygon : () => undefined}
            onDelete={interactive ? onDeletePolygon : () => undefined}
          />
        )}
      </MesoscaleMap>
      {showLabel ? (
        <div className="winter-map-pane__label">
          {win.name} · {formatWindowTime(win.startISO)} to {formatWindowTime(win.endISO)}
        </div>
      ) : null}
      <WinterLegend layer={legendLayer} window={win} units={state.units} mobileOpen={legendMobileOpen} />
      {interactive ? (
        <>
          <div className="mesoscale-toolbar winter-map-toolbar" role="toolbar" aria-label="Winter polygon tools">
            <ToolButton label="Select polygons" pressed={tool === 'select'} onClick={() => onToolChange('select')}>
              <Hand aria-hidden="true" />
            </ToolButton>
            <ToolButton label="Draw a polygon" pressed={tool === 'draw'} onClick={() => onToolChange('draw')}>
              <Pentagon aria-hidden="true" />
            </ToolButton>
            <ToolButton label="Edit the selected polygon" pressed={tool === 'edit'} onClick={() => onToolChange('edit')}>
              <PenTool aria-hidden="true" />
            </ToolButton>
            <ToolButton label="Delete polygons" pressed={tool === 'delete'} onClick={() => onToolChange('delete')}>
              <Trash2 aria-hidden="true" />
            </ToolButton>
            <span className="mesoscale-toolbar__divider" aria-hidden="true" />
            <ToolButton label="Undo drawing change" disabled={!canUndo} onClick={onUndo}><Undo2 aria-hidden="true" /></ToolButton>
            <ToolButton label="Redo drawing change" disabled={!canRedo} onClick={onRedo}><Redo2 aria-hidden="true" /></ToolButton>
            <ToolButton label="Delete selected polygon" disabled={!selectedPolygonId} onClick={onDeleteSelected}>
              <Trash2 aria-hidden="true" />
            </ToolButton>
            <ToolButton label="Toggle legend" pressed={legendMobileOpen} onClick={() => setLegendMobileOpen((open) => !open)}>
              <List aria-hidden="true" />
            </ToolButton>
          </div>
          <p className="winter-map-hint" role="status">{toolHint}</p>
        </>
      ) : null}
      <div className="mesoscale-unofficial"><UnofficialBadge /></div>
    </div>
  );
};
