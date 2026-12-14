/**
 * One storm timeline entry: time, text, and its optional window link.
 */
import type { WinterTimelineEntry, WinterWindow } from './winterModel';

interface Props {
  entry: WinterTimelineEntry;
  windows: WinterWindow[];
  onSelectWindow: (id: string) => void;
}

/** Renders one timeline entry with its optional window link. */
export function TimelineEntryItem({ entry, windows, onSelectWindow }: Props) {
  const linked = entry.windowId ? windows.find((w) => w.id === entry.windowId) : undefined;
  return (
    <div role="listitem" className="winter-timeline__entry">
      <span className="winter-timeline__time">{entry.time}</span>
      <span className="winter-timeline__text">{entry.text}</span>
      {linked ? (
        <button type="button" className="winter-timeline__link" onClick={() => onSelectWindow(linked.id)}>
          Linked to {linked.name}
        </button>
      ) : (
        <span className="badge">Not linked to a window</span>
      )}
    </div>
  );
}
