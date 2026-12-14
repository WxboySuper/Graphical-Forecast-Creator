/** Map legend built from the visible layers' custom categories and ranges. */
import React from 'react';
import { formatRange, getLegendLayers, kindLabel, modeLabel, normalizeHex } from './winterModel';
import type { WinterForecastDoc } from './winterTypes';

export const WinterLegend: React.FC<{ doc: WinterForecastDoc }> = ({ doc }) => {
  const layers = getLegendLayers(doc);
  if (layers.length === 0) return null;
  return (
    <aside className="winter-legend" aria-label="Map legend">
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
                  <span className="winter-legend__range">{formatRange(category, layer.mode)}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </aside>
  );
};

export default WinterLegend;
