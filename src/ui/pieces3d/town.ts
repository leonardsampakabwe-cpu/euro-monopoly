import {
  CircleGeometry, Color, DoubleSide, Group, InstancedMesh, MathUtils, Matrix4, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Vector3,
  type BufferGeometry, type Material,
} from 'three';
import { HOTEL_LEVEL } from '../../engine';
import { INNER_EDGE, sideOf } from '../boardLayout';
import { flagShape, hotelShape, houseShape, poleShape } from './buildings';
import { between, groundAt, tileCenter, type Point } from './view';

/** A property that belongs to a player. */
export interface OwnedTile {
  tile: number;
  /** 0 is empty, 1 to 4 are houses, 5 is a hotel. */
  level: number;
  /** The owner's color, for the flag. */
  color: string;
}

type Kind = 'flag' | 'house' | 'hotel';
interface Spot {
  kind: Kind;
  /** Sideways from the middle of the plot, and up from its front edge. */
  across: number;
  up: number;
  size: number;
  /** Above the ground. The lower part of a flagpole is inside the building. */
  raise: number;
}
const flag = (across: number, up: number, size: number, raise = 0): Spot => ({ kind: 'flag', across, up, size, raise });
const house = (across: number, up: number, size: number): Spot => ({ kind: 'house', across, up, size, raise: 0 });

/** What stands on a plot at each level: always the owner's flag first. Fewer houses are bigger. */
const PLOTS: Spot[][] = [
  [flag(-1.6, 1.4, 1.2)],
  [flag(-1.3, 1.2, 1, 1.1), house(0, 1.8, 4.9)],
  [flag(0, 2.6, 1), house(-1.95, 1.9, 3.5), house(1.95, 1.2, 3.5)],
  [flag(0, 2.9, 1), house(-1.95, 1.1, 3.1), house(1.95, 1.1, 3.1), house(0, 4.2, 3.1)],
  [flag(0, 2.9, 1), house(-1.95, 1.1, 3), house(1.95, 1.1, 3), house(-1.95, 4.4, 3), house(1.95, 4.4, 3)],
  [flag(1.6, 2.2, 1, 3.3), { kind: 'hotel', across: 0, up: 1.7, size: 4, raise: 0 }],
];

/** The middle of the front edge of a plot. Plots lie on the inner edge of the tiles and reach into the middle of the board. */
function plotOf(tile: number): Point {
  const [x, y] = tileCenter(tile);
  const step = tile % 10;
  // Next to a corner they keep away from the plot on the other side of it.
  const nudge = step === 1 ? 1 : step === 9 ? -1 : 0;
  switch (sideOf(tile)) {
    case 'bottom': return [x - nudge * 0.7, 100 - INNER_EDGE + 1.9];
    case 'left': return [INNER_EDGE + 0.6, y - nudge * 1.2 + 3.4];
    case 'top': return [x + nudge * 0.7, INNER_EDGE + 1.7];
    case 'right': return [100 - INNER_EDGE - 0.6, y + nudge * 1.2 + 3.4];
  }
}

// Seconds.
/** Before the first one falls, so that players have time to look there. */
const START = 0.25;
const FALL = 0.55;
const SETTLE = 0.9;
const DONE = FALL + SETTLE;
/** A sold building goes back to where it came from. */
const LIFT = 0.55;
/** Houses under a new hotel are flattened. */
const CRUSH = 0.1;
/** Between two houses that are built together. */
const APART = 0.17;

const SKY = 19;

interface Item {
  tile: number;
  slot: number;
  kind: Kind;
  color: string;
  /** Where it is now, and where it slides to when the plot is shared out again. */
  place: Point;
  placeGoal: Point;
  size: number;
  sizeGoal: number;
  raise: number;
  raiseGoal: number;
  /** Since it began to fall. Below zero while it waits for its turn. */
  age: number;
  /** Since it began to disappear. Below zero while it waits, null if it stays. */
  leaving: number | null;
  crushed: boolean;
}

