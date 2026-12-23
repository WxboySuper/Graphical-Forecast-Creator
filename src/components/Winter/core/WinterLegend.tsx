/** Map legend built from the visible layers' custom categories and ranges. Collapsed by default so it never covers map polygons. */
import React, { useState } from 'react';
import { Layers } from 'lucide-react';
import { formatRange, getLegendLayers, kindLabel, modeLabel, normalizeHex } from './winterModel';
import type { WinterForecastDoc } from './winterTypes';

// skipcq: JS-D1001
export const WinterLegend: React.FC<{ doc: WinterForecastDoc; forceOpen?: boolean }> = ({ doc, forceOpen = false }) => {
  const [open, setOpen] = useState(false);
  const layers = getLegendLayers(doc);
  if (layers.length === 0) return null;
  const expanded = forceOpen || open;
  return (
    <div className={forceOpen ? 'winter-legend winter-legend--export' : 'winter-legend'}>
      <button
        type="button"
        className="winter-legend__toggle"
        aria-expanded={expanded}
        aria-controls="winter-legend-panel"
        aria-label={expanded ? 'Hide legend' : 'Show legend'}
        onClick={() => setOpen((value) => !value)}
      >
        <Layers aria-hidden="true" />
        <span>Legend</span>
        <span className="winter-legend__count" aria-hidden="true">{layers.length}</span>
      </button>
      {expanded ? (
        <aside id="winter-legend-panel" className="winter-legend__panel" aria-label="Map legend">
          <ul className="winter-legend__list">
            {layers.map(({ layer, categories }) => (
              <li key={layer.id} className="winter-legend__layer">
                <div className="winter-legend__name">
                  {layer.name} <span>({kindLabel(layer)} · {modeLabel(layer)}{layer.threshold ? ` · ≥ ${layer.threshold}` : ''})</span>
                </div>
                <ul className="winter-legend__rows">
                  {categories.map((category) => (
                    <li key={category.id} className="winter-legend__row">
                      <span className="winter-legend__swatch" style={{ background: normalizeHex(category.color, '#38bdf8') }} aria-hidden="true" />
                      <span className="winter-legend__label">{category.label}</span>
                      <span className="winter-legend__range">{formatRange(category, layer.mode, doc.amountUnit)}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </aside>
      ) : null}
    </div>
  );
};

export default WinterLegend;
