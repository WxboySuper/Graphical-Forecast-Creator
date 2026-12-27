/**
 * Custom SHIFT lettering, built for the 2026 recap.
 *
 * Five chamfered slab letters are drawn as polygons (not set in a font), then the whole word
 * is sliced along a horizontal fault line: the top plate slips left and the bottom plate
 * slips right, with a ghost impression on each half. The same geometry feeds the SVG
 * wordmark in the scenes and the canvas wordmark on the share card.
 */

export interface ShiftLetter {
  char: string;
  x: number;
  width: number;
  path: string;
}

interface RawLetter {
  char: string;
  width: number;
  path: string;
}

const RAW_LETTERS: ReadonlyArray<RawLetter> = [
  {
    char: 'S',
    width: 70,
    path: 'M8 0 H62 L70 8 V21 H21 V49 H70 V111 L62 120 H8 L0 111 V99 H49 V70 H0 V8 Z',
  },
  {
    char: 'H',
    width: 78,
    path: 'M8 0 H22 V49 H56 V0 H70 L78 8 V112 L70 120 H56 V71 H22 V120 H8 L0 112 V8 Z',
  },
  {
    char: 'I',
    width: 22,
    path: 'M6 0 H16 L22 6 V114 L16 120 H6 L0 114 V6 Z',
  },
  {
    char: 'F',
    width: 70,
    path: 'M8 0 H62 L70 8 V22 H22 V47 H56 V68 H22 V120 H8 L0 112 V8 Z',
  },
  {
    char: 'T',
    width: 78,
    path: 'M8 0 H70 L78 8 V22 H50 V112 L42 120 H36 L28 112 V22 H0 V8 Z',
  },
];

const LETTER_GAP = 20;

/** Places the five letters left to right with even gaps. */
const placeLetters = (): ShiftLetter[] => {
  let cursor = 0;
  return RAW_LETTERS.map((letter) => {
    const placed = { ...letter, x: cursor };
    cursor += letter.width + LETTER_GAP;
    return placed;
  });
};

export const SHIFT_LETTERS: ReadonlyArray<ShiftLetter> = placeLetters();

/** Total unsliced word width, from the left edge of S to the right edge of T. */
export const SHIFT_WORD_WIDTH = SHIFT_LETTERS.reduce((width, letter) => Math.max(width, letter.x + letter.width), 0);

/** Horizontal slice line through the letters. */
export const SHIFT_SEAM_Y = 60;

/** Slip offsets applied to the top and bottom plates at the fault. */
export const SHIFT_TOP_OFFSET = { x: -12, y: -5 } as const;
export const SHIFT_BOTTOM_OFFSET = { x: 12, y: 5 } as const;

/** Horizontal misregistration of the ghost plates behind each half. */
export const SHIFT_GHOST_X = 14;

/** Extent of the fault rule drawn through the gap. */
export const SHIFT_FAULT_START_X = -18;
export const SHIFT_FAULT_END_X = SHIFT_WORD_WIDTH + 22;

/** ViewBox with room for both slipped halves, the ghost plates, and the fault ticks. */
export const SHIFT_VIEWBOX = { x: -28, y: -18, width: 466, height: 162 } as const;

/** Aspect ratio of the wordmark viewBox, helpful for sizing canvas and DOM placements. */
export const SHIFT_ASPECT = SHIFT_VIEWBOX.width / SHIFT_VIEWBOX.height;