/** How something is lifted and stretched at this moment. */
function poseOf({ age, leaving, crushed, raise }: Item): { height: number; wide: number; tall: number } {
  let [height, wide, tall] = [raise, 1, 1];
  if (age < FALL) {
    const t = age / FALL;
    const grown = Math.min(1, t * 3);
    height += SKY * (1 - t * t);
    wide = 0.94 * grown;
    tall = 1.12 * grown;
  } else if (age < DONE) {
    // The landing flattens it, then it springs back.
    const since = age - FALL;
    const squash = 0.36 * Math.exp(-6 * since) * Math.cos(17 * since);
    wide = 1 + squash * 0.55;
    tall = 1 - squash;
  }
  if (leaving !== null && leaving > 0) {
    if (crushed) {
      tall *= 1 - Math.min(1, leaving / CRUSH) * 0.95;
    } else {
      const t = Math.min(1, leaving / LIFT);
      const left = 1 - MathUtils.smoothstep(t, 0.5, 1);
      height += SKY * 0.75 * t * t;
      wide *= left;
      tall *= left * (1 + t * 0.25);
    }
  }
  return { height, wide, tall };
}

/** Many copies of one shape, drawn in one go. */
class Crowd {
  readonly mesh: InstancedMesh;

  constructor(shape: BufferGeometry, material: Material, private readonly most: number) {
    this.mesh = new InstancedMesh(shape, material, most);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
  }

  clear(): void {
    this.mesh.count = 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  add(matrix: Matrix4, color?: Color): void {
    if (this.mesh.count === this.most) return;
    this.mesh.setMatrixAt(this.mesh.count, matrix);
    if (color) {
      this.mesh.setColorAt(this.mesh.count, color);
      this.mesh.instanceColor!.needsUpdate = true;
    }
    this.mesh.count += 1;
  }
}

const TILES = 40;
const UP = new Vector3(0, 1, 0);
/** Half the width and depth of each shadow. */
const SHADOWS: Record<Kind, [number, number]> = { flag: [0.95, 0.85], house: [0.8, 0.78], hotel: [1.14, 0.86] };
const DUST: Record<Kind, { reach: number; amount: number }> = {
  flag: { reach: 2, amount: 5 }, house: { reach: 1, amount: 9 }, hotel: { reach: 1.5, amount: 18 },
};

/** All flags, houses and hotels on the board. New ones fall from the sky, sold ones go back there. */
export class Town {
  readonly root = new Group();
  /** True while something is being bought, built or sold. */
  busy = false;
  private items: Item[] = [];
  private readonly houses: Crowd;
  private readonly hotels: Crowd;
  private readonly poles: Crowd;
  private readonly flags: Crowd;
  private readonly shadows: Crowd;

  /** `dust` is called where something comes down or takes off. */
  constructor(private readonly dust: (place: Point, size: number, amount: number) => void) {
    const walls = new MeshStandardMaterial({ vertexColors: true, roughness: 0.65 });
    const cloth = new MeshStandardMaterial({ side: DoubleSide, roughness: 0.8, flatShading: true });
    const shade = new MeshBasicMaterial({ color: '#14241e', transparent: true, opacity: 0.2, depthWrite: false });
    this.houses = new Crowd(houseShape(), walls, TILES * 4);
    this.hotels = new Crowd(hotelShape(), walls, TILES);
    this.poles = new Crowd(poleShape(), walls, TILES * 2);
    this.flags = new Crowd(flagShape(), cloth, TILES * 2);
    // Flags have a color each. Saying so now means that nothing has to be prepared when the first one comes.
    this.flags.mesh.setColorAt(0, new Color());
    this.shadows = new Crowd(new CircleGeometry(1, 28).rotateX(-Math.PI / 2), shade, TILES * 6);
    this.root.add(this.houses.mesh, this.hotels.mesh, this.poles.mesh, this.flags.mesh, this.shadows.mesh);
  }

