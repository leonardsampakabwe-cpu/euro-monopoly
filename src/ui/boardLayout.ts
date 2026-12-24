/** Corners are wider than the other tiles. */
const CORNER = 1.6;
const BOARD_UNITS = CORNER * 2 + 9;
/** How far the tiles reach into the board, as a percentage of its width. */
export const INNER_EDGE = (CORNER / BOARD_UNITS) * 100;
export const TRACKS = `minmax(0, ${CORNER}fr) repeat(9, minmax(0, 1fr)) minmax(0, ${CORNER}fr)`;

export type Side = 'bottom' | 'left' | 'top' | 'right';
export const sideOf = (index: number): Side => (['bottom', 'left', 'top', 'right'] as const)[Math.floor(index / 10) % 4]!;

/** GO is bottom right and play runs clockwise. Rows and columns count from 1 to 11. */
export function cellOf(index: number): { row: number; column: number } {
  const step = index % 10;
  switch (sideOf(index)) {
    case 'bottom': return { row: 11, column: 11 - step };
    case 'left': return { row: 11 - step, column: 1 };
    case 'top': return { row: 1, column: 1 + step };
    case 'right': return { row: 1 + step, column: 11 };
  }
}

/** Middle of a row or column, as a percentage of the board. */
export function middle(track: number): number {
  const units = track === 1 ? CORNER / 2 : track === 11 ? BOARD_UNITS - CORNER / 2 : CORNER + track - 1.5;
  return (units / BOARD_UNITS) * 100;
}
