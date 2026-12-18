/**
 * Share-card scene: a live canvas preview of the card at its true 1080-wide resolution,
 * a story/post size switch, and a PNG download that renders synchronously from the current
 * model so it never waits for any scene animation.
 */
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import { trackEvent } from '../../lib/telemetry/events';
import type { CardFormat, YearCopy } from './copy';
import type { BaseMapPaths } from './mapProjection';
import type { SceneProps } from './sceneTypes';
import {
  buildShareCardModel,
  CARD_SIZES,
  exportShareCardPng,
  renderShareCardToCanvas,
  shareCardFileName,
  type ShareCardModel,
} from './shareCard';

export interface CardSceneProps extends SceneProps {
  map: BaseMapPaths | null;
  /** Flips once the GFC fonts finish loading so the canvas redraws with them. */
  fontsReady: boolean;
  /** True when fonts failed or timed out; export proceeds with available fallback fonts. */
  fontsFailed: boolean;
  /** True when map boundaries failed to load; export then proceeds without map tiles. */
  mapFailed: boolean;
  onReplay: () => void;
}

type ExportState = 'idle' | 'working' | 'done' | 'error';
type CardSize = (typeof CARD_SIZES)[CardFormat];

const CARD_FORMATS: readonly CardFormat[] = ['story', 'post'];

interface CardAssetReadiness {
  assetsSettled: boolean;
  waitingMessage: string | null;
  fallbackMessage: string | null;
}

/** Pending warning while bundled fonts still have not settled. */
const fontWaitingMessage = ({
  fontsReady,
  fontsFailed,
}: {
  fontsReady: boolean;
  fontsFailed: boolean;
}): string | null => {
  if (fontsReady || fontsFailed) return null;
  return 'Waiting for fonts before export.';
};

/** Pending warning while map boundaries still have not settled. */
const mapWaitingMessage = ({
  map,
  mapFailed,
}: {
  map: BaseMapPaths | null;
  mapFailed: boolean;
}): string | null => {
  if (map !== null || mapFailed) return null;
  return 'Waiting for map boundaries before export.';
};

/** Warning shown when fonts timed out or failed and export falls back. */
const fontFallbackNote = ({
  fontsReady,
  fontsFailed,
}: {
  fontsReady: boolean;
  fontsFailed: boolean;
}): string | null => {
  if (!fontsFailed || fontsReady) return null;
  return 'Fonts did not finish loading, so the saved card will use available fallback fonts.';
};

/** Warning shown when map boundaries failed and export omits map tiles. */
const mapFallbackNote = ({
  map,
  mapFailed,
}: {
  map: BaseMapPaths | null;
  mapFailed: boolean;
}): string | null => {
  if (!mapFailed || map !== null) return null;
  return 'Map boundaries did not load, so the saved card will leave out the map tiles.';
};

/** Resolves whether export can run now, or which asset is still pending or failed. */
export const getCardAssetReadiness = ({
  fontsReady,
  fontsFailed,
  map,
  mapFailed,
}: {
  fontsReady: boolean;
  fontsFailed: boolean;
  map: BaseMapPaths | null;
  mapFailed: boolean;
}): CardAssetReadiness => {
  const waitingMessage = fontWaitingMessage({ fontsReady, fontsFailed })
    ?? mapWaitingMessage({ map, mapFailed });
  const fallbackNotes = [
    fontFallbackNote({ fontsReady, fontsFailed }),
    mapFallbackNote({ map, mapFailed }),
  ].filter((note): note is string => note !== null);
  return {
    assetsSettled: waitingMessage === null,
    waitingMessage,
    fallbackMessage: fallbackNotes.length ? fallbackNotes.join(' ') : null,
  };
};

/** Triggers a browser download for one exported PNG blob. */
const triggerPngDownload = ({ blob, fileName }: { blob: Blob; fileName: string }): void => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
};

/** Exports the current model to a PNG blob and hands it to the browser. */
const saveShareCardPng = async ({
  model,
  format,
  map,
  year,
}: {
  model: ShareCardModel;
  format: CardFormat;
  map: BaseMapPaths | null;
  year: number;
}): Promise<void> => {
  const blob = await exportShareCardPng(model, format, map);
  if (!blob) throw new Error('Canvas export is unavailable in this browser.');
  triggerPngDownload({ blob, fileName: shareCardFileName(format, year) });
};

