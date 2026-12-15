/**
 * The SHIFT wordmark, drawn for this recap rather than set in a font. Each letter is a heavy
 * stencil of straight strokes (no curves), built from two printed plates the way a misregistered
 * press run looks: a cobalt plate and a mint plate that does not sit on it.
 *
 * The motif is the gap between the plates. `split` (0 to 1) slides the "SHI" half left and the
 * "FT" half right, against a fixed plate, so the word reads as two halves moving apart along a
 * fault. `split` 0 is the word registered; 1 is the year's full shift. Export never animates, so
 * the card always renders `split` 1.
 */
import type { CSSProperties } from 'react';

const CELL = 100;
const GAP = 16;
const STROKE = 20;
const LETTER_COUNT = 5;
/** Index of the first letter in the right-hand half ("F"). The cut sits between I and F. */
const CUT_INDEX = 3;
export const SHIFT_VIEW_WIDTH = LETTER_COUNT * CELL + (LETTER_COUNT - 1) * GAP;
export const SHIFT_VIEW_HEIGHT = CELL;
/** Room around the glyphs for the halves when they slide apart and the second plate offsets. */
const SHIFT_PAD_X = 30;
const SHIFT_PAD_Y = 8;

/** Stroke paths for each letter, in a 100 by 100 cell. Centre lines; the stroke is STROKE wide. */
const GLYPHS: Record<'S' | 'H' | 'I' | 'F' | 'T', string> = {
  S: 'M92 10H12V46H88V90H8',
  H: 'M12 0V100M88 0V100M12 50H88',
  I: 'M50 0V100',
  F: 'M92 10H12V100M12 50H72',
  T: 'M4 10H96M50 10V100',
};

const LETTERS: Array<keyof typeof GLYPHS> = ['S', 'H', 'I', 'F', 'T'];

type Props = {
  /** Width of the wordmark in CSS, for example "100%" or "min(80vw, 720px)". */
  width?: string;
  /** How far the halves have slid apart, 0 to 1. */
  split?: number;
  /** Ink colour of the first plate. */
  plateA?: string;
  /** Colour of the second, offset plate. */
  plateB?: string;
  /** Whether the second plate is printed at all. The card keeps it; tiny sizes may drop it. */
  showPlateB?: boolean;
  className?: string;
  /** Hides the wordmark from assistive tech; the surrounding text carries the name. */
  decorative?: boolean;
};

/** Draws the SHIFT wordmark as two offset plates with a fault between the halves. */
const ShiftWord = ({
  width = '100%',
  split = 1,
  plateA = 'currentColor',
  plateB = '#7fd1ae',
  showPlateB = true,
  className,
  decorative = false,
}: Props) => {
  const style = {
    width,
    '--split': split,
    '--plate-a': plateA,
    '--plate-b': plateB,
  } as CSSProperties;

  const glyph = (letter: keyof typeof GLYPHS, index: number) => {
    const x = index * (CELL + GAP);
    const half = index < CUT_INDEX ? 'left' : 'right';
    return (
      <g key={`${letter}-${index}`} transform={`translate(${x} 0)`}>
        <g className={`yiy-shift-half yiy-shift-${half}`}>
          <path d={GLYPHS[letter]} fill="none" strokeWidth={STROKE} strokeLinejoin="miter" strokeLinecap="butt" />
        </g>
      </g>
    );
  };

  return (
    <svg
      className={`yiy-shiftword${className ? ` ${className}` : ''}`}
      style={style}
      viewBox={`${-SHIFT_PAD_X} ${-SHIFT_PAD_Y} ${SHIFT_VIEW_WIDTH + 2 * SHIFT_PAD_X} ${SHIFT_VIEW_HEIGHT + 2 * SHIFT_PAD_Y}`}
      role={decorative ? 'presentation' : 'img'}
      aria-label={decorative ? undefined : 'SHIFT'}
      aria-hidden={decorative ? true : undefined}
      focusable="false"
    >
      <g className="yiy-shift-plate yiy-shift-plate-a" stroke="var(--plate-a)">
        {LETTERS.map(glyph)}
      </g>
      {showPlateB ? (
        <g className="yiy-shift-plate yiy-shift-plate-b" stroke="var(--plate-b)">
          {LETTERS.map(glyph)}
        </g>
      ) : null}
    </svg>
  );
};

export default ShiftWord;
