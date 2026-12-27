/**
 * Action group for the integrated forecast toolbar's tabs. It renders the
 * controls associated with the active tab and delegates state changes upward.
 */
import React from 'react';
import {
  ArrowDownUp,
  CheckCircle,
  Copy,
  History,
  Image as ImageIcon,
  Redo2,
  Trash2,
  Undo2,
} from 'lucide-react';
import { Button } from '../ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { cn } from '../../lib/utils';
import { flag } from '../../config/flags';
import type { ForecastWorkspaceController } from '../ForecastWorkspace/useForecastWorkspaceController';

export interface TabbedToolbarActionItem {
  key: string;
  label: string;
  description: string;
  icon: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  variant?: 'outline' | 'destructive';
  tone: 'utility' | 'primary' | 'danger';
  accentClass: string;
}

export interface TabbedToolbarActionGroups {
  history: TabbedToolbarActionItem[];
  file: TabbedToolbarActionItem[];
  completion: TabbedToolbarActionItem[];
  destructive: TabbedToolbarActionItem[];
}

/** Partitions Tools-tab actions into the groups shown by the toolbar. */
export const groupTabbedToolbarActions = (
  actionItems: TabbedToolbarActionItem[],
): TabbedToolbarActionGroups => ({
  history: actionItems.filter((item) => ['undo', 'redo', 'history', 'copy'].includes(item.key)),
  file: actionItems.filter((item) => ['transfer', 'export-image'].includes(item.key)),
  completion: actionItems.filter((item) => item.key === 'complete'),
  destructive: actionItems.filter((item) => item.key === 'reset'),
});

/** Returns the action items displayed in the Tools tab. */
export const getTabbedToolbarActionItems = (
  controller: ForecastWorkspaceController,
): TabbedToolbarActionItem[] => [
  {
    key: 'undo',
    label: 'Undo',
    description: 'Ctrl/Cmd+Z',
    icon: <Undo2 className="h-4 w-4" />,
    onClick: controller.onUndo,
    disabled: !controller.canUndo,
    tone: 'utility',
    accentClass: 'bg-amber-500/15 text-amber-700',
  },
  {
    key: 'redo',
    label: 'Redo',
    description: 'Ctrl/Cmd+Y',
    icon: <Redo2 className="h-4 w-4" />,
    onClick: controller.onRedo,
    disabled: !controller.canRedo,
    tone: 'utility',
    accentClass: 'bg-amber-500/15 text-amber-700',
  },
  {
    key: 'transfer',
    label: 'Import / Export',
    description: 'JSON, package, KML, and KMZ',
    icon: <ArrowDownUp className="h-4 w-4" />,
    onClick: () => controller.onOpenTransferModal('export'),
    disabled: controller.isTransferBusy,
    tone: 'primary',
    accentClass: 'bg-emerald-500/15 text-emerald-700',
  },
  {
    key: 'export-image',
    label: 'Map image',
    description: 'Ctrl/Cmd+E',
    icon: <ImageIcon className="h-4 w-4" />,
    onClick: controller.onInitiateExport,
    disabled: controller.isExporting,
    tone: 'primary',
    accentClass: 'bg-orange-500/15 text-orange-700',
  },
  {
    key: 'history',
    label: 'History',
    description: 'Reopen saved sessions',
    icon: <History className="h-4 w-4" />,
    onClick: controller.onOpenHistoryModal,
    tone: 'utility',
    accentClass: 'bg-cyan-500/15 text-cyan-700',
  },
  {
    key: 'copy',
    label: 'Copy',
    description: 'Pull from another day',
    icon: <Copy className="h-4 w-4" />,
    onClick: controller.onOpenCopyModal,
    tone: 'utility',
    accentClass: 'bg-teal-500/15 text-teal-700',
  },
  ...(flag('forecastWorkflowV2')
    ? [{
        key: 'complete',
        label: 'Complete',
        description: 'Validate and complete cycle',
        icon: <CheckCircle className="h-4 w-4" />,
        onClick: controller.onOpenCompletionModal,
        tone: 'primary' as const,
        accentClass: 'bg-emerald-500/15 text-emerald-700',
      }]
    : []),
  {
    key: 'reset',
    label: 'Reset All',
    description: 'Clear every polygon',
    icon: <Trash2 className="h-4 w-4" />,
    onClick: controller.onOpenResetConfirm,
    variant: 'destructive',
    tone: 'danger',
    accentClass: 'bg-red-500/15 text-red-700',
  },
];

/** Actions whose icon is familiar enough to stand alone in the compact row. */
const ICON_ONLY_ACTIONS = ['undo', 'redo'];

/** Text and icon treatment of a tile, which differs between the labelled strip and the compact row. */
const getTileContent = (item: TabbedToolbarActionItem, compact: boolean) => {
  if (!compact) {
    return {
      iconClass: ['rounded-lg p-1.5', item.accentClass],
      label: item.label,
      ariaLabel: undefined,
      tooltip: item.description,
    };
  }
  const iconOnly = ICON_ONLY_ACTIONS.includes(item.key);
  return {
    iconClass: undefined,
    label: iconOnly ? null : item.label,
    ariaLabel: iconOnly ? item.label : undefined,
    tooltip: `${item.label}: ${item.description}`,
  };
};

/** Renders one workspace action tile in the Tools tab. */
export const TabbedToolbarActionTile: React.FC<{ item: TabbedToolbarActionItem; compact?: boolean }> = ({ item, compact = false }) => {
  const content = getTileContent(item, compact);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant={item.variant ?? 'outline'}
          className={cn(
            'tabbed-integrated-toolbar__action-tile h-10 shrink-0 justify-start rounded-xl px-2.5 text-left text-xs',
            item.variant !== 'destructive' && 'bg-background',
            item.tone === 'utility' && 'tabbed-integrated-toolbar__action-tile--utility',
            item.tone === 'primary' && 'tabbed-integrated-toolbar__action-tile--primary',
            item.tone === 'danger' && 'tabbed-integrated-toolbar__action-tile--danger',
            compact && 'h-9 gap-1.5 rounded-lg px-2',
          )}
          aria-label={content.ariaLabel}
          onClick={item.onClick}
          disabled={item.disabled}
        >
          <span className={cn('tabbed-integrated-toolbar__action-icon', content.iconClass)}>{item.icon}</span>
          {content.label && <span className="font-semibold">{content.label}</span>}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        <p>{content.tooltip}</p>
      </TooltipContent>
    </Tooltip>
  );
};

/** Groups related action tiles under one Tools-tab label. */
export const TabbedToolbarActionGroup: React.FC<{
  label: string;
  items: TabbedToolbarActionItem[];
  tone?: 'default' | 'danger';
}> = ({ label, items, tone = 'default' }) => {
  if (items.length === 0) return null;

  return (
    <div
      className={cn(
        'tabbed-integrated-toolbar__action-group flex shrink-0 flex-nowrap items-center gap-2.5',
        tone === 'danger' && 'tabbed-integrated-toolbar__action-group--danger',
      )}
    >
      <span className="tabbed-integrated-toolbar__action-group-label shrink-0">{label}</span>
      <div className="flex flex-wrap items-center gap-2">
        {items.map((item) => <TabbedToolbarActionTile key={item.key} item={item} />)}
      </div>
    </div>
  );
};