interface CardExportOptions {
  model: ShareCardModel;
  map: BaseMapPaths | null;
  year: number;
  assetsSettled: boolean;
  previewFailed: boolean;
}

/** Owns PNG export state and the download action for the share card. */
const useCardExport = ({ model, map, year, assetsSettled, previewFailed }: CardExportOptions) => {
  const [exportState, setExportState] = useState<ExportState>('idle');
  const [lastExport, setLastExport] = useState<CardFormat | null>(null);

  const resetExport = () => setExportState('idle');

  /** Renders the chosen card size to a PNG and triggers a browser download. */
  const handleDownload = async (target: CardFormat) => {
    if (!assetsSettled || previewFailed) return;
    setExportState('working');
    try {
      await saveShareCardPng({ model, format: target, map, year });
      trackEvent('year_in_forecasting_card_downloaded', target);
      setLastExport(target);
      setExportState('done');
    } catch {
      setExportState('error');
    }
  };

  return { exportState, lastExport, handleDownload, resetExport };
};

interface CardStatusOptions {
  exportState: ExportState;
  lastExport: CardFormat | null;
  copy: YearCopy;
  size: CardSize;
  previewFailed: boolean;
  waitingMessage: string | null;
  fallbackMessage: string | null;
}

/** Human status line shown under the card controls. */
const cardStatusMessage = ({
  exportState,
  lastExport,
  copy,
  size,
  previewFailed,
  waitingMessage,
  fallbackMessage,
}: CardStatusOptions): string => {
  if (previewFailed) {
    return 'The card preview could not be drawn in this browser, so export is unavailable.';
  }
  if (exportState === 'done' && lastExport) {
    const savedSize = CARD_SIZES[lastExport];
    return `Saved ${copy.card.formats[lastExport].label.toLowerCase()} PNG at ${savedSize.width} × ${savedSize.height}.`;
  }
  if (exportState === 'error') {
    return 'The PNG could not be created in this browser. Try the other size or reload.';
  }
  if (exportState === 'working') return 'Preparing PNG...';
  if (waitingMessage) return waitingMessage;
  const ready = `Ready to export at ${size.width} × ${size.height}.`;
  return fallbackMessage ? `${fallbackMessage} ${ready}` : ready;
};

interface CardHeadingProps {
  copy: YearCopy;
}

const CardHeading: React.FC<CardHeadingProps> = ({ copy }) => (
  <div className="yif-card-head">
    <p className="yif-eyebrow">{copy.card.eyebrow}</p>
    <h1 id="yif-heading-card" className="yif-title">
      {copy.card.heading}
    </h1>
    <p className="yif-lede">{copy.card.body}</p>
  </div>
);

interface CardPreviewProps {
  copy: YearCopy;
  format: CardFormat;
  canvasRef: RefObject<HTMLCanvasElement | null>;
}

const CardPreview: React.FC<CardPreviewProps> = ({ copy, format, canvasRef }) => (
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
);

interface CardFormatPickerProps {
  copy: YearCopy;
  format: CardFormat;
  disabled: boolean;
  onSelect: (format: CardFormat) => void;
}

const CardFormatPicker: React.FC<CardFormatPickerProps> = ({ copy, format, disabled, onSelect }) => (
  <div className="yif-card__formats" role="group" aria-label="Card size">
    {CARD_FORMATS.map((option) => (
      <button
        key={option}
        type="button"
        className={`yif-format${format === option ? ' is-active' : ''}`}
        aria-pressed={format === option}
        disabled={disabled}
        onClick={() => onSelect(option)}
      >
        <strong>{copy.card.formats[option].label}</strong>
        <span>{copy.card.formats[option].dims}</span>
      </button>
    ))}
  </div>
);

interface CardActionButtonsProps {
  copy: YearCopy;
  format: CardFormat;
  exportState: ExportState;
  assetsSettled: boolean;
  previewFailed: boolean;
  onDownload: () => void;
  onReplay: () => void;
}

const CardActionButtons: React.FC<CardActionButtonsProps> = ({
  copy,
  format,
  exportState,
  assetsSettled,
  previewFailed,
  onDownload,
  onReplay,
}) => (
  <div className="yif-card__actions">
    <button
      type="button"
      className="yif-btn yif-btn--primary"
      onClick={onDownload}
      disabled={exportState === 'working' || !assetsSettled || previewFailed}
    >
      <Download size={18} aria-hidden="true" />
      {copy.card.download(format)}
    </button>
    <button type="button" className="yif-btn yif-btn--ghost" onClick={onReplay}>
      <RotateCcw size={16} aria-hidden="true" />
      {copy.card.replay}
    </button>
  </div>
);

