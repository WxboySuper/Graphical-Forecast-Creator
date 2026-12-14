/**
 * Side-by-side comparison grid for Winter time windows.
 * Renders a lightweight OpenLayers preview map per window so forecasters can
 * compare overlapping or gapped periods/events side by side without leaving Winter.
 */
import React, { useEffect, useRef } from 'react';
import 'ol/ol.css';
import OLMap from 'ol/Map';
import View from 'ol/View';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import Feature from 'ol/Feature';
import type { Geometry } from 'ol/geom';
import { fromLonLat } from 'ol/proj';
import { Fill, Stroke, Style } from 'ol/style';
import { ArrowLeft } from 'lucide-react';
import { polygonToGeometry } from '../Mesoscale/areas/areaModel';
import { addWinterBasemap } from './WinterMap';
import { getActiveLayer, getWinterUnitSuffix } from './winterPersistence';
import type { WinterUnits, WinterWindow } from './winterTypes';

interface WindowMiniMapProps {
  win: WinterWindow;
}

const WindowMiniMap: React.FC<WindowMiniMapProps> = ({ win }) => {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!hostRef.current) return undefined;
    const source = new VectorSource<Feature<Geometry>>();
    const ordered = [...win.layers].reverse().filter((layer) => layer.visible);

    for (const layer of ordered) {
      const catMap = new Map(layer.categories.map((cat) => [cat.id, cat]));
      for (const poly of layer.polygons) {
        const cat = catMap.get(poly.categoryId);
        if (!cat) continue;
        const geometry = polygonToGeometry(poly.geometry);
        if (!geometry) continue;
        const feature = new Feature({ geometry, fillColor: cat.color });
        source.addFeature(feature);
      }
    }

    const map = new OLMap({
      target: hostRef.current,
      layers: [
        new VectorLayer({
          source,
          zIndex: 200,
          style: (feature) => {
            const color = (feature.get('fillColor') as string) || '#2563eb';
            return new Style({
              fill: new Fill({ color: `${color}7a` }),
              stroke: new Stroke({ color, width: 2 }),
            });
          },
        }),
      ],
      view: new View({
        center: fromLonLat([-82, 41]),
        zoom: 3.8,
      }),
      controls: [],
      interactions: [],
    });

    let cancelled = false;
    void addWinterBasemap(map, () => cancelled);
    map.updateSize();
    return () => {
      cancelled = true;
      map.setTarget(undefined);
    };
  }, [win]);

  return <div ref={hostRef} className="winter-compare-card__map" />;
};

export interface WinterCompareGridProps {
  windows: WinterWindow[];
  activeWindowId: string | null;
  units: WinterUnits;
  onFocusWindow: (windowId: string) => void;
  onExitCompare: () => void;
}

export const WinterCompareGrid: React.FC<WinterCompareGridProps> = ({
  windows,
  activeWindowId,
  units,
  onFocusWindow,
  onExitCompare,
}) => (
  <div className="winter-compare-shell" data-testid="winter-compare-grid">
    <div className="winter-compare-bar">
      <div className="winter-compare-bar__title">
        <strong>Side-by-side windows</strong>
        <span>{windows.length} forecast window{windows.length === 1 ? '' : 's'} (overlaps &amp; gaps allowed)</span>
      </div>
      <button type="button" className="winter-btn" onClick={onExitCompare}>
        <ArrowLeft aria-hidden="true" />
        <span>Back to single map</span>
      </button>
    </div>

    <div className="winter-compare-grid">
      {windows.map((win) => {
        const activeLayer = getActiveLayer(win);
        const suffix = getWinterUnitSuffix(activeLayer, units);
        const isCurrent = win.id === activeWindowId;

        return (
          <article key={win.id} className={`winter-compare-card${isCurrent ? ' is-current' : ''}`}>
            <header className="winter-compare-card__head">
              <div>
                <div className="winter-compare-card__title">
                  <span>{win.name}</span>
                  <span className="winter-badge">{win.kind}</span>
                </div>
                <div className="winter-compare-card__span">{win.span}</div>
              </div>
              <button
                type="button"
                className={`winter-btn${isCurrent ? ' is-primary' : ''}`}
                onClick={() => onFocusWindow(win.id)}
              >
                {isCurrent ? 'Editing' : 'Edit window'}
              </button>
            </header>

            <WindowMiniMap win={win} />

            <footer className="winter-compare-card__foot">
              <div className="winter-compare-card__legend">
                {activeLayer ? activeLayer.categories.map((cat) => (
                  <span key={cat.id} className="winter-compare-chip">
                    <i style={{ backgroundColor: cat.color }} aria-hidden="true" />
                    {cat.label} ({cat.min || '–'}–{cat.max || '–'} {suffix})
                  </span>
                )) : <span>No layers</span>}
              </div>
            </footer>
          </article>
        );
      })}
    </div>
  </div>
);
