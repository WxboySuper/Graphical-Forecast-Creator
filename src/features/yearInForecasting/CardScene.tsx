/**
 * Share-card scene: a live canvas preview of the card at its true 1080-wide resolution,
 * a story/post size switch, and a PNG download that renders synchronously from the current
 * model so it never waits for any scene animation.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import type { CardFormat } from './copy';
import type { BaseMapPaths } from './mapProjection';
import type { SceneProps } from './sceneTypes';
import {
  buildShareCardModel,
  CARD_SIZES,
  exportShareCardPng,
  renderShareCardToCanvas,
  shareCardFileName,
} from './shareCard';

export interface CardSceneProps extends SceneProps {
  map: BaseMapPaths | null;
  /** Flips once the GFC fonts finish loading so the canvas redraws with them. */
  fontsReady: boolean;
  /** True when map boundaries failed to load; export then proceeds without map tiles. */
  mapFailed: boolean;
  onReplay: () => void;
}

type ExportState = 'idle' | 'working' | 'done' | 'error';

/** Share-card scene with live preview, size switch, and PNG download. */
export const CardScene: React.FC<CardSceneProps> = ({
  data,
  derived,
  copy,
  map,
  fontsReady,
  mapFailed,
  onReplay,
}) => {
  const [format, setFormat] = useState<CardFormat>('story');
  const [exportState, setExportState] = useState<ExportState>('idle');
  const [lastExport, setLastExport] = useState<CardFormat | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const model = useMemo(() => buildShareCardModel(data, derived), [data, derived]);
  const assetsSettled = fontsReady && (map !== null || mapFailed);
  const waitingMessage = !fontsReady
    ? 'Waiting for fonts before export.'
    : map === null && !mapFailed
      ? 'Waiting for map boundaries before export.'
      : null;
  const mapFallbackMessage = mapFailed && map === null
    ? 'Map boundaries did not load, so the saved card will leave out the map tiles.'
    : null;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderShareCardToCanvas(canvas, model, format, map);
  }, [model, format, map, fontsReady]);

  /** Renders the chosen card size to a PNG blob and triggers a browser download. */
  const handleDownload = async (target: CardFormat) => {
    if (!assetsSettled) return;
    setExportState('working');
    try {
      const blob = await exportShareCardPng(model, target, map);
      if (!blob) throw new Error('Canvas export is unavailable in this browser.');
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = shareCardFileName(target, data.year);
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      setLastExport(target);
      setExportState('done');
    } catch {
      setExportState('error');
    }
  };

  const size = CARD_SIZES[format];

  return (
    <div className="yif-card-scene">
      <div className="yif-card-head">
        <p className="yif-eyebrow">{copy.card.eyebrow}</p>
        <h1 id="yif-heading-card" className="yif-title">
          {copy.card.heading}
        </h1>
        <p className="yif-lede">{copy.card.body}</p>
      </div>

      <div className={`yif-card-preview yif-card-preview--${format}`}>
        <div className="yif-card-preview__frame">
          <canvas
            ref={canvasRef}
            className="yif-card-preview__canvas"
            role="img"
            aria-label={copy.card.previewAlt}
            data-testid="yif-share-card"
          />
        </div>
      </div>

      <div className="yif-card-controls">
        <div className="yif-card__formats" role="group" aria-label="Card size">
          {(['story', 'post'] as const).map((option) => (
            <button
              key={option}
              type="button"
              className={`yif-format${format === option ? ' is-active' : ''}`}
              aria-pressed={format === option}
              onClick={() => {
                setFormat(option);
                setExportState('idle');
              }}
            >
              <strong>{copy.card.formats[option].label}</strong>
              <span>{copy.card.formats[option].dims}</span>
            </button>
          ))}
        </div>
        <div className="yif-card__actions">
          <button
            type="button"
            className="yif-btn yif-btn--primary"
            onClick={() => {
              handleDownload(format);
            }}
            disabled={exportState === 'working' || !assetsSettled}
          >
            <Download size={18} aria-hidden="true" />
            {copy.card.download(format)}
          </button>
          <button type="button" className="yif-btn yif-btn--ghost" onClick={onReplay}>
            <RotateCcw size={16} aria-hidden="true" />
            {copy.card.replay}
          </button>
        </div>
        <p className="yif-card__status" role="status" aria-live="polite">
          {exportState === 'done' && lastExport
            ? `Saved ${copy.card.formats[lastExport].label.toLowerCase()} PNG at ${CARD_SIZES[lastExport].width} × ${CARD_SIZES[lastExport].height}.`
            : exportState === 'error'
              ? 'The PNG could not be created in this browser. Try the other size or reload.'
              : exportState === 'working'
                ? 'Preparing PNG...'
                : waitingMessage
                  ? waitingMessage
                  : mapFallbackMessage
                    ? `${mapFallbackMessage} Ready to export at ${size.width} × ${size.height}.`
                    : `Ready to export at ${size.width} × ${size.height}.`}
        </p>
        <p className="yif-footnote">{copy.card.footnote}</p>
      </div>
    </div>
  );
};

export default CardScene;
