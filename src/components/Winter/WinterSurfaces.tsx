/**
 * Winter's Discussion and Review surfaces. Discussion is a plain writing surface
 * saved with the forecast; Review summarises what is drawn and offers the PNG
 * and JSON exports.
 */
import React, { useEffect, useState } from 'react';
import { Button } from '../ui/button';
import { Textarea } from '../ui/textarea';
import { buildWinterLegend } from './winterExport';
import type { WinterAction, WinterForecast } from './winterModel';

export const WinterDiscussion: React.FC<{ forecast: WinterForecast; dispatch: (action: WinterAction) => void }> = ({ forecast, dispatch }) => {
  const [draft, setDraft] = useState(forecast.discussion);
  useEffect(() => {
    setDraft(forecast.discussion);
  }, [forecast.discussion]);
  const words = draft.trim() ? draft.trim().split(/\s+/).length : 0;
  return (
    <section className="winter-surface winter-discussion" aria-label="Winter discussion">
      <h2 className="winter-surface__title">Discussion</h2>
      <p className="winter-muted">Written with your forecast. Saved when you leave the field.</p>
      <Textarea
        aria-label="Discussion text"
        className="winter-discussion__text"
        placeholder="Why this forecast looks the way it does"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (draft !== forecast.discussion) dispatch({ type: 'setDiscussion', text: draft });
        }}
      />
      <p className="winter-muted small">{words} {words === 1 ? 'word' : 'words'}</p>
    </section>
  );
};

export interface WinterReviewProps {
  forecast: WinterForecast;
  exporting: boolean;
  onExportPng: () => void;
  onExportJson: () => void;
}

export const WinterReview: React.FC<WinterReviewProps> = ({ forecast, exporting, onExportPng, onExportJson }) => {
  const legend = buildWinterLegend(forecast);
  const shapeCount = forecast.shapes.length;
  return (
    <section className="winter-surface winter-review" aria-label="Winter review and export">
      <h2 className="winter-surface__title">Review and export</h2>
      <dl className="winter-review__stats">
        <div><dt>Time windows</dt><dd>{forecast.windows.length}</dd></div>
        <div><dt>Layers</dt><dd>{forecast.layers.length}</dd></div>
        <div><dt>Shapes</dt><dd>{shapeCount}</dd></div>
        <div><dt>Timeline entries</dt><dd>{forecast.timeline.length}</dd></div>
      </dl>
      <div className="winter-review__actions">
        <Button type="button" onClick={onExportPng} disabled={exporting || forecast.windows.length === 0}>
          {exporting ? 'Making image…' : 'Export map image (PNG)'}
        </Button>
        <Button type="button" variant="outline" onClick={onExportJson}>Export JSON</Button>
      </div>
      <p className="winter-muted small">The image shows the map as it looks now, with a legend made from your categories. It is labelled unofficial.</p>
      <h3 className="winter-surface__subtitle">Legend preview</h3>
      {legend.length === 0 ? (
        <p className="winter-muted">No visible layers. Add a layer and turn it on to build a legend.</p>
      ) : (
        <ul className="winter-legend-preview">
          {legend.map((row) => (
            <li key={`${row.layer}-${row.label}`}>
              <span className="winter-swatch" style={{ background: row.color }} aria-hidden="true" />
              <span>{row.layer}: {row.label}</span>
              <span className="winter-muted">{row.range}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
