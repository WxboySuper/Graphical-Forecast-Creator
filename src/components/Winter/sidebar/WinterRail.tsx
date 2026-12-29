/** Winter sidebar rail: Forecast, Timeline, and Discuss tabs with a compact save/export footer. */
import { ToolbarFeedbackButton } from '../../Feedback/BetaFeedbackChrome';
import React from 'react';
import { Image as ImageIcon, Save } from 'lucide-react';
import type { WinterForecastController } from '../core/useWinterForecast';
import type { WinterForecastDoc, WinterNotify, WinterTool } from '../core/winterTypes';
import { WindowsPanel, type NewWindowInput } from './panels/WindowsPanel';
import { TimelinePanel, type NewTimelineInput } from './panels/TimelinePanel';
import type { TimelineEditInput, WindowEditInput } from '../core/winterWindowEdits';
import { LayersPanel } from './panels/LayersPanel';
import { AreasPanel } from './panels/AreasPanel';
import { DiscussionPanel } from './panels/DiscussionPanel';

export type WinterRailTab = 'forecast' | 'timeline' | 'discuss';

const RAIL_TABS: Array<{ id: WinterRailTab; label: string }> = [
  { id: 'forecast', label: 'Forecast' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'discuss', label: 'Discuss' },
];

export interface WinterRailProps {
  controller: WinterForecastController;
  tab: WinterRailTab;
  onTabChange: (tab: WinterRailTab) => void;
  compareOpen: boolean;
  notify: WinterNotify;
  onToggleCompare: () => void;
  onSelectWindow: (id: string) => void;
  onAddWindow: (input: NewWindowInput) => void;
  onUpdateWindow: (input: WindowEditInput) => void;
  onRemoveWindow: (id: string) => void;
  onAddTimelineEntry: (input: NewTimelineInput) => void;
  onUpdateTimelineEntry: (input: TimelineEditInput) => void;
  onRemoveTimelineEntry: (id: string) => void;
  onSelectLayer: (id: string) => void;
  onDeleteSelectedArea: () => void;
  onUpdateAreaCategory: (areaId: string, categoryId: string | null) => void;
  onUpdateAreaThreshold: (areaId: string, threshold: number | null) => void;
  onDiscussionChange: (html: string) => void;
  onOpenSave: () => void;
  onOpenExport: () => void;
}

// skipcq: JS-D1001
// @codescene(disable:"Large Method")
export const WinterRail: React.FC<WinterRailProps> = ({
  controller,
  tab,
  onTabChange,
  compareOpen,
  notify,
  onToggleCompare,
  onSelectWindow,
  onAddWindow,
  onUpdateWindow,
  onRemoveWindow,
  onAddTimelineEntry,
  onUpdateTimelineEntry,
  onRemoveTimelineEntry,
  onSelectLayer,
  onDeleteSelectedArea,
  onUpdateAreaCategory,
  onUpdateAreaThreshold,
  onDiscussionChange,
  onOpenSave,
  onOpenExport,
}) => {
  const { doc, updateDoc, tool, selectedAreaId, selectArea, setTool, saveStatus, lastSaved, discussionResetKey } = controller;

  // skipcq: JS-D1001
  const handleTimelineWindowSelect = (id: string): void => {
    onSelectWindow(id);
    onTabChange('forecast');
  };

  // skipcq: JS-0415
  return (
    <div className="winter-rail__layout">
      <div className="winter-rail__scroll">
        <div className="winter-segments winter-rail__tabs" role="group" aria-label="Winter workspace sections">
          {RAIL_TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              className="winter-segment"
              aria-pressed={tab === item.id}
              onClick={() => onTabChange(item.id)}
            >
              {item.label}
              {item.id === 'timeline' && doc.timeline.length > 0 ? ` (${doc.timeline.length})` : ''}
            </button>
          ))}
        </div>

        {tab === 'forecast' ? (
          <div className="winter-rail__sections">
            {/* Keyed on the reset key, so an open edit form closes when another forecast replaces the document. */}
            <WindowsPanel
              key={discussionResetKey}
              doc={doc}
              compareOpen={compareOpen}
              onToggleCompare={onToggleCompare}
              onSelectWindow={onSelectWindow}
              onAddWindow={onAddWindow}
              onUpdateWindow={onUpdateWindow}
              onRemoveWindow={onRemoveWindow}
            />
            <LayersPanel
              doc={doc}
              updateDoc={updateDoc}
              onSelectLayer={onSelectLayer}
              notify={notify}
            />
            <AreasPanel
              doc={doc}
              layout="sidebar"
              tool={tool as WinterTool}
              selectedAreaId={selectedAreaId}
              onSelectArea={selectArea}
              onSetTool={setTool}
              onDeleteSelected={onDeleteSelectedArea}
              onUpdateAreaCategory={onUpdateAreaCategory}
              onUpdateAreaThreshold={onUpdateAreaThreshold}
            />
          </div>
        ) : null}

        {tab === 'timeline' ? (
          <div className="winter-rail__sections">
            <TimelinePanel
              key={discussionResetKey}
              doc={doc}
              onAddTimelineEntry={onAddTimelineEntry}
              onUpdateTimelineEntry={onUpdateTimelineEntry}
              onRemoveTimelineEntry={onRemoveTimelineEntry}
              onSelectWindow={handleTimelineWindowSelect}
            />
          </div>
        ) : null}

        {tab === 'discuss' ? (
          <div className="winter-rail__sections">
            <DiscussionPanel
              discussion={doc.discussion}
              resetKey={discussionResetKey}
              onChange={onDiscussionChange}
            />
          </div>
        ) : null}
      </div>

      <footer className="winter-rail__footer">
        <span className={`winter-autosave${saveStatus === 'saving' ? ' is-saving' : ''}${saveStatus === 'error' ? ' is-error' : ''}`} role="status" title="On-device local autosave">
          <span className="winter-autosave__dot" aria-hidden="true" />
          <span>
            {saveStatus === 'saving' && 'Saving locally…'}
            {saveStatus === 'error' && 'Save failed — export your work'}
            {saveStatus === 'saved' && `Saved locally · ${lastSaved?.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) ?? 'just now'}`}
          </span>
        </span>
        <ToolbarFeedbackButton />
        <div className="winter-rail__footer-actions">
          <button type="button" className="winter-btn winter-btn--small" onClick={onOpenSave}>
            <Save aria-hidden="true" />
            <span>Save / JSON</span>
          </button>
          <button type="button" className="winter-btn winter-btn--small winter-btn--primary-soft" onClick={onOpenExport}>
            <ImageIcon aria-hidden="true" />
            <span>Export</span>
          </button>
        </div>
      </footer>
    </div>
  );
};

export type { WinterForecastDoc, NewTimelineInput, NewWindowInput };
export default WinterRail;
