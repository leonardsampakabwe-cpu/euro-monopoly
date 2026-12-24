import { MathUtils } from 'three';
import { cellOf, middle } from '../boardLayout';

// The board is flat on the page. The camera looks down at it at an angle, so pieces and buildings stand up from it.
// Lengths are percentages of the board width.
const VIEW_ANGLE = MathUtils.degToRad(42);
export const SIN = Math.sin(VIEW_ANGLE);
export const COS = Math.cos(VIEW_ANGLE);

/** A place on the board, from its top left corner. */
export type Point = [x: number, y: number];

export function tileCenter(tile: number): Point {
  const { row, column } = cellOf(tile);
  return [middle(column), middle(row)];
}

/** Where a place on the board is in the scene. */
export const groundAt = ([x, y]: Point): { x: number; z: number } => ({ x: x - 50, z: (y - 50) / SIN });

export const between = (a: Point, b: Point, t: number): Point => [MathUtils.lerp(a[0], b[0], t), MathUtils.lerp(a[1], b[1], t)];