interface CardControlsProps {
  copy: YearCopy;
  format: CardFormat;
  exportState: ExportState;
  assetsSettled: boolean;
  previewFailed: boolean;
  status: string;
  onFormatChange: (format: CardFormat) => void;
  onDownload: () => void;
  onReplay: () => void;
}

const CardControls: React.FC<CardControlsProps> = ({
  copy,
  format,
  exportState,
  assetsSettled,
  previewFailed,
  status,
  onFormatChange,
  onDownload,
  onReplay,
}) => (
  <div className="yif-card-controls">
    <CardFormatPicker
      copy={copy}
      format={format}
      disabled={exportState === 'working'}
      onSelect={onFormatChange}
    />
    <CardActionButtons
      copy={copy}
      format={format}
      exportState={exportState}
      assetsSettled={assetsSettled}
      previewFailed={previewFailed}
      onDownload={onDownload}
      onReplay={onReplay}
    />
    <p className="yif-card__status" role="status" aria-live="polite">
      {status}
    </p>
    <p className="yif-footnote">{copy.card.footnote}</p>
  </div>
);

interface CardSceneControllerOptions {
  data: CardSceneProps['data'];
  derived: CardSceneProps['derived'];
  copy: CardSceneProps['copy'];
  map: CardSceneProps['map'];
  fontsReady: CardSceneProps['fontsReady'];
  fontsFailed: CardSceneProps['fontsFailed'];
  mapFailed: CardSceneProps['mapFailed'];
}

/** Owns preview size, canvas drawing, and export state for the card scene. */
const useCardSceneController = ({
  data,
  derived,
  copy,
  map,
  fontsReady,
  fontsFailed,
  mapFailed,
}: CardSceneControllerOptions) => {
  const [format, setFormat] = useState<CardFormat>('story');
  const [previewFailed, setPreviewFailed] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const model = useMemo(() => buildShareCardModel(data, derived), [data, derived]);
  const readiness = getCardAssetReadiness({ fontsReady, fontsFailed, map, mapFailed });
  const { exportState, lastExport, handleDownload, resetExport } = useCardExport({
    model,
    map,
    year: data.year,
    assetsSettled: readiness.assetsSettled,
    previewFailed,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let drawn = false;
    try {
      drawn = renderShareCardToCanvas(canvas, model, format, map);
    } catch {
      drawn = false;
    }
    setPreviewFailed(!drawn);
  }, [model, format, map, fontsReady]);

  /** Switches preview size and clears the previous export status while idle. */
  const selectFormat = (next: CardFormat) => {
    if (exportState === 'working') return;
    setFormat(next);
    resetExport();
  };
  const download = () => {
    handleDownload(format);
  };
  const status = cardStatusMessage({
    exportState,
    lastExport,
    copy,
    size: CARD_SIZES[format],
    previewFailed,
    waitingMessage: readiness.waitingMessage,
    fallbackMessage: readiness.fallbackMessage,
  });
  return {
    format,
    canvasRef,
    exportState,
    assetsSettled: readiness.assetsSettled,
    previewFailed,
    status,
    selectFormat,
    download,
  };
};

/** Share-card scene with live preview, size switch, and PNG download. */
export const CardScene: React.FC<CardSceneProps> = ({
  data,
  derived,
  copy,
  map,
  fontsReady,
  fontsFailed,
  mapFailed,
  onReplay,
}) => {
  const controller = useCardSceneController({ data, derived, copy, map, fontsReady, fontsFailed, mapFailed });

  return (
    <div className="yif-card-scene">
      <CardHeading copy={copy} />
      <CardPreview copy={copy} format={controller.format} canvasRef={controller.canvasRef} />
      <CardControls
        copy={copy}
        format={controller.format}
        exportState={controller.exportState}
        assetsSettled={controller.assetsSettled}
        previewFailed={controller.previewFailed}
        status={controller.status}
        onFormatChange={controller.selectFormat}
        onDownload={controller.download}
        onReplay={onReplay}
      />
    </div>
  );
};

export default CardScene;
