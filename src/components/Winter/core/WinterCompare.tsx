/** Side-by-side view of every time window's forecast over the map stage. */
import React from 'react';
import { Clock } from 'lucide-react';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  formatWindowTime,
  getCanvasShapes,
  kindLabel,
  normalizeHex,
  usedCategoriesForWindow,
} from './winterModel';
import type { WinterForecastDoc } from './winterTypes';

const GRID_X = [100, 200, 300, 400, 500, 600, 700, 800, 900];
const GRID_Y = [75, 150, 225, 300, 375, 450, 525];

// skipcq: JS-D1001
const ringsToPath = (rings: Array<Array<[number, number]>>): string =>
  rings.map((ring) => `M${ring.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L')} Z`).join(' ');

// skipcq: JS-D1001
const MiniMap: React.FC<{ doc: WinterForecastDoc; windowId: string }> = ({ doc, windowId }) => {
  const shapes = getCanvasShapes(doc, windowId);
  return (
    <svg className="winter-compare__mini" viewBox={`0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width={CANVAS_WIDTH} height={CANVAS_HEIGHT} className="winter-compare__mini-bg" />
      <g className="winter-compare__mini-grid">
        {GRID_X.map((x) => <line key={`x-${x}`} x1={x} y1={0} x2={x} y2={CANVAS_HEIGHT} />)}
        {GRID_Y.map((y) => <line key={`y-${y}`} x1={0} y1={y} x2={CANVAS_WIDTH} y2={y} />)}
      </g>
      {shapes.map((shape) => (
        <path
          key={shape.areaId}
          d={ringsToPath(shape.rings)}
          fill={shape.color}
          fillRule="evenodd"
          fillOpacity="0.62"
          stroke="rgba(15,23,42,0.5)"
          strokeWidth="2"
        />
      ))}
    </svg>
  );
};

export interface WinterCompareProps {
  doc: WinterForecastDoc;
  onOpenWindow: (windowId: string) => void;
  onExit: () => void;
}

// skipcq: JS-D1001
// @codescene(disable:"Complex Method")
// skipcq: JS-D1001
export const WinterCompare: React.FC<WinterCompareProps> = ({ doc, onOpenWindow, onExit }) => {
  return (
    <section className="winter-compare" aria-label="Time windows side by side">
      <div className="winter-compare__head">
        <div>
          <h2>Side by side</h2>
          <p>Each window keeps its own areas, linked layers, and timeline notes.</p>
        </div>
        <button type="button" className="winter-state-action winter-state-action--compact" onClick={onExit}>
          Exit side by side
        </button>
      </div>
      {doc.windows.length === 0 ? (
        <p className="winter-empty">No time windows yet. Create windows in the Windows tab, then compare them here.</p>
      ) : (
        <div className="winter-compare__grid">
          {doc.windows.map((window) => {
            const areaCount = doc.areas.filter((area) => area.windowId === window.id).length;
            const used = usedCategoriesForWindow(doc, window.id);
            const windowLayers = doc.layers.filter((layer) => layer.visible && doc.areas.some((area) => area.windowId === window.id && area.layerId === layer.id));
            const visibleLayerCount = windowLayers.length;
            const timelineCount = doc.timeline.filter((entry) => entry.windowId === window.id).length;
            const active = window.id === doc.activeWindowId;
            return (
              <article key={window.id} className={`winter-compare__card${active ? ' is-active' : ''}`}>
                <header className="winter-compare__card-head">
                  <div className="winter-compare__title-row">
                    <span className="winter-compare__name">{window.name}</span>
                    <span className={`winter-pill winter-pill--${window.type}`}>{window.type === 'event' ? 'Event' : 'Period'}</span>
                  </div>
                  <span className="winter-compare__time"><Clock aria-hidden="true" />{formatWindowTime(window)}</span>
                </header>
                <div className="winter-compare__map">
                  <MiniMap doc={doc} windowId={window.id} />
                </div>
                <div className="winter-compare__body">
                  <span className="winter-compare__summary">
                    {areaCount} area{areaCount === 1 ? '' : 's'} · {visibleLayerCount} visible layer{visibleLayerCount === 1 ? '' : 's'}
                    {timelineCount > 0 ? ` · ${timelineCount} timeline note${timelineCount === 1 ? '' : 's'}` : ''}
                  </span>
                  {used.length > 0 ? (
                    <div className="winter-compare__chips">
                      {used.slice(0, 4).map(({ layer, category }) => (
                        <span key={`${layer.id}-${category.id}`} className="winter-chip">
                          <span className="winter-chip__swatch" style={{ background: normalizeHex(category.color, '#38bdf8') }} aria-hidden="true" />
                          {category.label}
                        </span>
                      ))}
                      {used.length > 4 ? <span className="winter-chip winter-chip--more">+{used.length - 4}</span> : null}
                    </div>
                  ) : (
                    <span className="winter-compare__notes">No visible areas drawn in this window yet.</span>
                  )}
                  {windowLayers.length > 0 ? (
                    <span className="winter-compare__notes">
                      Layers: {windowLayers.map((layer) => `${layer.name} (${kindLabel(layer)})`).join(', ')}
                    </span>
                  ) : null}
                  <button
                    type="button"
                    aria-pressed={active}
                    className={`winter-state-action winter-state-action--compact winter-compare__open${active ? ' is-active' : ''}`}
                    onClick={() => onOpenWindow(window.id)}
                  >
                    {active ? 'Open this window' : 'Open window'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};

export default WinterCompare;