  /** `jump` puts everything in place at once. */
  update(owned: OwnedTile[], jump: boolean): void {
    const ownedOn = new Map(owned.map((entry) => [entry.tile, entry]));
    const waits = new Map<number, number>();
    for (const item of this.items) {
      if (item.leaving !== null) continue;
      const now = ownedOn.get(item.tile);
      const stays = !!now && PLOTS[now.level]![item.slot]?.kind === item.kind;
      // A new owner brings a new flag.
      if (stays && (item.kind !== 'flag' || item.color === now.color)) continue;
      // Houses stay until the hotel comes down on them. What replaces a hotel or a flag waits until that is out of the way.
      item.crushed = item.kind === 'house' && now?.level === HOTEL_LEVEL;
      item.leaving = item.crushed ? CRUSH / 2 - FALL - START : 0;
      if (item.kind !== 'house') waits.set(item.tile, LIFT * 0.8);
    }
    for (const { tile, level, color } of owned) {
      const [x, y] = plotOf(tile);
      PLOTS[level]!.forEach(({ kind, across, up, size, raise }, slot) => {
        const place: Point = [x + across, y - up];
        let item = this.items.find((other) => other.tile === tile && other.slot === slot && other.leaving === null);
        if (!item) {
          const wait = waits.get(tile) ?? START;
          waits.set(tile, wait + APART);
          item = {
            tile, slot, kind, color, place, placeGoal: place, size, sizeGoal: size, raise, raiseGoal: raise, age: -wait, leaving: null, crushed: false,
          };
          this.items.push(item);
        }
        item.placeGoal = place;
        item.sizeGoal = size;
        item.raiseGoal = raise;
      });
    }
    if (jump) {
      this.items = this.items.filter((item) => item.leaving === null);
      for (const item of this.items) {
        item.place = item.placeGoal;
        item.size = item.sizeGoal;
        item.raise = item.raiseGoal;
        item.age = DONE;
      }
    }
    this.busy = true;
  }

  move(dt: number, time: number): void {
    if (this.flags.mesh.count > 0) this.wave(time);
    if (!this.busy) return;
    this.busy = false;
    const slide = 1 - Math.exp(-dt * 9);
    for (const item of this.items) {
      const { age, leaving, kind, size } = item;
      item.age = Math.min(DONE, age + dt);
      let moved = age < FALL && item.age >= FALL;
      if (leaving !== null) {
        item.leaving = leaving + dt;
        moved ||= leaving <= 0 && item.leaving > 0 && !item.crushed;
      }
      if (moved) this.dust(item.place, DUST[kind].reach * size, DUST[kind].amount);
      if (item.age < DONE || item.leaving !== null) this.busy = true;
      // A flag waits for the building to land before it goes up to the roof.
      if (item.raise < item.raiseGoal && this.items.some((other) => other.tile === item.tile && other.age < FALL)) continue;
      item.place = between(item.place, item.placeGoal, slide);
      item.size = MathUtils.lerp(size, item.sizeGoal, slide);
      item.raise = MathUtils.lerp(item.raise, item.raiseGoal, slide);
      if (Math.abs(item.size - item.sizeGoal) + Math.abs(item.raise - item.raiseGoal) > 0.005) this.busy = true;
    }
    this.items = this.items.filter(({ leaving, crushed }) => leaving === null || leaving < (crushed ? CRUSH : LIFT));
    this.arrange();
  }

  private arrange(): void {
    for (const crowd of [this.houses, this.hotels, this.poles, this.flags, this.shadows]) crowd.clear();
    const [matrix, turn, color] = [new Matrix4(), new Quaternion(), new Color()];
    for (const item of this.items) {
      if (item.age < 0) continue;
      const { height, wide, tall } = poseOf(item);
      const { kind, size, place } = item;
      const { x, z } = groundAt(place);
      // Buildings turn a little towards the middle of the board. All flags blow to the right.
      turn.setFromAxisAngle(UP, kind === 'flag' ? 0 : x < 0 ? 0.3 : -0.3);
      matrix.compose(new Vector3(x, height, z), turn, new Vector3(wide * size, tall * size, wide * size));
      if (kind === 'flag') {
        this.poles.add(matrix);
        this.flags.add(matrix, color.set(item.color));
      } else {
        (kind === 'house' ? this.houses : this.hotels).add(matrix);
      }
      const reach = size * wide * (1 - (height / SKY) * 0.5);
      const [half, deep] = SHADOWS[kind];
      matrix.compose(new Vector3(x + size * 0.12, 0.01, z + size * 0.1), turn, new Vector3(half * reach, 1, deep * reach));
      this.shadows.add(matrix);
    }
  }

  /** The flags share one shape, so they all wave together. */
  private wave(time: number): void {
    const { position } = this.flags.mesh.geometry.attributes;
    for (let i = 0; i < position!.count; i++) {
      const x = position!.getX(i);
      position!.setZ(i, Math.sin(x * 1.9 - time * 6) * x * 0.16);
    }
    position!.needsUpdate = true;
  }
}
