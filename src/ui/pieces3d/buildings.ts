import {
  BoxGeometry, BufferAttribute, Color, CylinderGeometry, Euler, ExtrudeGeometry, Matrix4, PlaneGeometry, Quaternion, Shape, SphereGeometry, Vector2,
  Vector3, type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Everything stands on y = 0. The buildings have their front towards +z. A house is about 1 wide and 1.2 high,
// a hotel about 1.6 wide and 1.8 high. Flags are measured in lengths of the board.

const WALL = '#fff1d0';
const STONE = '#d9d3c2';
const WHITE = '#ffffff';
const WOOD = '#7b4824';
const BRICK = '#b9563b';
const LIT = '#ffcf4d';
const GLASS = '#5aa6cf';
const GOLD = '#ffc526';
const GREEN = '#2ba35a';
const DEEP_GREEN = '#1b7a41';
const RED = '#dc3a2f';
const DEEP_RED = '#a8241c';

type Place = [x: number, y: number, z: number];
interface Part {
  shape: BufferGeometry;
  color: string;
  at?: Place;
  turn?: Place;
}

/** Joins colored parts into one shape, so a board full of buildings is still quick to draw. */
function join(parts: Part[]): BufferGeometry {
  return mergeGeometries(parts.map(({ shape, color, at = [0, 0, 0], turn = [0, 0, 0] }) => {
    const geometry = shape.index ? shape.toNonIndexed() : shape;
    geometry.applyMatrix4(new Matrix4().compose(new Vector3(...at), new Quaternion().setFromEuler(new Euler(...turn)), new Vector3(1, 1, 1)));
    geometry.deleteAttribute('uv');
    const paint = new Color(color).toArray();
    const colors = new Float32Array(geometry.getAttribute('position').count * 3);
    for (let i = 0; i < colors.length; i += 3) colors.set(paint, i);
    geometry.setAttribute('color', new BufferAttribute(colors, 3));
    return geometry;
  }));
}

const box = (x: number, y: number, z: number) => new BoxGeometry(x, y, z);

/** A front view (x, y) given some depth, centered on z = 0. */
function slab(points: [number, number][], depth: number): BufferGeometry {
  const geometry = new ExtrudeGeometry(new Shape(points.map(([x, y]) => new Vector2(x, y))), { depth, bevelEnabled: false });
  return geometry.translate(0, 0, -depth / 2);
}

/** A window with a white frame. `side` 0 is in the front wall, 1 in the right wall, -1 in the left wall. */
function glass([x, y, z]: Place, width: number, height: number, color: string, side = 0): Part[] {
  const turn: Place = [0, (side * Math.PI) / 2, 0];
  return [
    { shape: box(width + 0.07, height + 0.07, 0.03), color: WHITE, at: [x, y, z], turn },
    { shape: box(width, height, 0.05), color, at: [x, y, z], turn },
  ];
}

export function houseShape(): BufferGeometry {
  const slope = Math.atan2(0.42, 0.44);
  return join([
    { shape: box(1.08, 0.07, 1.06), color: STONE, at: [0, 0.035, 0] },
    { shape: slab([[-0.42, 0], [0.42, 0], [0.42, 0.54], [0, 0.95], [-0.42, 0.54]], 0.86), color: WALL },
    { shape: box(0.76, 0.1, 1.08), color: GREEN, at: [0.29, 0.74, 0], turn: [0, 0, -slope] },
    { shape: box(0.76, 0.1, 1.08), color: GREEN, at: [-0.29, 0.74, 0], turn: [0, 0, slope] },
    { shape: new CylinderGeometry(0.07, 0.07, 1.1, 8), color: DEEP_GREEN, at: [0, 1, 0], turn: [Math.PI / 2, 0, 0] },
    { shape: box(0.19, 0.42, 0.19), color: BRICK, at: [0.24, 1, -0.2] },
    { shape: box(0.25, 0.06, 0.25), color: STONE, at: [0.24, 1.22, -0.2] },
    { shape: box(0.31, 0.43, 0.03), color: WHITE, at: [0.16, 0.265, 0.435] },
    { shape: box(0.23, 0.38, 0.05), color: WOOD, at: [0.16, 0.255, 0.435] },
    { shape: box(0.34, 0.06, 0.16), color: STONE, at: [0.16, 0.06, 0.52] },
    ...glass([-0.19, 0.32, 0.435], 0.22, 0.24, LIT),
    ...glass([0.425, 0.32, 0.02], 0.34, 0.24, LIT, 1),
    ...glass([-0.425, 0.32, 0.02], 0.34, 0.24, LIT, -1),
    { shape: new CylinderGeometry(0.09, 0.09, 0.04, 12), color: GLASS, at: [0, 0.66, 0.435], turn: [Math.PI / 2, 0, 0] },
  ]);
}

/** The strokes of each letter: middle x, middle y, width, height. A letter is 0.2 wide and 0.3 high. */
const LETTERS: Record<string, [x: number, y: number, width: number, height: number][]> = {
  H: [[-0.07, 0, 0.06, 0.3], [0.07, 0, 0.06, 0.3], [0, 0, 0.1, 0.06]],
  O: [[-0.07, 0, 0.06, 0.3], [0.07, 0, 0.06, 0.3], [0, 0.12, 0.1, 0.06], [0, -0.12, 0.1, 0.06]],
  T: [[0, 0.12, 0.22, 0.06], [0, -0.03, 0.06, 0.24]],
  E: [[-0.07, 0, 0.06, 0.3], [0.03, 0.12, 0.14, 0.06], [0.02, 0, 0.12, 0.06], [0.03, -0.12, 0.14, 0.06]],
  L: [[-0.07, 0, 0.06, 0.3], [0.03, -0.12, 0.14, 0.06]],
};

/** Letters standing next to each other, centered on x = 0 and y = 0. */
const sign = (word: string, color: string, [x, y, z]: Place, turn: Place): Part[] =>
  [...word].flatMap((letter, index) => LETTERS[letter]!.map(([strokeX, strokeY, width, height]) => ({
    shape: box(width, height, 0.07).translate(strokeX + (index - (word.length - 1) / 2) * 0.27, strokeY, 0), color, at: [x, y, z] as Place, turn,
  })));

export function hotelShape(): BufferGeometry {
  // The roof gets narrower towards the top.
  const roof = new CylinderGeometry(0.78 / Math.SQRT2, 1.02 / Math.SQRT2, 0.38, 4).rotateY(Math.PI / 4).scale(1.52, 1, 1).toNonIndexed();
  roof.computeVertexNormals();
  const parts: Part[] = [
    { shape: box(1.72, 0.08, 1.22), color: STONE, at: [0, 0.04, 0] },
    { shape: box(1.46, 1.32, 0.96), color: WALL, at: [0, 0.72, 0] },
    { shape: box(1.51, 0.05, 1.01), color: WHITE, at: [0, 0.52, 0] },
    { shape: box(1.51, 0.05, 1.01), color: WHITE, at: [0, 0.94, 0] },
    { shape: box(1.64, 0.09, 1.14), color: WHITE, at: [0, 1.39, 0] },
    { shape: roof, color: RED, at: [0, 1.62, 0] },
    { shape: box(1.1, 0.04, 0.7), color: DEEP_RED, at: [0, 1.82, 0] },
    { shape: box(0.36, 0.38, 0.05), color: WOOD, at: [0, 0.27, 0.48] },
    { shape: box(0.66, 0.07, 0.34), color: RED, at: [0, 0.52, 0.62], turn: [0.32, 0, 0] },
    { shape: box(0.5, 0.06, 0.2), color: STONE, at: [0, 0.07, 0.6] },
    ...sign('HOTEL', GOLD, [0, 1.66, 0.5], [-0.2, 0, 0]),
  ];
  [0.3, 0.73, 1.16].forEach((y, row) => {
    [-0.53, -0.18, 0.18, 0.53].forEach((x, column) => {
      // The door is in the middle of the ground floor.
      if (row > 0 || Math.abs(x) > 0.3) parts.push(...glass([x, y, 0.485], 0.2, 0.23, (row + column) % 3 === 0 ? GLASS : LIT));
    });
    for (const side of [-1, 1]) {
      for (const z of [-0.23, 0.23]) parts.push(...glass([side * 0.735, y, z], 0.22, 0.23, (row + (z > 0 ? 1 : 0)) % 2 === 0 ? LIT : GLASS, side));
    }
  });
  for (const x of [-0.56, 0.56]) {
    parts.push(
      { shape: box(0.17, 0.12, 0.17), color: WOOD, at: [x, 0.13, 0.6] },
      { shape: new SphereGeometry(0.15, 8, 6), color: GREEN, at: [x, 0.3, 0.6] },
    );
  }
  return join(parts);
}

const POLE = 6.2;

export const poleShape = (): BufferGeometry => join([
  { shape: new CylinderGeometry(0.62, 0.74, 0.3, 14), color: STONE, at: [0, 0.15, 0] },
  { shape: new CylinderGeometry(0.15, 0.15, POLE, 8), color: WOOD, at: [0, POLE / 2, 0] },
  { shape: new SphereGeometry(0.33, 10, 8), color: GOLD, at: [0, POLE + 0.15, 0] },
]);

/** The cloth. Hangs from the top of the pole at x = 0 and points towards +x. */
export const flagShape = (): BufferGeometry => new PlaneGeometry(3, 1.9, 6, 1).translate(1.6, POLE - 1.1, 0);
