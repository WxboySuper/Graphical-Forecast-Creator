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
    <article className="winter-timeline__entry">
      <span className="winter-timeline__time">{entry.time}</span>
      <span className="winter-timeline__text">{entry.text}</span>
      <button
        type="button"
        className={linked ? 'winter-timeline__link' : 'badge'}
        disabled={!linked}
        onClick={() => { if (linked) onSelectWindow(linked.id); }}
      >
        {linked ? `Linked to ${linked.name}` : 'Not linked to a window'}
      </button>
    </article>
  );
}
