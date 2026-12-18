/**
 * The SHIFT 2026 wordmark: custom slab letters sliced at a fault line, the top half
 * slipped left over a lime ghost plate and the bottom half slipped right over a magenta
 * ghost plate, with a ticked fault rule through the gap.
 */
import { useId } from 'react';
import { YIF_COLORS } from './brand';
import {
  SHIFT_BOTTOM_OFFSET,
  SHIFT_FAULT_END_X,
  SHIFT_FAULT_START_X,
  SHIFT_GHOST_X,
  SHIFT_LETTERS,
  SHIFT_SEAM_Y,
  SHIFT_TOP_OFFSET,
  SHIFT_VIEWBOX,
} from './shiftLettering';

export interface ShiftWordmarkProps {
  className?: string;
  /** Accessible name; defaults to the word itself. */
  label?: string;
}

interface WordPathsProps {
  color: string;
  offsetX?: number;
  offsetY?: number;
}

/** Renders every custom SHIFT letter as one translated fill. */
const WordPaths: React.FC<WordPathsProps> = ({ color, offsetX = 0, offsetY = 0 }) => (
  <g fill={color} transform={offsetX || offsetY ? `translate(${offsetX} ${offsetY})` : undefined}>
    {SHIFT_LETTERS.map((letter) => (
      <path key={letter.char} d={letter.path} transform={`translate(${letter.x} 0)`} />
    ))}
  </g>
);

/** Fault rule and tick marks that run through the slice gap. */
const FaultRule: React.FC = () => {
  const seamY = SHIFT_SEAM_Y;
  const ticks = [0, 98, 196, 294, 396];
  return (
    <g className="yif-shiftmark__fault" fill="none" strokeLinecap="square">
      <line
        x1={SHIFT_FAULT_START_X}
        y1={seamY}
        x2={SHIFT_FAULT_END_X}
        y2={seamY}
        stroke={YIF_COLORS.magenta}
        strokeWidth={3}
      />
      <path
        d={`M${SHIFT_FAULT_START_X + 14} ${seamY - 8} L${SHIFT_FAULT_START_X} ${seamY} L${SHIFT_FAULT_START_X + 14} ${
          seamY + 8
        } M${SHIFT_FAULT_END_X - 14} ${seamY - 8} L${SHIFT_FAULT_END_X} ${seamY} L${SHIFT_FAULT_END_X - 14} ${seamY + 8}`}
        stroke={YIF_COLORS.magenta}
        strokeWidth={3}
      />
      {ticks.map((tick) => (
        <line key={tick} x1={tick} y1={seamY - 4} x2={tick} y2={seamY + 4} stroke={YIF_COLORS.magenta} strokeWidth={2} />
      ))}
    </g>
  );
};

/** Custom SHIFT lettering with slipped plates, ghost impressions, and fault rule. */
export const ShiftWordmark: React.FC<ShiftWordmarkProps> = ({ className, label = 'SHIFT' }) => {
  const rawId = useId();
  const idBase = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const topClipId = `yif-shift-top-${idBase}`;
  const bottomClipId = `yif-shift-bottom-${idBase}`;
  const [minX, minY] = [SHIFT_VIEWBOX.x, SHIFT_VIEWBOX.y];
  const [viewW, viewH] = [SHIFT_VIEWBOX.width, SHIFT_VIEWBOX.height];
  return (
    <svg
      className={className ? `yif-shiftmark ${className}` : 'yif-shiftmark'}
      viewBox={`${minX} ${minY} ${viewW} ${viewH}`}
      role="img"
      aria-label={label}
      focusable="false"
    >
      <defs>
        <clipPath id={topClipId}>
          <rect x={-60} y={-60} width={620} height={SHIFT_SEAM_Y + 60} />
        </clipPath>
        <clipPath id={bottomClipId}>
          <rect x={-60} y={SHIFT_SEAM_Y} width={620} height={220} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${topClipId})`}>
        <WordPaths color={YIF_COLORS.lime} offsetX={SHIFT_TOP_OFFSET.x + SHIFT_GHOST_X} offsetY={SHIFT_TOP_OFFSET.y} />
        <WordPaths color={YIF_COLORS.ink} offsetX={SHIFT_TOP_OFFSET.x} offsetY={SHIFT_TOP_OFFSET.y} />
      </g>
      <g clipPath={`url(#${bottomClipId})`}>
        <WordPaths
          color={YIF_COLORS.magenta}
          offsetX={SHIFT_BOTTOM_OFFSET.x - SHIFT_GHOST_X}
          offsetY={SHIFT_BOTTOM_OFFSET.y}
        />
        <WordPaths color={YIF_COLORS.ink} offsetX={SHIFT_BOTTOM_OFFSET.x} offsetY={SHIFT_BOTTOM_OFFSET.y} />
      </g>
      <FaultRule />
    </svg>
  );
};

export default ShiftWordmark;
