/** Winter rail: tabs for windows/timeline, layers/categories, areas, discussion, and file actions. */
import React from 'react';
import type { WinterForecastController } from './useWinterForecast';
import type { WinterCloudState, WinterForecastDoc, WinterTool } from './winterTypes';
import { WindowsPanel, type NewTimelineInput, type NewWindowInput } from './panels/WindowsPanel';
import { LayersPanel, type WinterNotify } from './panels/LayersPanel';
import { AreasPanel } from './panels/AreasPanel';
import { DiscussionPanel } from './panels/DiscussionPanel';
import { FilePanel } from './panels/FilePanel';

export type WinterRailTab = 'windows' | 'layers' | 'areas' | 'discussion' | 'file';

const RAIL_TABS: Array<{ id: WinterRailTab; label: string }> = [
  { id: 'windows', label: 'Windows' },
  { id: 'layers', label: 'Layers' },
  { id: 'areas', label: 'Areas' },
  { id: 'discussion', label: 'Discussion' },
  { id: 'file', label: 'File' },
];

export interface WinterRailProps {
  controller: WinterForecastController;
  tab: WinterRailTab;
  onTabChange: (tab: WinterRailTab) => void;
  compareOpen: boolean;
  windowFormRequestKey: number;
  cloudState: WinterCloudState;
  notify: WinterNotify;
  onToggleCompare: () => void;
  onSelectWindow: (id: string) => void;
  onAddWindow: (input: NewWindowInput) => void;
  onAddTimelineEntry: (input: NewTimelineInput) => void;
  onSelectLayer: (id: string) => void;
  onDeleteSelectedArea: () => void;
  onUpdateAreaCategory: (areaId: string, categoryId: string | null) => void;
  onDiscussionChange: (html: string) => void;
  onOpenCloud: () => void;
  onOpenExport: () => void;
  onNewBlank: () => void;
  onLoadExample: () => void;
}

export const WinterRail: React.FC<WinterRailProps> = ({
  controller,
  tab,
  onTabChange,
  compareOpen,
  windowFormRequestKey,
  cloudState,
  notify,
  onToggleCompare,
  onSelectWindow,
  onAddWindow,
  onAddTimelineEntry,
  onSelectLayer,
  onDeleteSelectedArea,
  onUpdateAreaCategory,
  onDiscussionChange,
  onOpenCloud,
  onOpenExport,
  onNewBlank,
  onLoadExample,
}) => {
  const { doc, updateDoc, replaceDoc, tool, selectedAreaId, selectArea, setTool, saveStatus, lastSaved, discussionResetKey } = controller;
  const activeAreaCount = doc.activeWindowId
    ? doc.areas.filter((area) => area.windowId === doc.activeWindowId).length
    : 0;

  return (
    <div className="winter-rail__scroll">
      <div className="winter-segments winter-rail__tabs" role="group" aria-label="Winter workspace sections">
        {RAIL_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            className="winter-segment"
            aria-pressed={tab === item.id}
            title={item.label}
            onClick={() => onTabChange(item.id)}
          >
            {item.label}{item.id === 'areas' && activeAreaCount > 0 ? ` (${activeAreaCount})` : ''}
          </button>
        ))}
      </div>

      {tab === 'windows' ? (
        <WindowsPanel
          doc={doc}
          compareOpen={compareOpen}
          windowFormRequestKey={windowFormRequestKey}
          onToggleCompare={onToggleCompare}
          onSelectWindow={onSelectWindow}
          onAddWindow={onAddWindow}
          onAddTimelineEntry={onAddTimelineEntry}
        />
      ) : null}

      {tab === 'layers' ? (
        <LayersPanel
          doc={doc}
          updateDoc={updateDoc}
          onSelectLayer={onSelectLayer}
          notify={notify}
        />
      ) : null}

      {tab === 'areas' ? (
        <AreasPanel
          doc={doc}
          tool={tool as WinterTool}
          selectedAreaId={selectedAreaId}
          onSelectArea={selectArea}
          onSetTool={setTool}
          onDeleteSelected={onDeleteSelectedArea}
          onUpdateAreaCategory={onUpdateAreaCategory}
        />
      ) : null}

      {tab === 'discussion' ? (
        <DiscussionPanel
          discussion={doc.discussion}
          resetKey={discussionResetKey}
          onChange={onDiscussionChange}
        />
      ) : null}

      {tab === 'file' ? (
        <FilePanel
          doc={doc}
          updateDoc={updateDoc}
          replaceDoc={replaceDoc}
          saveStatus={saveStatus}
          lastSaved={lastSaved}
          cloudState={cloudState}
          notify={notify}
          onOpenCloud={onOpenCloud}
          onOpenExport={onOpenExport}
          onNewBlank={onNewBlank}
          onLoadExample={onLoadExample}
        />
      ) : null}
    </div>
  );
};

export type { WinterForecastDoc };
export default WinterRail;
