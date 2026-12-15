/**
 * The custom SHIFT lettering for the 2026 recap.
 *
 * Each letter is built by hand on a 5 by 7 block grid. The grid is then cut
 * into three horizontal strata bands, and the bands are slipped sideways
 * against each other, the middle band one way and the outer bands the
 * other, the way sediment layers offset along a fault. A rust layer sits
 * behind the ink layer, shifted a few units further, like a second print
 * run that landed slightly out of register.
 *
 * The same grid data drives the SVG used in the scenes and the canvas
 * drawing on the share card, so the wordmark is one design in both places.
 */
import React from 'react';

/** Block grids, 5 columns by 7 rows, one string per row. 1 is a filled block. */
export const SHIFT_GLYPHS: Record<string, string[]> = {
  S: ['01110', '10001', '10000', '01110', '00001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
};

export const SHIFT_WORD = 'SHIFT';

/** Horizontal band row ranges and how far each band slips at rest, in grid units. */
const BANDS: Array<{ rows: [number, number]; slip: number; enterSlip: number }> = [
  { rows: [0, 1], slip: -1.6, enterSlip: -8 },
  { rows: [2, 4], slip: 2.6, enterSlip: 11 },
  { rows: [5, 6], slip: -1.2, enterSlip: -6 },
];

const CELL = 10;
const GAP = 1.6;
const LETTER_GAP = 9;

/** Total wordmark size in grid units for a given word. */
export const wordmarkSize = (word: string): { width: number; height: number } => {
  const cols = word.length * 5 + (word.length - 1) * (LETTER_GAP / CELL);
  return {
    width: cols * CELL + (cols - 1) * GAP,
    height: 7 * CELL + 6 * GAP,
  };
};

interface ShiftWordmarkProps {
  /** Ink layer colour. */
  ink: string;
  /** Misregistered ghost layer colour. */
  ghost: string;
  /** When true the bands rest at their designed slip. False is the entrance offset. */
  settled: boolean;
  className?: string;
  label?: string;
}

/** SVG wordmark. Bands carry a CSS transform transition, so flipping `settled` slips them into place. */
export const ShiftWordmark: React.FC<ShiftWordmarkProps> = ({ ink, ghost, settled, className, label = 'SHIFT' }) => {
  const { width, height } = wordmarkSize(label);
  const renderLayer = (fill: string, extraDx: number, extraDy: number, keyPrefix: string) =>
    BANDS.map((band, bandIndex) => {
      const dx = (settled ? band.slip : band.enterSlip) + extraDx;
      const cells: React.ReactNode[] = [];
      for (let row = band.rows[0]; row <= band.rows[1]; row += 1) {
        [...label].forEach((letter, letterIndex) => {
          const glyph = SHIFT_GLYPHS[letter] ?? SHIFT_GLYPHS[letter] ?? [];
          const letterOffsetX = letterIndex * (5 * CELL + 4 * GAP + LETTER_GAP);
          [...(glyph[row] ?? '')].forEach((cell, colIndex) => {
            if (cell !== '1') return;
            cells.push(
              <rect
                key={`${keyPrefix}-${bandIndex}-${letterIndex}-${row}-${colIndex}`}
                x={letterOffsetX + colIndex * (CELL + GAP)}
                y={row * (CELL + GAP)}
                width={CELL}
                height={CELL}
              />
            );
          });
        });
      }
      return (
        <g
          key={`${keyPrefix}-band-${bandIndex}`}
          fill={fill}
          style={{
            transform: `translate(${dx}px, ${extraDy}px)`,
            transition: 'transform 950ms cubic-bezier(0.22, 0.8, 0.3, 1)',
            transitionDelay: `${bandIndex * 90}ms`,
          }}
        >
          {cells}
        </g>
      );
    });

  return (
    <svg className={className} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} focusable="false">
      {renderLayer(ghost, 5, 4, 'ghost')}
      {renderLayer(ink, 0, 0, 'ink')}
    </svg>
  );
};

interface DrawWordmarkOptions {
  ink: string;
  ghost: string;
}

/** Canvas version of the same wordmark, drawn at rest (bands slipped). */
export const drawShiftWordmark = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  options: DrawWordmarkOptions
): number => {
  const size = wordmarkSize(SHIFT_WORD);
  const scale = width / size.width;
  const drawLayer = (fill: string, extraDxUnits: number, extraDyUnits: number) => {
    ctx.fillStyle = fill;
    for (const band of BANDS) {
      for (let row = band.rows[0]; row <= band.rows[1]; row += 1) {
        [...SHIFT_WORD].forEach((letter, letterIndex) => {
          const glyph = SHIFT_GLYPHS[letter];
          const letterOffsetX = letterIndex * (5 * CELL + 4 * GAP + LETTER_GAP);
          [...glyph[row]].forEach((cell, colIndex) => {
            if (cell !== '1') return;
            const rectX = x + (letterOffsetX + colIndex * (CELL + GAP) + band.slip + extraDxUnits) * scale;
            const rectY = y + (row * (CELL + GAP) + extraDyUnits) * scale;
            ctx.fillRect(rectX, rectY, CELL * scale, CELL * scale);
          });
        });
      }
    }
  };
  drawLayer(options.ghost, 5, 4);
  drawLayer(options.ink, 0, 0);
  return size.height * scale;
};
