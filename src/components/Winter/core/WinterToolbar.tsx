/** Floating Winter map toolbar, matching the Mesoscale area toolbar pattern. */
import React from 'react';
import { Hand, Pentagon, Redo2, Square, Trash2, Undo2 } from 'lucide-react';
import type { WinterTool } from './winterTypes';

interface ToolButtonProps {
  label: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}

// skipcq: JS-D1001
const ToolButton: React.FC<ToolButtonProps> = ({ label, pressed, disabled, onClick, children }) => (
  <button
    type="button"
    className="winter-tool"
    aria-label={label}
    title={label}
    aria-pressed={pressed}
    disabled={disabled}
    onClick={onClick}
  >
    {children}
  </button>
);

export interface WinterToolbarProps {
  tool: WinterTool;
  canDraw: boolean;
  canUndo: boolean;
  canRedo: boolean;
  canDelete: boolean;
  onSelectTool: () => void;
  onDrawTool: () => void;
  onAddBox: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onDelete: () => void;
}

// skipcq: JS-D1001
export const WinterToolbar: React.FC<WinterToolbarProps> = ({
  tool,
  canDraw,
  canUndo,
  canRedo,
  canDelete,
  onSelectTool,
  onDrawTool,
  onAddBox,
  onUndo,
  onRedo,
  onDelete,
}) => {
  const drawTitle = canDraw ? 'Draw a polygon' : 'Create a time window and layer first';
  return (
    <div className="winter-toolbar" role="toolbar" aria-label="Winter map tools">
      <ToolButton label="Select and edit areas" pressed={tool === 'select'} onClick={onSelectTool}>
        <Hand aria-hidden="true" />
      </ToolButton>
      <ToolButton label={drawTitle} pressed={tool === 'draw'} disabled={!canDraw} onClick={onDrawTool}>
        <Pentagon aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Add a box in the middle of the view" disabled={!canDraw} onClick={onAddBox}>
        <Square aria-hidden="true" />
      </ToolButton>
      <span className="winter-toolbar__divider" aria-hidden="true" />
      <ToolButton label="Undo" disabled={!canUndo} onClick={onUndo}>
        <Undo2 aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Redo" disabled={!canRedo} onClick={onRedo}>
        <Redo2 aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Delete selected area" disabled={!canDelete} onClick={onDelete}>
        <Trash2 aria-hidden="true" />
      </ToolButton>
    </div>
  );
};

export default WinterToolbar;
